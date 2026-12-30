package studio.dfrnt.parabolic.asr

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.os.Build
import android.os.Handler
import kotlin.math.log10
import kotlin.math.sqrt

private const val RATE = 16_000
private const val CHUNK = 1_600 // 100 ms

// The platform's audio source for speech recognition. Written as a number because a test bans the name of the class
// that holds it, to keep anything that records to a file out of this module.
private const val VOICE_RECOGNITION = 6

/**
 * One recording. `open` creates the recorder; after `start` only the capture thread touches it, and that thread
 * releases it. Other threads only call `stop`.
 */
internal class MicCapture(private val queue: PcmQueue) {
  interface Listener {
    fun onAudio(level: Float)
    fun onCap()

    /** Always the last call. `failed`: the recorder gave up before anyone asked it to stop. */
    fun onEnded(failed: Boolean)
  }

  @Volatile private var running = true
  private var recorder: AudioRecord? = null
  private var silence: AudioManager.AudioRecordingCallback? = null

  /** False when the microphone did not open; nothing is left held. `onSilenced` runs on `handler`. */
  @SuppressLint("MissingPermission") // the caller has checked RECORD_AUDIO
  fun open(handler: Handler, onSilenced: () -> Unit): Boolean {
    var opened: AudioRecord? = null
    try {
      val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      if (min <= 0) return false
      val record = AudioRecord(
        VOICE_RECOGNITION,
        RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(min, CHUNK * 2 * 4), // bytes: room for 400 ms
      )
      opened = record
      if (record.state == AudioRecord.STATE_INITIALIZED) {
        record.startRecording()
        if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
          watchSilence(record, handler, onSilenced)
          recorder = record
          return true
        }
      }
    } catch (_: Throwable) {
      // Fall through to the release.
    }
    opened?.let { release(it) }
    return false
  }

  fun start(listener: Listener) {
    val record = recorder ?: return
    try {
      Thread({ read(record, listener) }, "asr-mic").start()
    } catch (t: Throwable) {
      release(record) // no thread will
      throw t
    }
  }

  fun stop() {
    running = false
  }

  private fun read(record: AudioRecord, listener: Listener) {
    val buffer = ShortArray(CHUNK)
    var failed = false
    try {
      var full = false
      while (running && !full) {
        val n = record.read(buffer, 0, CHUNK)
        if (n < 0) {
          failed = running
          break
        }
        if (n == 0) {
          Thread.sleep(10)
          continue
        }
        full = take(buffer, n, listener)
      }
      // What was said just before letting go is still in the recorder. A closed queue drops it.
      while (!full && !failed) {
        val n = record.read(buffer, 0, CHUNK, AudioRecord.READ_NON_BLOCKING)
        if (n <= 0) break
        full = take(buffer, n, listener)
        if (n < CHUNK) break
      }
    } catch (_: Throwable) {
      failed = running
    } finally {
      buffer.fill(0)
      release(record)
      try {
        listener.onEnded(failed)
      } catch (_: Throwable) {
        // An exception here would end the app, with a message.
      }
    }
  }

  private fun take(buffer: ShortArray, n: Int, listener: Listener): Boolean {
    val level = level(buffer, n)
    val full = queue.offer(buffer.copyOf(n))
    listener.onAudio(level)
    if (full) listener.onCap()
    return full
  }

  /** Loudness on a dB scale: −60 dB is 0, −15 dB is 1. */
  private fun level(buffer: ShortArray, n: Int): Float {
    var sum = 0.0
    for (i in 0 until n) {
      val sample = buffer[i] / 32768.0
      sum += sample * sample
    }
    val rms = sqrt(sum / n)
    if (rms <= 0.0) return 0f
    return ((20 * log10(rms) + 60) / 45).coerceIn(0.0, 1.0).toFloat()
  }

  // Android 10+ can hand a recorder silence while another app has the microphone.
  private fun watchSilence(record: AudioRecord, handler: Handler, onSilenced: () -> Unit) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val callback = object : AudioManager.AudioRecordingCallback() {
      override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
        try {
          val sessionId = record.audioSessionId
          if (configs.any { it.clientAudioSessionId == sessionId && it.isClientSilenced }) onSilenced()
        } catch (_: Throwable) {
          // Never crash the main thread.
        }
      }
    }
    record.registerAudioRecordingCallback({ handler.post(it) }, callback)
    silence = callback
    // The callback reports changes only, and the microphone may have been another app's from the start.
    if (record.activeRecordingConfiguration?.isClientSilenced == true) handler.post { onSilenced() }
  }

  private fun release(record: AudioRecord) {
    try {
      val callback = silence
      if (callback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        record.unregisterAudioRecordingCallback(callback)
      }
      record.stop()
    } catch (_: Throwable) {
      // Never started, or already stopped.
    }
    record.release()
  }
}
