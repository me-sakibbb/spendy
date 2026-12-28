package com.spendy.app.nfc

import android.nfc.Tag
import android.nfc.tech.NfcF
import java.io.IOException

/**
 * Shared Sony FeliCa (NfcF) reader for Dhaka Rapid Pass / MRT Pass cards (service 0x220F).
 */
internal object FeliCaCardReader {
  fun readTag(tag: Tag): Map<String, Any> {
    val nfcF = NfcF.get(tag)
      ?: throw IllegalArgumentException("Card is not a FeliCa / Rapid Pass card")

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

      return mapOf(
        "idmHex" to bytesToHex(idm),
        "blocksHex" to blocks,
      )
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

  private fun bytesToHex(bytes: ByteArray): String {
    val sb = StringBuilder(bytes.size * 2)
    for (b in bytes) {
      sb.append(String.format("%02X", b.toInt() and 0xFF))
    }
    return sb.toString()
  }
}
