package com.spendy.app.sms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object NotificationStore {
  private const val PREFS_NAME = "spendy_notif_prefs"
  private const val KEY_ALLOWED_PACKAGES = "allowed_packages"
  private const val KEY_QUEUE_JSON = "queue_json"
  private const val MAX_QUEUE_SIZE = 200

  private val lock = Any()

  fun setWatchedPackages(context: Context, packages: List<String>) {
    val normalized = packages
      .map { it.trim().lowercase() }
      .filter { it.isNotEmpty() }
      .toSet()

    synchronized(lock) {
      context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putStringSet(KEY_ALLOWED_PACKAGES, normalized)
        .apply()
    }
  }

  fun isWatched(context: Context, packageName: String): Boolean {
    val norm = packageName.trim().lowercase()
    if (norm.isEmpty()) return false
    synchronized(lock) {
      val allowed = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .getStringSet(KEY_ALLOWED_PACKAGES, emptySet())
      return allowed?.contains(norm) == true
    }
  }

  fun append(
    context: Context,
    id: String,
    packageName: String,
    title: String,
    body: String,
    postedAt: Long,
  ) {
    val normPkg = packageName.trim().lowercase()
    val cleanBody = body.trim()
    if (normPkg.isEmpty() || cleanBody.isEmpty()) return

    synchronized(lock) {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val raw = prefs.getString(KEY_QUEUE_JSON, "[]") ?: "[]"
      val arr = try {
        JSONArray(raw)
      } catch (_: Exception) {
        JSONArray()
      }

      for (i in 0 until arr.length()) {
        val existing = arr.optJSONObject(i) ?: continue
        if (
          existing.optString("packageName") == normPkg &&
          existing.optLong("postedAt") == postedAt &&
          existing.optString("body") == cleanBody
        ) {
          return
        }
      }

      val item = JSONObject().apply {
        put("id", id)
        put("packageName", normPkg)
        put("title", title.trim())
        put("body", cleanBody)
        put("postedAt", postedAt)
      }
      arr.put(item)

      val trimmed = if (arr.length() > MAX_QUEUE_SIZE) {
        val next = JSONArray()
        val start = arr.length() - MAX_QUEUE_SIZE
        for (i in start until arr.length()) {
          next.put(arr.get(i))
        }
        next
      } else {
        arr
      }

      prefs.edit().putString(KEY_QUEUE_JSON, trimmed.toString()).apply()
    }
  }

  fun readSince(context: Context, sinceMs: Long, limit: Int): List<Map<String, Any>> {
    val clampedLimit = limit.coerceIn(1, 500)
    val items = mutableListOf<JSONObject>()

    synchronized(lock) {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val raw = prefs.getString(KEY_QUEUE_JSON, "[]") ?: "[]"
      val arr = try {
        JSONArray(raw)
      } catch (_: Exception) {
        JSONArray()
      }
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        if (obj.optLong("postedAt") >= sinceMs) {
          items.add(obj)
        }
      }
    }

    items.sortBy { it.optLong("postedAt") }
    return items.take(clampedLimit).map { obj ->
      mapOf(
        "id" to obj.optString("id"),
        "packageName" to obj.optString("packageName"),
        "title" to obj.optString("title"),
        "body" to obj.optString("body"),
        "postedAt" to obj.optLong("postedAt").toDouble(),
      )
    }
  }
}
