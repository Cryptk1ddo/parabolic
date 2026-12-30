package studio.dfrnt.parabolic.asr

// No Android imports: PackInstallerTest runs this on a plain JVM. The network and content URIs are in PackSources.kt.

import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.GZIPInputStream
import kotlin.concurrent.thread

private const val MIN_FREE_BYTES = 80_000_000L // both downloads and both unpacked files at once, and some room
private const val FULL_BYTES = 1_000_000L // a write that failed with less than this left ran out of space
private const val PROGRESS_NANOS = 100_000_000L
private const val BUFFER_BYTES = 64 * 1024
private const val MAX_IMPORTS = 4
private const val MAX_REDIRECTS = 5
private val HOSTS = setOf("github.com", "raw.githubusercontent.com")
private val NAMES = listOf(PackFiles.ASR, PackFiles.VAD)
private val SHA256 = Regex("[0-9a-f]{64}")

/** A code only: nothing about a file or an address goes into an error. */
internal class PackException(val code: String) : Exception(code)

internal data class PackSpec(
  val name: String,
  val url: String,
  val gzBytes: Long,
  val gzSha256: String,
  val bytes: Long,
  val sha256: String,
)

internal data class PackInfo(val state: String, val bytes: Long)

/** Cheap enough for the JS thread: the sizes come from the marker, and nothing is hashed. */
internal fun packInfo(dir: File, marker: File): PackInfo {
  if (!marker.isFile) return PackInfo("absent", 0)
  val sizes = try {
    marker.readLines().associate { it.substringBefore(' ') to it.substringAfter(' ').toLongOrNull() }
  } catch (_: IOException) {
    emptyMap()
  }
  val files = NAMES.map { File(dir, it) }
  val whole = files.all { it.isFile && it.length() == sizes[it.name] }
  return PackInfo(if (whole) "installed" else "corrupt", files.sumOf { it.length() })
}

/** An open download or picked file. `abort` must make a read that is blocked on `stream` return or throw. */
internal class PackSource(val stream: InputStream, val abort: () -> Unit) : Closeable {
  override fun close() {
    try {
      stream.close()
    } catch (_: Exception) {
      // Everything that was wanted has been read, or the work has already failed.
    }
  }
}

/** One run of install, import or delete, and the reason it has to stop, if any. */
internal class InstallJob {
  private var reason: String? = null
  private val hooks = mutableListOf<() -> Unit>()

  /** The first reason wins. Callable from any thread, and never blocks it. */
  fun abort(code: String) {
    val pending = synchronized(this) {
      if (reason != null) return
      reason = code
      hooks.toList().also { hooks.clear() }
    }
    run(pending)
  }

  /** `hook` unblocks whatever the worker is waiting on. It runs at once if the job is already stopping. */
  fun onAbort(hook: () -> Unit) {
    synchronized(this) {
      if (reason == null) {
        hooks.add(hook)
        return
      }
    }
    run(listOf(hook))
  }

  fun check() {
    synchronized(this) { reason }?.let { throw PackException(it) }
  }

  // Off the caller's thread: closing a connection can block, and `abort` comes from the JS thread.
  private fun run(pending: List<() -> Unit>) {
    if (pending.isEmpty()) return
    thread(name = "asr-pack-abort") {
      pending.forEach {
        try {
          it()
        } catch (_: Exception) {
          // The worker sees the reason at its next check.
        }
      }
    }
  }
}

/** A download address is used only if it is HTTPS to one of the two hosts, on the usual port, with no user. */
internal fun packUrl(address: String): URI {
  val url = try {
    URI(address)
  } catch (_: Exception) {
    throw PackException("E_NETWORK")
  }
  if (!allowed(url)) throw PackException("E_NETWORK")
  return url
}

/** Where redirect number `hop` (from 1) may lead. The same rule holds on every hop. */
internal fun redirectTarget(from: URI, location: String?, hop: Int): URI {
  if (location == null || hop > MAX_REDIRECTS) throw PackException("E_NETWORK")
  val target = try {
    from.resolve(URI(location))
  } catch (_: Exception) {
    throw PackException("E_NETWORK")
  }
  if (!allowed(target)) throw PackException("E_NETWORK")
  return target
}

private fun allowed(url: URI) = url.scheme == "https" && url.host in HOSTS && url.rawUserInfo == null &&
  (url.port == -1 || url.port == 443)

private data class Digest(val bytes: Long, val sha256: String)

