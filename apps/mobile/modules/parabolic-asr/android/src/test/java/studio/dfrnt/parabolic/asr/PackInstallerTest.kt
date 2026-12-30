package studio.dfrnt.parabolic.asr

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.SocketTimeoutException
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.GZIPOutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private fun gzip(bytes: ByteArray): ByteArray {
  val out = ByteArrayOutputStream()
  GZIPOutputStream(out).use { it.write(bytes) }
  return out.toByteArray()
}

private fun sha(bytes: ByteArray) =
  MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

private fun content(seed: Int, size: Int) = ByteArray(size) { (it * 31 + seed + it / 251).toByte() }

/** One file of a pack, with the download that makes it. */
private class Fixture(name: String, val plain: ByteArray) {
  val packed = gzip(plain)
  val spec = PackSpec(name, "https://github.com/x/$name.gz", packed.size.toLong(), sha(packed), plain.size.toLong(), sha(plain))
}

/** Blocks on read, as a stalled socket does, until something closes it. */
private class Stalled : InputStream() {
  val reading = CountDownLatch(1)
  private val closed = CountDownLatch(1)

  override fun read(): Int {
    reading.countDown()
    closed.await(5, TimeUnit.SECONDS)
    throw IOException("closed")
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int) = read()

  override fun close() = closed.countDown()
}

private class Endless : InputStream() {
  var served = 0L

  override fun read(): Int {
    served += 1
    return 0
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    served += length
    return length
  }
}

class PackInstallerTest {
  @get:Rule val folder = TemporaryFolder()

  private val asr = Fixture(PackFiles.ASR, content(1, 200_000))
  private val vad = Fixture(PackFiles.VAD, content(2, 30_000))
  private val pair = listOf(asr, vad)
  private var free = 1_000_000_000L
  private var releases = 0
  private var releasable = true
  private var now = 0L
  private var onRelease: () -> Unit = {}

  private val dir get() = File(folder.root, "asr")
  private val marker get() = File(dir, "installed")

  private val installer by lazy {
    PackInstaller(
      dir,
      marker,
      freeSpace = { free },
      releaseModel = {
        releases += 1
        onRelease()
        releasable
      },
      nanoTime = { now },
    )
  }

  private fun source(stream: InputStream) = PackSource(stream) { stream.close() }
  private fun source(bytes: ByteArray) = source(ByteArrayInputStream(bytes))

  private fun install(
    files: List<Fixture> = pair,
    job: InstallJob = installer.begin(),
    progress: (Long, Long, String) -> Unit = { _, _, _ -> },
    serve: (Fixture) -> PackSource = { source(it.packed) },
  ) = installer.install(job, files.map { it.spec }, { spec, _ -> serve(files.first { it.spec == spec }) }, progress)

  private fun import(vararg bytes: ByteArray) =
    installer.importFiles(installer.begin(), pair.map { it.spec }, bytes.map { b -> { _: InstallJob -> source(b) } }) { _, _, _ -> }

  private fun codeOf(work: () -> Unit): String {
    try {
      work()
    } catch (e: PackException) {
      return e.code
    }
    fail("expected a PackException")
    return ""
  }

  private fun files() = dir.list()?.sorted() ?: emptyList()

  private fun assertInstalled(expected: List<Fixture> = pair) {
    assertEquals(listOf(PackFiles.ASR, "installed", PackFiles.VAD).sorted(), files())
    expected.forEach { assertArrayEquals(it.plain, File(dir, it.spec.name).readBytes()) }
    assertEquals(PackInfo("installed", expected.sumOf { it.plain.size.toLong() }), installer.info())
  }

  private fun flipped(bytes: ByteArray) = bytes.copyOf().also { it[it.size / 2] = (it[it.size / 2].toInt() xor 1).toByte() }

  @Test fun installsAGoodPair() {
    assertEquals(PackInfo("absent", 0), installer.info())
    install()
    assertInstalled()
  }

  @Test fun oneFlippedByteLeavesNothingBehind() {
    assertEquals("E_CHECKSUM", codeOf { install { source(if (it === asr) flipped(it.packed) else it.packed) } })
    assertEquals(emptyList<String>(), files())
  }

  // The same bytes once unpacked, but not the pinned download.
  @Test fun aDownloadThatIsNotThePinnedOneIsRefused() {
    val spec = vad.spec.copy(gzSha256 = asr.spec.gzSha256)
    val code = codeOf {
      installer.install(installer.begin(), listOf(asr.spec, spec), { s, _ -> source(if (s == spec) vad.packed else asr.packed) }, { _, _, _ -> })
    }
    assertEquals("E_CHECKSUM", code)
    assertEquals(emptyList<String>(), files())
  }

