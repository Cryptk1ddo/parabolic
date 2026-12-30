package studio.dfrnt.parabolic.asr

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler

/** Audio focus for one recording. A call or another app taking the focus ends it. */
internal class Interruptions(context: Context, private val handler: Handler) {
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var request: AudioFocusRequest? = null

  /** False during a call, or when the focus is refused. `onLost` runs on `handler`. */
  fun acquire(onLost: () -> Unit): Boolean {
    if (audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION) return false
    val wanted = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANT)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build(),
      )
      .setOnAudioFocusChangeListener(
        { change ->
          try {
            // Every kind of loss is below zero.
            if (change < 0) onLost()
          } catch (_: Throwable) {
            // Never crash the main thread.
          }
        },
        handler,
      )
      .build()
    if (audio.requestAudioFocus(wanted) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
    request = wanted
    return true
  }

  fun release() {
    request?.let { audio.abandonAudioFocusRequest(it) }
    request = null
  }
}
