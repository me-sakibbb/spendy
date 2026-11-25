package com.spendy.app.sms

import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SpendySmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SpendySms")

    AsyncFunction("readInboxSince") { sinceMs: Double, limit: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      val resolver = context.contentResolver
      val clampedLimit = limit.coerceIn(1, 500)
      val results = mutableListOf<Map<String, Any>>()

      val projection = arrayOf(
        Telephony.Sms._ID,
        Telephony.Sms.ADDRESS,
        Telephony.Sms.BODY,
        Telephony.Sms.DATE
      )
      val selection = "${Telephony.Sms.DATE} >= ?"
      val selectionArgs = arrayOf(sinceMs.toLong().toString())
      val sortOrder = "${Telephony.Sms.DATE} ASC, ${Telephony.Sms._ID} ASC"

      resolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        selection,
        selectionArgs,
        sortOrder
      )?.use { cursor ->
        val idIdx = cursor.getColumnIndexOrThrow(Telephony.Sms._ID)
        val addrIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
        val bodyIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
        val dateIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)

        while (cursor.moveToNext() && results.size < clampedLimit) {
          val id = cursor.getString(idIdx) ?: continue
          val address = cursor.getString(addrIdx) ?: ""
          val body = cursor.getString(bodyIdx) ?: ""
          val date = cursor.getLong(dateIdx)
          if (address.isBlank() || body.isBlank()) continue
          results.add(
            mapOf(
              "id" to id,
              "address" to address,
              "body" to body,
              "date" to date.toDouble()
            )
          )
        }
      }

      results
    }

    AsyncFunction("listRecentSenders") { limit: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<String>()
      val resolver = context.contentResolver
      val clampedLimit = limit.coerceIn(1, 50)
      val seen = LinkedHashSet<String>()

      val projection = arrayOf(Telephony.Sms.ADDRESS)
      val sortOrder = "${Telephony.Sms.DATE} DESC"

      resolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        null,
        null,
        sortOrder
      )?.use { cursor ->
        val addrIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
        var scanned = 0
        while (cursor.moveToNext() && seen.size < clampedLimit && scanned < 200) {
          scanned++
          val address = cursor.getString(addrIdx)?.trim() ?: ""
          if (address.isNotEmpty()) {
            seen.add(address)
          }
        }
      }

      seen.toList()
    }
  }
}