  @Test fun aWrongUnpackedHashLeavesNothingBehind() {
    val spec = vad.spec.copy(sha256 = asr.spec.sha256)
    val code = codeOf {
      installer.install(installer.begin(), listOf(asr.spec, spec), { s, _ -> source(if (s == spec) vad.packed else asr.packed) }, { _, _, _ -> })
    }
    assertEquals("E_CHECKSUM", code)
    assertEquals(emptyList<String>(), files())
  }

  @Test fun cancelInterruptsABlockedReadAndLeavesNothing() {
    val stalled = Stalled()
    val job = installer.begin()
    val result = AtomicReference<String>()
    val worker = Thread { result.set(codeOf { install(job = job) { source(stalled) } }) }
    worker.start()
    assertTrue(stalled.reading.await(2, TimeUnit.SECONDS))
    job.abort("E_CANCELLED")
    worker.join(2_000)
    assertFalse(worker.isAlive)
    assertEquals("E_CANCELLED", result.get())
    assertEquals(emptyList<String>(), files())
  }

  @Test fun cancelBeforeTheFirstByteStillCancels() {
    val job = installer.begin()
    job.abort("E_CANCELLED")
    assertEquals("E_CANCELLED", codeOf { install(job = job) })
    assertEquals(emptyList<String>(), files())
  }

  @Test fun theFirstReasonToStopWins() {
    val job = installer.begin()
    job.abort("E_METERED")
    job.abort("E_CANCELLED")
    assertEquals("E_METERED", codeOf { install(job = job) })
  }

  @Test fun aFailedSecondFileKeepsTheOlderPackWorking() {
    install()
    val newer = listOf(Fixture(PackFiles.ASR, content(3, 100_000)), Fixture(PackFiles.VAD, content(4, 10_000)))
    val code = codeOf {
      install(newer) { if (it.spec.name == PackFiles.VAD) throw IOException("gone") else source(it.packed) }
    }
    assertEquals("E_NETWORK", code)
    assertEquals(0, releases - 1) // only the first install asked for the model to be freed
    assertInstalled()
  }

  @Test fun aNewPackReplacesTheOldOneAfterTheModelIsFreed() {
    install()
    val newer = listOf(Fixture(PackFiles.ASR, content(3, 100_000)), Fixture(PackFiles.VAD, content(4, 10_000)))
    onRelease = {
      // No marker, so nothing loads the pack again; the files are still untouched.
      assertFalse(marker.exists())
      assertArrayEquals(asr.plain, File(dir, PackFiles.ASR).readBytes())
    }
    install(newer)
    assertInstalled(newer)
  }

  @Test fun aModelThatWillNotFreeKeepsTheOldPack() {
    install()
    releasable = false
    val newer = listOf(Fixture(PackFiles.ASR, content(3, 100_000)), Fixture(PackFiles.VAD, content(4, 10_000)))
    assertEquals("E_ENGINE", codeOf { install(newer) })
    assertInstalled()
    assertEquals("E_ENGINE", codeOf { installer.delete(installer.begin()) })
    assertInstalled()
  }

  @Test fun cancelWhileTheModelIsBeingFreedKeepsTheOldPack() {
    install()
    val job = installer.begin()
    onRelease = { job.abort("E_CANCELLED") }
    assertEquals("E_CANCELLED", codeOf { install(job = job) })
    assertInstalled()
  }

  @Test fun aDownloadStopsAtItsDeclaredSize() {
    val endless = Endless()
    assertEquals("E_CHECKSUM", codeOf { install { source(endless) } })
    assertEquals(asr.spec.gzBytes + 1, endless.served)
    assertEquals(emptyList<String>(), files())
  }

  @Test fun unpackingStopsAtTheDeclaredSize() {
    val bomb = Fixture(PackFiles.ASR, ByteArray(5_000_000))
    val spec = bomb.spec.copy(bytes = 100_000)
    var largest = 0L
    val code = codeOf {
      installer.install(installer.begin(), listOf(spec, vad.spec), { s, _ -> source(if (s == spec) bomb.packed else vad.packed) }, { _, _, _ ->
        now += 200_000_000
        largest = maxOf(largest, File(dir, "${PackFiles.ASR}.part").length())
      })
    }
    assertEquals("E_CHECKSUM", code)
    assertTrue(largest <= 100_000)
    assertEquals(emptyList<String>(), files())
  }

