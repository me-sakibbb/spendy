package com.spendy.app.sms

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SpendyNotificationModule : Module() {
  private fun hasNotificationAccess(context: Context): Boolean {
    val enabled = Settings.Secure.getString(
      context.contentResolver,
      "enabled_notification_listeners",
    ) ?: return false
    return enabled.split(':').any { it.contains(context.packageName) }
  }

  private fun requestListenerRebindIfNeeded(context: Context): Boolean {
    if (!hasNotificationAccess(context)) return false
    if (!SpendyNotificationListenerService.isConnected && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      try {
        NotificationListenerService.requestRebind(
          ComponentName(context, SpendyNotificationListenerService::class.java),
        )
      } catch (_: Exception) {
        // Best-effort rebind; OEM battery settings may still require toggling access manually.
      }
    }
    return SpendyNotificationListenerService.isConnected
  }

  override fun definition() = ModuleDefinition {
    Name("SpendyNotification")

    AsyncFunction("hasPermission") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      hasNotificationAccess(context)
    }

    AsyncFunction("isListenerConnected") {
      SpendyNotificationListenerService.isConnected
    }

    AsyncFunction("requestRebind") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      requestListenerRebindIfNeeded(context)
    }

    AsyncFunction("openPermissionSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
      true
    }

    AsyncFunction("setWatchedPackages") { packages: List<String> ->
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      NotificationStore.setWatchedPackages(context, packages)
      requestListenerRebindIfNeeded(context)
    }

    AsyncFunction("listInstalledApps") {
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, String>>()
      val pm = context.packageManager
      val launchIntent = Intent(Intent.ACTION_MAIN).apply {
        addCategory(Intent.CATEGORY_LAUNCHER)
      }
      val resolved = pm.queryIntentActivities(launchIntent, PackageManager.MATCH_ALL)
      val seen = LinkedHashMap<String, String>()

      for (info in resolved) {
        val pkg = info.activityInfo?.packageName?.trim()?.lowercase() ?: continue
        if (pkg.isEmpty() || pkg == context.packageName.lowercase() || seen.containsKey(pkg)) continue
        val label = info.loadLabel(pm)?.toString()?.trim()
        seen[pkg] = if (!label.isNullOrEmpty()) label else pkg
      }

      seen.entries
        .sortedBy { it.value.lowercase() }
        .map { (pkg, appName) ->
          mapOf("packageName" to pkg, "appName" to appName)
        }
    }

    AsyncFunction("readQueuedNotifications") { sinceMs: Double, limit: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      requestListenerRebindIfNeeded(context)
      NotificationStore.readSince(context, sinceMs.toLong(), limit)
    }
  }
}
