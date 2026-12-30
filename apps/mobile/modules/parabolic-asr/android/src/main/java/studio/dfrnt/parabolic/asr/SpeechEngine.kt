package studio.dfrnt.parabolic.asr

import android.Manifest
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import expo.modules.kotlin.Promise
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val IDLE_MS = 60_000L
private const val FINISH_LIMIT_MS = 20_000L // JS gives up after 5 s; this only makes sure the promise settles
private const val FREE_LIMIT_S = 10L
private const val REMEMBERED = 32

// Fixed words: no error may carry audio or anything that was said.
private val MESSAGES = mapOf(
  "E_CANCELLED" to "The recording was cancelled.",
  "E_ENGINE" to "Speech recognition failed.",
  "E_LANG" to "That language isn’t supported.",
  "E_MIC_BUSY" to "The microphone is in use.",
  "E_MIC_DENIED" to "Microphone access is off.",
  "E_NO_PACK" to "The voice pack isn’t installed.",
)

private fun Promise.fail(code: String) {
  try {
    reject(code, MESSAGES.getValue(code), null)
  } catch (_: Throwable) {
    // The app is shutting down; nobody is listening.
  }
}

/**
 * Recognition sessions, oldest first. Who owns what:
 * - `lock` guards `order`, `cancelledIds`, `destroyed` and every `Session` field except `handle` and `queue`.
 *   Events are sent and promises settled while holding it (both only post to JS), so nothing for an id follows
 *   its `cancel`.
 * - The engine thread alone calls `tinyasr_*` and alone touches `models` and `Session.handle`, outside the lock
 *   except to free.
 * - Each capture thread owns its `AudioRecord`; it shares only the session's `PcmQueue`, which locks itself and
 *   never takes `lock`.
 */
