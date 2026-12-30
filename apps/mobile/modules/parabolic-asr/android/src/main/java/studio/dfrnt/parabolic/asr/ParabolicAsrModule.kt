package studio.dfrnt.parabolic.asr

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

// A code and fixed words only: no error from this module may carry audio or text that was said.
private fun notBuilt() = CodedException("E_ENGINE", "Speech recognition isn’t available in this build.", null)

class ParabolicAsrModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ParabolicAsr")

    Events("onSpeech", "onLevel", "onStopped", "onInstall")

    Function("isSupported") { TinyAsr.isSupported }

    speech()
    pack()
  }

  private fun ModuleDefinitionBuilder.speech() {
    Function("prepare") {
      // Nothing to load yet.
    }

    AsyncFunction("start") { _: Int, _: String, promise: Promise -> promise.reject(notBuilt()) }

    AsyncFunction("finish") { _: Int, promise: Promise -> promise.reject(notBuilt()) }

    Function("cancel") { _: Int ->
      // Nothing is ever running yet.
    }
  }

  private fun ModuleDefinitionBuilder.pack() {
    Function("packInfo") { mapOf("state" to "absent", "bytes" to 0) }

    Function("network") { network() }

    AsyncFunction("installPack") { _: List<Map<String, Any>>, _: Boolean, promise: Promise -> promise.reject(notBuilt()) }

    Function("cancelInstall") {
      // Nothing is ever downloading yet.
    }

    AsyncFunction("importPack") { _: List<Map<String, Any>>, _: List<String>, promise: Promise -> promise.reject(notBuilt()) }

    AsyncFunction("deletePack") { promise: Promise -> promise.reject(notBuilt()) }
  }

  private fun network(): String {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val capabilities = manager.getNetworkCapabilities(manager.activeNetwork)
    return when {
      capabilities == null || !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) -> "offline"
      capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) -> "unmetered"
      else -> "metered"
    }
  }
}
