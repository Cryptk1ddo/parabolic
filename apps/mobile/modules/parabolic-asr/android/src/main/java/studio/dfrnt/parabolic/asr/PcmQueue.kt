package studio.dfrnt.parabolic.asr

/**
 * Audio waiting to be recognised. In memory only; no Android imports, so it is tested on the JVM. It takes over the
 * arrays it is given and zeroes whatever it does not hand on. `poll` passes that duty to the caller.
 */
internal class PcmQueue(private val capacity: Int = MAX_SAMPLES) {
  private val chunks = ArrayDeque<ShortArray>()
  private var accepted = 0 // over the whole recording: polling makes no room
  private var closed = false

  /** True once only: for the chunk that reaches the cap. */
  @Synchronized
  fun offer(chunk: ShortArray): Boolean {
    val room = if (closed) 0 else capacity - accepted
    if (room == 0) {
      chunk.fill(0)
      return false
    }
    val kept = if (chunk.size > room) chunk.copyOf(room).also { chunk.fill(0) } else chunk
    chunks.addLast(kept)
    accepted += kept.size
    return accepted == capacity
  }

  @Synchronized
  fun poll(): ShortArray? = chunks.removeFirstOrNull()

  /** Throws the recording away. Nothing offered afterwards is kept. */
  @Synchronized
  fun clear() {
    closed = true
    chunks.forEach { it.fill(0) }
    chunks.clear()
  }

  companion object {
    const val MAX_SAMPLES = 480_000 // 30 s at 16 kHz
  }
}