internal class SpeechEngine(
  private val context: Context,
  private val send: (String, Map<String, Any?>) -> Unit,
  private val inBackground: () -> Boolean,
) : ComponentCallbacks2 {
  private class Session(val id: Int, val lang: String, val interruptions: Interruptions) {
    val queue = PcmQueue()
    val capture = MicCapture(queue)
    var finish: Promise? = null
    var captureDone = false
    var cancelled = false // set once; the engine thread then frees it
    var handle = 0L // engine thread only
  }

  private val lock = Any()
  private val order = ArrayDeque<Session>()
  private val cancelledIds = ArrayDeque<Int>() // `cancel` can arrive before `start` has run
  private var destroyed = false
  private var models = 0L // engine thread only
  @Volatile var lastError: String? = null
    private set

  private val main = Handler(Looper.getMainLooper())
  private val thread = HandlerThread("asr-engine").apply { start() }
  private val engine = Handler(thread.looper)

  private val pumpTask = Runnable { guard { pump() } }
  private val idleTask = Runnable { guard { releaseIfUnused() } }

  init {
    context.registerComponentCallbacks(this)
  }

  /** Loads the model ahead of the first words. A failure here shows up when a session needs it. */
  fun prepare() {
    engine.post {
      try {
        if (TinyAsr.isSupported && PackFiles.isInstalled(context)) {
          ensureModel()
          scheduleIdle()
        }
      } catch (_: Throwable) {
        // As above.
      }
    }
  }

  /** Settles `promise` before returning. Holding the lock throughout means no cancel or interruption lands halfway. */
  fun start(id: Int, lang: String, promise: Promise) {
    synchronized(lock) {
      var session: Session? = null
      try {
        lastError = null
        val refusal = refusal(id, lang)
        if (refusal != null) {
          lastError = if (refusal == "E_CANCELLED" && inBackground()) "refused:in_background" else "refused:$refusal"
          promise.fail(refusal)
          return
        }
        // A recording nobody finished is abandoned. One that is finishing carries on, ahead of this one.
        live().filter { it.finish == null }.forEach { discard(it) }

        val next = Session(id, lang, Interruptions(context, main))
        session = next
        if (!next.interruptions.acquire { stopped(next, "interrupted", "stopped:focus_lost") }) {
          lastError = "audio_focus_refused"
          promise.fail("E_MIC_BUSY")
          return
        }
        if (!next.capture.open(main) { stopped(next, "interrupted", "stopped:silenced") }) {
          next.interruptions.release()
          lastError = "mic_open_failed"
          promise.fail("E_ENGINE")
          return
        }
        order.addLast(next)
        next.capture.start(listener(next))
        engine.post(pumpTask)
        promise.resolve()
      } catch (_: Throwable) {
        lastError = "start_exception"
        session?.let { discard(it) }
        promise.fail("E_ENGINE")
      }
    }
  }

  fun finish(id: Int, promise: Promise) {
    synchronized(lock) {
      val session = live().firstOrNull { it.id == id }
      when {
        session == null -> promise.fail(if (id in cancelledIds) "E_CANCELLED" else "E_ENGINE")
        session.finish != null -> promise.fail("E_ENGINE")
        else -> {
          session.finish = promise
          stopMicrophone(session)
          engine.post(pumpTask)
          // On the main thread, because the engine thread may be the one that is stuck.
          main.postDelayed({
            guard { synchronized(lock) { if (session.finish === promise) fail(session, "finish_timeout") } }
          }, FINISH_LIMIT_MS)
        }
      }
    }
  }

  fun cancel(id: Int) {
    synchronized(lock) {
      remember(id)
      live().filter { it.id == id }.forEach { discard(it) }
    }
  }

  /** Leaving the app throws away anything still recording or waiting to be finished. */
  fun background() {
    synchronized(lock) {
      live().filter { it.finish == null }.forEach { stopped(it, "background") }
    }
  }

  /**
   * Ends every session, frees the model and waits for it, so the pack's files can be deleted. Remove the marker
   * first, or a later `prepare` loads them again. False if the engine did not answer in time.
   */
  fun freeModel(): Boolean {
    synchronized(lock) { live().forEach { fail(it) } }
    if (Looper.myLooper() == thread.looper) {
      releaseModel()
      return true
    }
    val done = CountDownLatch(1)
    val posted = engine.post {
      try {
        guard { releaseModel() }
      } finally {
        done.countDown()
      }
    }
    return posted && done.await(FREE_LIMIT_S, TimeUnit.SECONDS)
  }

  fun destroy() {
    synchronized(lock) {
      destroyed = true
      live().forEach {
        it.finish?.fail("E_CANCELLED")
        it.finish = null
        discard(it)
      }
    }
    context.unregisterComponentCallbacks(this)
    main.removeCallbacksAndMessages(null)
    engine.post { guard { releaseModel() } }
    thread.quitSafely()
  }

  override fun onTrimMemory(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) engine.post(idleTask)
  }

  @Deprecated("Deprecated in Java")
  override fun onLowMemory() {
    engine.post(idleTask)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    // Nothing depends on it.
  }

  // Under lock.
  private fun refusal(id: Int, lang: String): String? = when {
    destroyed -> "E_ENGINE"
    id in cancelledIds || inBackground() -> "E_CANCELLED"
    lang != "en" && lang != "ru" -> "E_LANG"
    !TinyAsr.isSupported -> "E_ENGINE"
    context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED -> "E_MIC_DENIED"
    !PackFiles.isInstalled(context) -> "E_NO_PACK"
    live().any { it.id == id } -> "E_ENGINE"
    else -> null
  }

  private fun listener(session: Session) = object : MicCapture.Listener {
    override fun onAudio(level: Float) {
      synchronized(lock) {
        if (!session.cancelled && session.finish == null) {
          emit("onLevel", mapOf("id" to session.id, "level" to level.toDouble()))
        }
      }
      engine.post(pumpTask)
    }

    // The words stay; the session waits for `finish`.
    override fun onCap() {
      synchronized(lock) {
        if (!session.cancelled && session.finish == null) {
          session.interruptions.release()
          emit("onStopped", mapOf("id" to session.id, "reason" to "cap"))
        }
      }
    }

    override fun onEnded(failed: Boolean) {
      synchronized(lock) {
        session.captureDone = true
        // After a `finish`, keep what was heard rather than failing.
        if (failed && session.finish == null) fail(session, "mic_read_failed")
      }
      engine.post(pumpTask)
    }
  }

  // Under lock.
  private fun live() = order.filter { !it.cancelled }

  // Under lock.
  private fun remember(id: Int) {
    cancelledIds.addLast(id)
    if (cancelledIds.size > REMEMBERED) cancelledIds.removeFirst()
  }

  // Under lock.
  private fun stopMicrophone(session: Session) {
    session.capture.stop()
    session.interruptions.release()
  }

  // Under lock. The native session is freed by the engine thread.
  private fun discard(session: Session) {
    if (session.cancelled) return
    session.cancelled = true
    stopMicrophone(session)
    session.queue.clear()
    session.finish?.fail("E_CANCELLED")
    session.finish = null
    engine.post(pumpTask)
  }

  /** An interruption or leaving the app: say so, then discard. Ignored once `finish` has been asked for. */
  private fun stopped(session: Session, reason: String, detail: String = "stopped:$reason") {
    synchronized(lock) {
      // Not in `order`: its `start` was refused, so there is nothing to report.
      if (session !in order || session.cancelled || session.finish != null) return
      lastError = detail
      emit("onStopped", mapOf("id" to session.id, "reason" to reason))
      remember(session.id)
      discard(session)
    }
  }

  private fun fail(session: Session, detail: String = "engine_failed") {
    synchronized(lock) {
      if (session.cancelled) return
      lastError = detail
      val promise = session.finish
      session.finish = null
      if (promise != null) promise.fail("E_ENGINE")
      else emit("onStopped", mapOf("id" to session.id, "reason" to "engine"))
      discard(session)
    }
  }

  // Under lock.
  private fun emit(name: String, body: Map<String, Any?>) {
    try {
      send(name, body)
    } catch (_: Throwable) {
      // The app is shutting down.
    }
  }

  // The top of the engine and main thread tasks: an exception escaping one would end the app, with its message.
  private fun guard(task: () -> Unit) {
    try {
      task()
    } catch (_: Throwable) {
      synchronized(lock) { live().forEach { fail(it) } }
    }
  }

  // Engine thread from here down.

  /** One step for the oldest session, then back to the queue so other tasks get a turn. */
  private fun pump() {
    var captured = false
    val session = synchronized(lock) {
      sweep()
      order.firstOrNull()?.also { captured = it.finish != null && it.captureDone }
    }
    if (session == null) {
      scheduleIdle()
      return
    }
    engine.removeCallbacks(idleTask)
    var stage = "model_load_failed"
    try {
      ensureModel()
      if (session.handle == 0L) {
        stage = "session_new_failed"
        session.handle = TinyAsr.sessionNew(models, session.lang)
        check(session.handle != 0L)
      }
      // `captured` was read before this poll, so null here means all the audio has been pushed.
      val chunk = session.queue.poll()
      if (chunk != null) {
        stage = "push_failed"
        val bytes = try {
          TinyAsr.push(session.handle, chunk, chunk.size)
        } finally {
          chunk.fill(0)
        }
        speech(session, checkNotNull(bytes))
        engine.post(pumpTask)
      } else if (captured) {
        stage = "finish_failed"
        complete(session, checkNotNull(TinyAsr.finish(session.handle)))
      }
    } catch (_: Throwable) {
      fail(session, stage)
    }
  }

  private fun speech(session: Session, bytes: ByteArray) {
    val json = String(bytes, Charsets.UTF_8)
    if (json == "[]") return
    synchronized(lock) {
      if (!session.cancelled) emit("onSpeech", mapOf("id" to session.id, "json" to json))
    }
  }

  private fun complete(session: Session, bytes: ByteArray) {
    synchronized(lock) {
      if (!session.cancelled) {
        session.finish?.resolve(String(bytes, Charsets.UTF_8))
        session.finish = null
        session.cancelled = true // done: the next sweep frees it
        session.queue.clear()
      }
    }
    engine.post(pumpTask)
  }

  // Under lock.
  private fun sweep() {
    val sessions = order.iterator()
    while (sessions.hasNext()) {
      val session = sessions.next()
      if (!session.cancelled) continue
      if (session.handle != 0L) TinyAsr.sessionFree(session.handle)
      session.handle = 0L
      sessions.remove()
    }
  }

  private fun ensureModel() {
    if (models != 0L) return
    check(PackFiles.isInstalled(context))
    models = TinyAsr.load(PackFiles.asr(context).absolutePath, PackFiles.vad(context).absolutePath)
    check(models != 0L)
  }

  private fun scheduleIdle() {
    engine.removeCallbacks(idleTask)
    if (models != 0L) engine.postDelayed(idleTask, IDLE_MS)
  }

  private fun releaseIfUnused() {
    val unused = synchronized(lock) {
      sweep()
      order.isEmpty()
    }
    if (unused) releaseModel()
  }

  // Sessions point into the models, so theirs go first.
  private fun releaseModel() {
    synchronized(lock) {
      live().filter { it.handle != 0L }.forEach { fail(it) }
      sweep()
    }
    if (models != 0L) TinyAsr.free(models)
    models = 0L
  }
}