/**
 * Puts the pack's two files in `dir`. They are fetched and checked under temporary names; only then is the marker
 * removed, the model freed, the files renamed into place and the marker written again. Without the marker the pack
 * is absent. Every method but `info` and `begin` blocks, and lets go of its job before it returns or throws.
 */
internal class PackInstaller(
  private val dir: File,
  private val marker: File,
  private val freeSpace: () -> Long,
  private val releaseModel: () -> Boolean,
  private val nanoTime: () -> Long = System::nanoTime,
  private val running: AtomicReference<InstallJob?> = AtomicReference(),
) {
  /** One at a time: E_ENGINE while another run holds the files. */
  fun begin(): InstallJob {
    val job = InstallJob()
    if (!running.compareAndSet(null, job)) throw PackException("E_ENGINE")
    return job
  }

  /** For a job that never reached `install`, `importFiles` or `delete`. */
  fun end(job: InstallJob) {
    running.compareAndSet(job, null)
  }

  fun info(): PackInfo = packInfo(dir, marker)

  /** `downloaded` is called once the network is no longer needed. */
  fun install(
    job: InstallJob,
    files: List<PackSpec>,
    open: (PackSpec, InstallJob) -> PackSource,
    progress: (Long, Long, String) -> Unit,
    downloaded: () -> Unit = {},
  ) = holding(job) {
    prepare(job, files)
    val report = reporter(files, progress)
    var done = 0L
    report(done, "download", false)
    for (spec in files) {
      job.check()
      val source = opened(job, "E_NETWORK") { open(spec, job) }
      val got = source.use {
        copy(job, it.stream, packed(spec), spec.gzBytes, "E_NETWORK") { count -> report(done + count, "download", false) }
      }
      if (got != Digest(spec.gzBytes, spec.gzSha256)) throw PackException("E_CHECKSUM")
      done += spec.gzBytes
    }
    downloaded()
    for (spec in files) unpack(job, spec) { report(done, "check", false) }
    enable(job, files)
    report(done, "check", true)
  }

  /** Each picked file is known by its SHA-256, packed or not. Its name is never looked at. */
  fun importFiles(
    job: InstallJob,
    files: List<PackSpec>,
    sources: List<(InstallJob) -> PackSource>,
    progress: (Long, Long, String) -> Unit,
  ) = holding(job) {
    prepare(job, files)
    if (sources.size > MAX_IMPORTS) throw PackException("E_CHECKSUM")
    val report = reporter(files, progress)
    val largest = files.maxOf { maxOf(it.gzBytes, it.bytes) }
    report(0, "check", false)
    sources.forEachIndexed { index, open ->
      job.check()
      val copied = File(dir, "import-$index.part")
      val got = opened(job, "E_ENGINE") { open(job) }.use {
        copy(job, it.stream, copied, largest, "E_ENGINE") { report(0, "check", false) }
      }
      val target = files.firstOrNull { got == Digest(it.gzBytes, it.gzSha256) }?.let(::packed)
        ?: files.firstOrNull { got == Digest(it.bytes, it.sha256) }?.let(::unpacked)
        ?: throw PackException("E_CHECKSUM")
      move(copied, target)
    }
    var done = 0L
    for (spec in files) {
      // A plain file under this name was matched by its hash just now.
      if (!unpacked(spec).isFile) {
        if (!packed(spec).isFile) throw PackException("E_CHECKSUM")
        unpack(job, spec) { report(done, "check", false) }
      }
      done += spec.gzBytes
      report(done, "check", false)
    }
    enable(job, files)
    report(done, "check", true)
  }

  fun delete(job: InstallJob) = holding(job) {
    retire { }
    var left = false
    NAMES.forEach { name ->
      val file = File(dir, name)
      if (!file.delete() && file.exists()) left = true
    }
    clearTemporary()
    if (left) throw PackException("E_ENGINE")
  }

  private fun <T> holding(job: InstallJob, work: () -> T): T {
    try {
      return work()
    } catch (e: PackException) {
      throw e
    } catch (_: Exception) {
      // What is left is the files themselves; reads from a source are named where they happen.
      job.check()
      throw PackException(if (dir.isDirectory && freeSpace() < FULL_BYTES) "E_SPACE" else "E_ENGINE")
    } finally {
      clearTemporary()
      end(job)
    }
  }

  private fun prepare(job: InstallJob, files: List<PackSpec>) {
    job.check()
    // The only names that ever become paths.
    val known = files.map { it.name }.sorted() == NAMES.sorted() && files.all {
      it.gzBytes > 0 && it.bytes > 0 && SHA256.matches(it.gzSha256) && SHA256.matches(it.sha256)
    }
    if (!known) throw PackException("E_ENGINE")
    if (!dir.isDirectory && !dir.mkdirs()) throw PackException("E_ENGINE")
    clearTemporary() // what a killed process left
    if (freeSpace() < MIN_FREE_BYTES) throw PackException("E_SPACE")
  }

  private fun packed(spec: PackSpec) = File(dir, "${spec.name}.gz.part")

  private fun unpacked(spec: PackSpec) = File(dir, "${spec.name}.part")

  private fun clearTemporary() {
    dir.listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() }
  }

  /** At most ten reports a second, plus the one marked `last`. */
  private fun reporter(files: List<PackSpec>, progress: (Long, Long, String) -> Unit): (Long, String, Boolean) -> Unit {
    val total = files.sumOf { it.gzBytes }
    var sent: Long? = null
    return { received, phase, last ->
      val now = nanoTime()
      val before = sent
      if (last || before == null || now - before >= PROGRESS_NANOS) {
        sent = now
        progress(received, total, phase)
      }
    }
  }

  private fun opened(job: InstallJob, code: String, open: () -> PackSource): PackSource {
    val source = try {
      open()
    } catch (e: Exception) {
      job.check()
      throw e as? PackException ?: PackException(code)
    }
    job.onAbort(source.abort)
    return source
  }

  /** Writes `input` to `out` and syncs it, hashing as it goes. Reads at most one byte past `limit`. */
  private fun copy(
    job: InstallJob,
    input: InputStream,
    out: File,
    limit: Long,
    readCode: String,
    onChunk: (Long) -> Unit,
  ): Digest {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(BUFFER_BYTES)
    var count = 0L
    FileOutputStream(out).use { sink ->
      while (true) {
        job.check()
        val read = try {
          input.read(buffer, 0, minOf(buffer.size.toLong(), limit - count + 1).toInt())
        } catch (_: Exception) {
          job.check() // closing the stream is how a blocked read is stopped
          throw PackException(readCode)
        }
        if (read < 0) break
        if (count + read > limit) throw PackException("E_CHECKSUM")
        sink.write(buffer, 0, read)
        hash.update(buffer, 0, read)
        count += read
        onChunk(count)
      }
      job.check()
      sink.fd.sync()
    }
    return Digest(count, hash.digest().joinToString("") { "%02x".format(it) })
  }

  private fun unpack(job: InstallJob, spec: PackSpec, onChunk: () -> Unit) {
    val got = packed(spec).inputStream().use { raw ->
      val input = try {
        GZIPInputStream(raw)
      } catch (_: IOException) {
        throw PackException("E_CHECKSUM")
      }
      input.use { copy(job, it, unpacked(spec), spec.bytes, "E_CHECKSUM") { onChunk() } }
    }
    if (got != Digest(spec.bytes, spec.sha256)) throw PackException("E_CHECKSUM")
    packed(spec).delete()
  }

  private fun move(from: File, to: File) {
    if (!from.renameTo(to)) throw PackException("E_ENGINE")
  }

  private fun writeMarker(content: ByteArray) {
    val next = File(dir, "${marker.name}.part")
    FileOutputStream(next).use {
      it.write(content)
      it.fd.sync()
    }
    move(next, marker)
  }

  /**
   * Removes the marker, so nothing loads the pack again, then frees the model. The files may be touched only after
   * this returns. If the model stays, or `stillWanted` throws, the marker goes back.
   */
  private fun retire(stillWanted: () -> Unit) {
    val old = if (marker.isFile) marker.readBytes() else null
    if (!marker.delete() && marker.exists()) throw PackException("E_ENGINE")
    try {
      val released = try {
        releaseModel()
      } catch (_: Exception) {
        false
      }
      if (!released) throw PackException("E_ENGINE")
      stillWanted()
    } catch (e: PackException) {
      if (old != null) writeMarker(old)
      throw e
    }
  }

  // Both temporary files have been checked against their SHA-256 in this run.
  private fun enable(job: InstallJob, files: List<PackSpec>) {
    job.check()
    retire { job.check() } // the last point at which cancelling keeps the old pack
    try {
      files.forEach { move(unpacked(it), File(dir, it.name)) }
      writeMarker(files.joinToString("") { "${it.name} ${it.bytes}\n" }.toByteArray())
    } catch (e: Exception) {
      // Half old and half new is no pack at all.
      files.forEach { File(dir, it.name).delete() }
      throw e
    }
  }
}
