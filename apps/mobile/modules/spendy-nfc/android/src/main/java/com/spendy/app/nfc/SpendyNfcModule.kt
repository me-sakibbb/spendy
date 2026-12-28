package com.spendy.app.nfc

import android.app.Activity
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

/**
 * Local Expo module for reading Dhaka Rapid Pass / MRT Pass Sony FeliCa cards via Android NFC-F.
 */
class SpendyNfcModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var activePromise: Promise? = null
  private var activeActivity: Activity? = null
  private var timeoutRunnable: Runnable? = null
  private var tapObserver: ((Map<String, Any>) -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("SpendyNfc")

    Events("onCardTapped")

    Function("isSupported") {
      val context = appContext.reactContext ?: return@Function false
      NfcAdapter.getDefaultAdapter(context) != null
    }

    Function("isEnabled") {
      val context = appContext.reactContext ?: return@Function false
      NfcAdapter.getDefaultAdapter(context)?.isEnabled == true
    }

    Function("openSettings") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(Settings.ACTION_NFC_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      true
    }

    Function("cancelScan") {
      val promise = activePromise
      cleanupReader()
      promise?.reject("CANCELLED", "NFC scan cancelled", null)
    }

    Function("consumePendingTap") {
      NfcTapStore.consumePending()
    }

    OnStartObserving("onCardTapped") {
      val weakModule = WeakReference(this@SpendyNfcModule)
      val observer: (Map<String, Any>) -> Unit = { payload ->
        weakModule.get()?.sendEvent("onCardTapped", payload)
      }
      NfcTapStore.observers.add(observer)
      tapObserver = observer
    }

    OnStopObserving("onCardTapped") {
      tapObserver?.let { NfcTapStore.observers.remove(it) }
      tapObserver = null
    }

    AsyncFunction("scanRapidPassCard") { timeoutMs: Int, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("NO_ACTIVITY", "App is not in foreground", null)
        return@AsyncFunction
      }
      val adapter = NfcAdapter.getDefaultAdapter(activity)
      if (adapter == null) {
        promise.reject("NFC_UNSUPPORTED", "NFC hardware is not available on this device", null)
        return@AsyncFunction
      }
      if (!adapter.isEnabled) {
        promise.reject("NFC_DISABLED", "NFC is turned off in device settings", null)
        return@AsyncFunction
      }

      // Cancel any stale scan before starting a new one.
      val previous = activePromise
      cleanupReader()
      previous?.reject("CANCELLED", "Superseded by new NFC scan", null)

      activePromise = promise
      activeActivity = activity
      NfcForegroundController.beginManualScan()

      val flags = NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK
      val callback = NfcAdapter.ReaderCallback { tag ->
        handleTag(tag)
      }

      mainHandler.post {
        try {
          adapter.enableReaderMode(activity, callback, flags, null)
          val runnable = Runnable {
            val pending = activePromise
            cleanupReader()
            pending?.reject("TIMEOUT", "No Rapid Pass card detected", null)
          }
          timeoutRunnable = runnable
          mainHandler.postDelayed(runnable, timeoutMs.coerceIn(5_000, 120_000).toLong())
        } catch (err: Exception) {
          val pending = activePromise
          cleanupReader()
          pending?.reject("NFC_ERROR", err.message ?: "Could not start NFC reader", err)
        }
      }
    }

    OnDestroy {
      tapObserver?.let { NfcTapStore.observers.remove(it) }
      tapObserver = null
      cleanupReader()
    }
  }

  private fun handleTag(tag: Tag) {
    val promise = activePromise ?: return
    try {
      val result = FeliCaCardReader.readTag(tag)
      cleanupReader()
      promise.resolve(result)
    } catch (err: IllegalArgumentException) {
      cleanupReader()
      promise.reject("UNSUPPORTED_CARD", err.message ?: "Card is not a FeliCa / Rapid Pass card", err)
    } catch (err: Exception) {
      cleanupReader()
      promise.reject("READ_FAILED", err.message ?: "Could not read card — hold steady and try again", err)
    }
  }

  private fun cleanupReader() {
    timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    timeoutRunnable = null
    val activity = activeActivity
    activeActivity = null
    activePromise = null
    if (activity != null) {
      mainHandler.post {
        try {
          NfcAdapter.getDefaultAdapter(activity)?.disableReaderMode(activity)
        } catch (_: Exception) {
        }
        NfcForegroundController.endManualScan()
      }
    } else {
      NfcForegroundController.endManualScan()
    }
  }
}
