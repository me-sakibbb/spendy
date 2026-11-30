package com.spendy.app.sms

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class SpendyNotificationListenerService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    if (sbn.isOngoing) return
    val notification = sbn.notification ?: return
    if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

    val pkg = sbn.packageName?.trim()?.lowercase() ?: return
    if (!NotificationStore.isWatched(applicationContext, pkg)) return

    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim() ?: ""
    val normalText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: ""
    val text = if (bigText.isNotEmpty()) bigText else normalText

    val combinedBody = when {
      title.isNotEmpty() && text.isNotEmpty() -> {
        if (text.startsWith(title, ignoreCase = true)) text else "$title: $text"
      }
      text.isNotEmpty() -> text
      title.isNotEmpty() -> title
      else -> return
    }

    val id = sbn.key ?: "${sbn.id}:${sbn.postTime}"
    NotificationStore.append(
      applicationContext,
      id = id,
      packageName = pkg,
      title = title,
      body = combinedBody,
      postedAt = sbn.postTime,
    )
  }
}
