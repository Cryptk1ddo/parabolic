package studio.dfrnt.parabolic.asr

/**
 * The native side of TinyASR. Handles are pointers, 0 for failure. Every call but `isSupported` belongs on the engine
 * thread. Events come back as UTF-8 bytes because `NewStringUTF` expects a different encoding.
 */
internal object TinyAsr {
  private const val API_VERSION = 10

  /** False in a build without the library, or with one of another version. */
  val isSupported: Boolean by lazy {
    try {
      System.loadLibrary("parabolic_asr")
      version() == API_VERSION
    } catch (_: UnsatisfiedLinkError) {
      false
    }
  }

  // Not `internal`: Kotlin would rename the functions and JNI would not find them.
  private external fun version(): Int

  /** Also pins the calling thread to the big cores and gives the models that many threads. */
  external fun load(asrPath: String, vadPath: String): Long
  external fun free(models: Long)
  external fun sessionNew(models: Long, lang: String): Long
  external fun push(session: Long, pcm: ShortArray, n: Int): ByteArray?
  external fun finish(session: Long): ByteArray?
  external fun sessionFree(session: Long)
}