  @Test fun aStalledReadIsANetworkProblem() {
    val slow = object : InputStream() {
      override fun read(): Int = throw SocketTimeoutException()
      override fun read(buffer: ByteArray, offset: Int, length: Int): Int = throw SocketTimeoutException()
    }
    assertEquals("E_NETWORK", codeOf { install { source(slow) } })
  }

  @Test fun needs80MegabytesFree() {
    free = 79_999_999
    assertEquals("E_SPACE", codeOf { install() })
    free = 80_000_000
    install()
    assertInstalled()
  }

  @Test fun removesWhatAKilledProcessLeft() {
    dir.mkdirs()
    File(dir, "${PackFiles.ASR}.gz.part").writeText("half")
    File(dir, "import-0.part").writeText("half")
    install()
    assertInstalled()
  }

  @Test fun allowsOnlyOneAtATime() {
    val job = installer.begin()
    assertEquals("E_ENGINE", codeOf { installer.begin() })
    install(job = job)
    install() // the first one let go
    assertInstalled()
  }

  @Test fun takesOnlyThePackNames() {
    listOf("../escape", "other.tzf").forEach { name ->
      val spec = asr.spec.copy(name = name)
      val code = codeOf { installer.install(installer.begin(), listOf(spec, vad.spec), { _, _ -> source(asr.packed) }, { _, _, _ -> }) }
      assertEquals("E_ENGINE", code)
    }
    assertEquals("E_ENGINE", codeOf { install(listOf(asr, asr)) })
    assertFalse(File(folder.root, "escape").exists())
  }

  @Test fun countsBothDownloadsAtMostTenTimesASecond() {
    val seen = mutableListOf<Triple<Long, Long, String>>()
    install(progress = { received, total, phase -> seen.add(Triple(received, total, phase)) })
    val total = asr.spec.gzBytes + vad.spec.gzBytes
    // The clock stands still: the first report and the final one.
    assertEquals(listOf(Triple(0L, total, "download"), Triple(total, total, "check")), seen)

    seen.clear()
    install(progress = { received, all, phase ->
      seen.add(Triple(received, all, phase))
      now += 100_000_000
    })
    assertEquals(setOf("download", "check"), seen.map { it.third }.toSet())
    assertEquals(seen.map { it.first }.sorted(), seen.map { it.first })
    assertEquals(Triple(total, total, "check"), seen.last())
  }

  @Test fun importsPackedOrPlainFilesInAnyOrder() {
    import(vad.packed, asr.plain)
    assertInstalled()
  }

  @Test fun importRefusesAWrongOrMissingFile() {
    assertEquals("E_CHECKSUM", codeOf { import(asr.packed, flipped(vad.plain)) })
    assertEquals("E_CHECKSUM", codeOf { import(asr.packed) })
    assertEquals("E_CHECKSUM", codeOf { import(asr.packed, asr.plain) })
    assertEquals(emptyList<String>(), files())
  }

  @Test fun aChangedSizeIsCorruptAndDeletingClearsIt() {
    install()
    File(dir, PackFiles.VAD).appendBytes(byteArrayOf(0))
    assertEquals("corrupt", installer.info().state)
    installer.delete(installer.begin())
    assertEquals(emptyList<String>(), files())
    assertEquals(PackInfo("absent", 0), installer.info())
  }

  @Test fun followsOnlyHttpsRedirectsBetweenTheTwoHosts() {
    val from = URI("https://github.com/dkaraush/tinyasr/raw/c2e/models/a.gz")
    val raw = "https://raw.githubusercontent.com/dkaraush/tinyasr/c2e/models/a.gz"
    assertEquals(URI(raw), redirectTarget(from, raw, 1))
    assertEquals(URI("https://github.com/elsewhere"), redirectTarget(from, "/elsewhere", 5))
    listOf(
      "http://raw.githubusercontent.com/a.gz",
      "https://example.com/a.gz",
      "https://github.com.example.com/a.gz",
      "https://github.com@example.com/a.gz",
      "https://user@github.com/a.gz",
      "https://github.com:8443/a.gz",
      "//example.com/a.gz",
      "ftp://github.com/a.gz",
      "https://exa mple.com/",
      null,
    ).forEach { to -> assertEquals(to, "E_NETWORK", codeOf { redirectTarget(from, to, 1) }) }
    assertEquals("E_NETWORK", codeOf { redirectTarget(from, raw, 6) })
    assertEquals("E_NETWORK", codeOf { packUrl("http://github.com/a.gz") })
    assertEquals(from, packUrl(from.toString()))
  }
}
