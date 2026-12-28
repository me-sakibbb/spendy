package com.spendy.app.nfc

import java.util.concurrent.CopyOnWriteArraySet

/**
 * Thread-safe bridge between Android NFC intent callbacks and the JS SpendyNfcModule.
 * Buffers the latest tap payload during cold start until JS calls consumePendingTap().
 */
internal object NfcTapStore {
  @Volatile
  private var pendingTap: Map<String, Any>? = null

  val observers: CopyOnWriteArraySet<(Map<String, Any>) -> Unit> = CopyOnWriteArraySet()

  fun dispatch(payload: Map<String, Any>) {
    synchronized(this) {
      pendingTap = payload
    }
    observers.forEach { observer ->
      observer(payload)
    }
  }

  fun consumePending(): Map<String, Any>? {
    synchronized(this) {
      val current = pendingTap
      pendingTap = null
      return current
    }
  }
}
