package studio.dfrnt.parabolic.asr

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import java.io.Closeable
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import kotlinx.coroutines.launch

// Fixed words: a pack error carries no address or path.
private val PACK_MESSAGES = mapOf(
  "E_CANCELLED" to "The voice pack download was cancelled.",
  "E_CHECKSUM" to "The voice pack files didn’t match.",
  "E_ENGINE" to "The voice pack couldn’t be changed.",
  "E_METERED" to "The download needs Wi-Fi.",
  "E_NETWORK" to "The download failed.",
  "E_SPACE" to "There isn’t enough free space.",
)

// Outside the module, so a reloaded app can't start a second install over one that is still stopping.
private val installing = AtomicReference<InstallJob?>()

private fun settle(promise: Promise, code: String?) {
  try {
    if (code == null) promise.resolve()
    else promise.reject(code, PACK_MESSAGES[code] ?: PACK_MESSAGES.getValue("E_ENGINE"), null)
  } catch (_: Throwable) {
    // The app is shutting down; nobody is listening.
  }
}

class ParabolicAsrModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  // Set on the main thread, read by the engine under its lock: a `start` that runs after the app was left is refused.
  @Volatile private var inBackground = false

  private val engine = lazy {
    SpeechEngine(context.applicationContext, { name, body -> sendEvent(name, body) }) { inBackground }
  }

  private val installer = lazy {
    val app = context.applicationContext
    PackInstaller(
      PackFiles.dir(app),
      PackFiles.marker(app),
      freeSpace = { PackFiles.dir(app).usableSpace },
      // An engine that was never made holds no model.
      releaseModel = { !engine.isInitialized() || engine.value.freeModel() },
      running = installing,
    )
  }

  override fun definition() = ModuleDefinition {
    Name("ParabolicAsr")

    Events("onSpeech", "onLevel", "onStopped", "onInstall")

    Function("isSupported") { TinyAsr.isSupported }

    speech()
    pack()
  }

  private fun ModuleDefinitionBuilder.speech() {
    Function("prepare") {
      engine.value.prepare()
    }

    AsyncFunction("start") { id: Int, lang: String, promise: Promise -> engine.value.start(id, lang, promise) }

    AsyncFunction("finish") { id: Int, promise: Promise -> engine.value.finish(id, promise) }

    Function("cancel") { id: Int ->
      engine.value.cancel(id)
    }

    Function("lastError") {
      if (engine.isInitialized()) engine.value.lastError else null
    }

    OnActivityEntersBackground {
      inBackground = true
      if (engine.isInitialized()) engine.value.background()
    }

    OnActivityEntersForeground {
      inBackground = false
    }

    OnDestroy {
      // Here because a module keeps only one OnDestroy.
      installing.get()?.abort("E_CANCELLED")
      if (engine.isInitialized()) engine.value.destroy()
    }
  }

  private fun ModuleDefinitionBuilder.pack() {
    Function("packInfo") {
      val info = installer.value.info()
      mapOf("state" to info.state, "bytes" to info.bytes.toDouble())
    }

    Function("network") { networkState(context) }

    AsyncFunction("installPack") { files: List<PackFile>, allowMetered: Boolean, promise: Promise ->
      packWork(promise) { job -> download(files.map { it.spec() }, allowMetered, job) }
    }

    Function("cancelInstall") {
      installing.get()?.abort("E_CANCELLED")
      // An install asked for just before this may not have begun. This queue runs in order, so it has by then.
      appContext.modulesQueue.launch { installing.get()?.abort("E_CANCELLED") }
      Unit
    }

    AsyncFunction("importPack") { files: List<PackFile>, uris: List<String>, promise: Promise ->
      packWork(promise) { job ->
        val app = context.applicationContext
        val picked = uris.map { uri -> { _: InstallJob -> openPicked(app, uri) } }
        installer.value.importFiles(job, files.map { it.spec() }, picked, ::progress)
      }
    }

    AsyncFunction("deletePack") { promise: Promise ->
      packWork(promise) { job -> installer.value.delete(job) }
    }
  }

  /**
   * Runs `work` on its own thread, because the queue these functions arrive on is shared with `start` and `finish`.
   * The job is let go before the promise settles.
   */
  private fun packWork(promise: Promise, work: (InstallJob) -> Unit) {
    var begun: InstallJob? = null
    try {
      val job = installer.value.begin()
      begun = job
      thread(name = "asr-pack") {
        val code = try {
          work(job)
          null
        } catch (e: PackException) {
          e.code
        } catch (_: Throwable) {
          "E_ENGINE"
        } finally {
          installer.value.end(job)
        }
        settle(promise, code)
      }
    } catch (e: Throwable) {
      begun?.let { installer.value.end(it) }
      settle(promise, (e as? PackException)?.code ?: "E_ENGINE")
    }
  }

  private fun download(files: List<PackSpec>, allowMetered: Boolean, job: InstallJob) {
    val app = context.applicationContext
    var watch: Closeable? = null
    try {
      if (!allowMetered) {
        requireUnmetered(app)
        watch = watchUnmetered(app, job)
      }
      installer.value.install(
        job,
        files,
        open = { spec, running ->
          if (!allowMetered) requireUnmetered(app)
          openDownload(spec.url, running)
        },
        progress = ::progress,
        downloaded = { watch?.close() },
      )
    } catch (e: PackException) {
      // The socket can fail before Android reports that Wi-Fi has gone.
      if (!allowMetered && e.code == "E_NETWORK" && networkState(app) == "metered") throw PackException("E_METERED")
      throw e
    } finally {
      watch?.close()
    }
  }

  private fun progress(received: Long, total: Long, phase: String) {
    try {
      sendEvent("onInstall", mapOf("received" to received.toDouble(), "total" to total.toDouble(), "phase" to phase))
    } catch (_: Throwable) {
      // The app is shutting down.
    }
  }
}
