package com.spendy.app.nfc

import android.app.Activity
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.NfcF
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException

/**
 * Local Expo module for reading Dhaka Rapid Pass / MRT Pass Sony FeliCa cards via Android NFC-F.
 */
class SpendyNfcModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var activePromise: Promise? = null
  private var activeActivity: Activity? = null
  private var timeoutRunnable: Runnable? = null

  override fun definition() = ModuleDefinition {
    Name("SpendyNfc")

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
      cleanupReader()
    }
  }

  private fun handleTag(tag: Tag) {
    val promise = activePromise ?: return
    val nfcF = NfcF.get(tag)
    if (nfcF == null) {
      cleanupReader()
      promise.reject("UNSUPPORTED_CARD", "Card is not a FeliCa / Rapid Pass card", null)
      return
    }

    try {
      nfcF.connect()
      val idm = tag.id
      if (idm == null || idm.size != 8) {
        throw IOException("Invalid FeliCa IDm")
      }

      val blocks = mutableListOf<String>()
      blocks.addAll(readBlocks(nfcF, idm, 0, 10))
      // Second chunk may fail on cards with fewer than 20 history blocks; keep first chunk if so.
      try {
        blocks.addAll(readBlocks(nfcF, idm, 10, 10))
      } catch (_: Exception) {
      }

      val result = mapOf(
        "idmHex" to bytesToHex(idm),
        "blocksHex" to blocks,
      )
      cleanupReader()
      promise.resolve(result)
    } catch (err: Exception) {
      cleanupReader()
      promise.reject("READ_FAILED", err.message ?: "Could not read card — hold steady and try again", err)
    } finally {
      try {
        nfcF.close()
      } catch (_: Exception) {
      }
    }
  }

  private fun readBlocks(nfcF: NfcF, idm: ByteArray, startBlock: Int, count: Int): List<String> {
    val totalLen = 14 + count * 2
    val cmd = ByteArray(totalLen)
    cmd[0] = totalLen.toByte()
    cmd[1] = 0x06.toByte() // Read Without Encryption
    System.arraycopy(idm, 0, cmd, 2, 8)
    cmd[10] = 0x01.toByte() // 1 service
    cmd[11] = 0x0F.toByte() // Service 0x220F little-endian
    cmd[12] = 0x22.toByte()
    cmd[13] = count.toByte()
    for (i in 0 until count) {
      cmd[14 + i * 2] = 0x80.toByte() // 2-byte block list element
      cmd[15 + i * 2] = (startBlock + i).toByte()
    }

    val resp = nfcF.transceive(cmd)
    if (resp.size < 13 || resp[1] != 0x07.toByte()) {
      throw IOException("Unexpected FeliCa response")
    }
    if (resp[10] != 0x00.toByte() || resp[11] != 0x00.toByte()) {
      throw IOException("FeliCa read status error")
    }

    val blockCount = resp[12].toInt() and 0xFF
    val out = ArrayList<String>(blockCount)
    for (i in 0 until blockCount) {
      val offset = 13 + i * 16
      if (offset + 16 > resp.size) break
      out.add(bytesToHex(resp.copyOfRange(offset, offset + 16)))
    }
    return out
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
      }
    }
  }

  private fun bytesToHex(bytes: ByteArray): String {
    val sb = StringBuilder(bytes.size * 2)
    for (b in bytes) {
      sb.append(String.format("%02X", b.toInt() and 0xFF))
    }
    return sb.toString()
  }
}
