package studio.dfrnt.parabolic.asr

/** The native side of TinyASR. */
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

  private external fun version(): Int
}
