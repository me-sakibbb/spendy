package com.spendy.app.nfc

import android.app.Activity
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Reads an NFC-F tag immediately when Android launches or resumes MainActivity via
 * ACTION_TECH_DISCOVERED, before the card moves away during React Native cold start.
 */
class SpendyNfcActivityLifecycleListener : ReactActivityLifecycleListener {
  private val executor = Executors.newSingleThreadExecutor()

  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    handleIntent(activity?.intent)
  }

  override fun onResume(activity: Activity) {
    NfcForegroundController.onActivityResumed(activity)
  }

  override fun onPause(activity: Activity) {
    NfcForegroundController.onActivityPaused(activity)
  }

  override fun onNewIntent(intent: Intent?): Boolean {
    return handleIntent(intent)
  }

  private fun handleIntent(intent: Intent?): Boolean {
    if (intent == null || intent.action != NfcAdapter.ACTION_TECH_DISCOVERED) {
      return false
    }
    if (intent.getBooleanExtra(EXTRA_CONSUMED, false)) {
      return true
    }
    intent.putExtra(EXTRA_CONSUMED, true)
    NfcForegroundController.markIntentTapHandled()

    val tag = extractTag(intent)
    if (tag == null) {
      NfcTapStore.dispatch(
        mapOf(
          "id" to UUID.randomUUID().toString(),
          "error" to "No NFC card detected — hold your card steady against the back of your phone",
          "scannedAtMs" to System.currentTimeMillis(),
        ),
      )
      return true
    }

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

    return true
  }

  @Suppress("DEPRECATION")
  private fun extractTag(intent: Intent): Tag? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(NfcAdapter.EXTRA_TAG, Tag::class.java)
    } else {
      intent.getParcelableExtra(NfcAdapter.EXTRA_TAG)
    }
  }

  companion object {
    private const val EXTRA_CONSUMED = "com.spendy.app.nfc.EXTRA_CONSUMED"
  }
}
