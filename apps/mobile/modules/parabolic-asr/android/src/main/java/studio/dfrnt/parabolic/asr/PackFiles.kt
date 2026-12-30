package studio.dfrnt.parabolic.asr

import android.content.Context
import java.io.File

/** Where the voice pack lives. `noBackupFilesDir` is left out of cloud backup and device transfer. */
internal object PackFiles {
  const val ASR = "en-ru-uk.tzf"
  const val VAD = "silero_vad.onnx"
  private const val MARKER = "installed" // written last, so a half-installed pack is absent

  fun dir(context: Context) = File(context.noBackupFilesDir, "asr")
  fun asr(context: Context) = File(dir(context), ASR)
  fun vad(context: Context) = File(dir(context), VAD)
  fun marker(context: Context) = File(dir(context), MARKER)

  /** False for a file of the wrong size too: TinyASR could end the app on a damaged model. */
  fun isInstalled(context: Context) = packInfo(dir(context), marker(context)).state == "installed"
}
