package com.spendy.app.nfc

import android.app.Activity
import android.nfc.NfcAdapter
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Coordinates passive foreground NFC-F reader mode when Spendy is in the foreground,
 * preventing Android from showing a generic "NFC tag" system notification while the app is open,
 * and seamlessly hands off to manual "Tap card to sync" scans when requested.
 */
internal object NfcForegroundController {
  private const val READER_FLAGS =
    NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK
  private const val TAP_DEBOUNCE_MS = 2500L

  private val mainHandler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()

  @Volatile
  private var resumedActivity: WeakReference<Activity>? = null

  @Volatile
  private var manualScanActive = false

  @Volatile
  private var lastTapElapsedMs = 0L

  private val passiveCallback = NfcAdapter.ReaderCallback { tag ->
    if (manualScanActive) return@ReaderCallback

    val now = SystemClock.elapsedRealtime()
    if (now - lastTapElapsedMs < TAP_DEBOUNCE_MS) return@ReaderCallback
    lastTapElapsedMs = now

    executor.execute {
      val payload = try {
        val scan = FeliCaCardReader.readTag(tag)
        mapOf(
          "id" to UUID.randomUUID().toString(),
          "idmHex" to (scan["idmHex"] as String),
          "blocksHex" to (scan["blocksHex"] as List<*>),
          "scannedAtMs" to System.currentTimeMillis(),
        )
      } catch (err: Exception) {
        mapOf(
          "id" to UUID.randomUUID().toString(),
          "error" to (err.message ?: "Hold your card steady against the back of your phone and try again"),
          "scannedAtMs" to System.currentTimeMillis(),
        )
      }
      NfcTapStore.dispatch(payload)
    }
  }

  fun onActivityResumed(activity: Activity) {
    resumedActivity = WeakReference(activity)
    if (!manualScanActive) {
      enablePassiveReader(activity)
    }
  }

  fun onActivityPaused(activity: Activity) {
    val current = resumedActivity?.get()
    if (current === activity) {
      resumedActivity = null
    }
    if (!manualScanActive) {
      disablePassiveReader(activity)
    }
  }

  fun beginManualScan() {
    manualScanActive = true
  }

  fun endManualScan() {
    manualScanActive = false
    val activity = resumedActivity?.get() ?: return
    if (!activity.isFinishing && !activity.isDestroyed) {
      enablePassiveReader(activity)
    }
  }

  fun markIntentTapHandled() {
    lastTapElapsedMs = SystemClock.elapsedRealtime()
  }

  private fun enablePassiveReader(activity: Activity) {
    mainHandler.post {
      if (manualScanActive || activity.isFinishing || activity.isDestroyed) return@post
      val adapter = NfcAdapter.getDefaultAdapter(activity) ?: return@post
      if (!adapter.isEnabled) return@post
      try {
        adapter.enableReaderMode(activity, passiveCallback, READER_FLAGS, null)
      } catch (_: Exception) {
      }
    }
  }

  private fun disablePassiveReader(activity: Activity) {
    mainHandler.post {
      try {
        NfcAdapter.getDefaultAdapter(activity)?.disableReaderMode(activity)
      } catch (_: Exception) {
      }
    }
  }
}
