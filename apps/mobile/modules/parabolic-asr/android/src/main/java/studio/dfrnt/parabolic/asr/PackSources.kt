package studio.dfrnt.parabolic.asr

// The Android half of the installer: what kind of network there is, the download itself, and picked files.

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.Closeable
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

private const val TIMEOUT_MS = 15_000
private val REDIRECTS = setOf(301, 302, 303, 307, 308)

/** `PackFile` in src/index.ts. A field left out stays empty, and the installer refuses it. */
internal class PackFile : Record {
  @Field val name: String = ""
  @Field val url: String = ""
  @Field val gzBytes: Long = 0
  @Field val gzSha256: String = ""
  @Field val bytes: Long = 0
  @Field val sha256: String = ""

  fun spec() = PackSpec(name, url, gzBytes, gzSha256, bytes, sha256)
}

private fun connectivity(context: Context) =
  context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

internal fun networkState(context: Context): String {
  val manager = connectivity(context)
  val capabilities = manager.getNetworkCapabilities(manager.activeNetwork)
  return when {
    capabilities == null || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) -> "offline"
    capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) -> "unmetered"
    else -> "metered"
  }
}

/** For a download the person allowed on Wi-Fi only. */
internal fun requireUnmetered(context: Context) {
  when (networkState(context)) {
    "metered" -> throw PackException("E_METERED")
    "offline" -> throw PackException("E_NETWORK")
  }
}

/** Stops `job` when the default network stops being unmetered, until closed. */
internal fun watchUnmetered(context: Context, job: InstallJob): Closeable {
  val manager = connectivity(context)
  val callback = object : ConnectivityManager.NetworkCallback() {
    override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
      if (!networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) job.abort("E_METERED")
    }

    // Called for the default network only when nothing takes its place.
    override fun onLost(network: Network) {
      job.abort("E_NETWORK")
    }
  }
  manager.registerDefaultNetworkCallback(callback)
  val open = AtomicBoolean(true)
  return Closeable { if (open.getAndSet(false)) manager.unregisterNetworkCallback(callback) }
}

/**
 * A GET that follows redirects itself, so that each hop is checked. Nothing about the person or the phone is sent:
 * the User-Agent is a fixed word, and `identity` keeps Android from unpacking the file on the way.
 */
internal fun openDownload(address: String, job: InstallJob): PackSource {
  var url = packUrl(address)
  var hop = 0
  while (true) {
    job.check()
    val connection = URL(url.toString()).openConnection() as HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = TIMEOUT_MS
    connection.readTimeout = TIMEOUT_MS
    connection.useCaches = false
    connection.setRequestProperty("User-Agent", "Parabolic")
    connection.setRequestProperty("Accept-Encoding", "identity")
    job.onAbort { connection.disconnect() }
    var handedOver = false
    try {
      val status = connection.responseCode
      if (status == HttpsURLConnection.HTTP_OK) {
        val source = PackSource(connection.inputStream) { connection.disconnect() }
        handedOver = true
        return source
      }
      if (status !in REDIRECTS) throw PackException("E_NETWORK")
      hop += 1
      url = redirectTarget(url, connection.getHeaderField("Location"), hop)
    } finally {
      if (!handedOver) connection.disconnect()
    }
  }
}

internal fun openPicked(context: Context, uri: String): PackSource {
  val stream = context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw PackException("E_ENGINE")
  return PackSource(stream) { stream.close() }
}
