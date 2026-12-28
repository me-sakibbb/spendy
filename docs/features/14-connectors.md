# 14. Connectors

Release: `v2` · Status: Done

## Features

### F56. Connectors (Rapid Pass & extensible integrations) `v2` · Done

- Dedicated **Connectors** section in Settings (`/settings/connectors`) alongside Auto-read transactions (`/settings/sms`).
- First built-in connector: **Rapid Pass / MRT Pass (Dhaka)** using:
  1. **Direct NFC Card Tap (Android Sony FeliCa):** Reads live card balance, Metro Line 6 + Hatirjheel bus trips, and recharges (both counter cash top-ups and AVM-applied online recharges) offline via `SpendyNfcModule`.
  2. **Optional `com.bd.rapidpass.app` Notification Watch:** Links Rapid Pass app notifications into F51 `notification_apps` for instant online-recharge alerts.
- Trips queue as `expense` (auto-matched to Transport / learned `category_rules`), and recharges queue as `transfer` (`in`) into the Rapid Pass account from a configurable default funding account (or "Ask on review").
- All imported items flow into Home **Pending transactions** (`sms_imports` with `source_type = 'connector'`) with 2-layer cross-source deduplication (SHA-256 `sms_hash` + time/amount/balance matching against recent `sms_imports` and confirmed `transactions`).

## As built

- **Data:** `public.connectors` table (`20261226133532_connectors.sql`) with RLS, `set_server_seq()`, soft deletes, `provider`, `display_name`, `account_id`, `funding_account_id`, `external_id` (FeliCa IDm), `config` (`lastBalanceMinor`, `watchAppNotifications`), `enabled`, `last_synced_at`, `watermark_ms`; `sms_imports` extended with `source_type = 'connector'`, `connector_id`, and `connector_meta`; `reset_user_data()` updated to wipe `connectors`.
- **Core:** `packages/core/src/connectors.ts` + `connectors.test.ts` (`CONNECTOR_CATALOG`, `connectorFormSchema`, `DHAKA_MRT_STATIONS`, `decodeFeliCaTimestamp`, `parseRapidPassBlock`, `parseRapidPassFeliCaBlocks`, `connectorDedupeInput`, `findConnectorDuplicateMatch`, `buildRapidPassImportTitle`, `resolveRapidPassCategoryId`).
- **Native Android NFC:** `apps/mobile/modules/spendy-nfc/` (`FeliCaCardReader.kt`, `NfcForegroundController.kt`, `NfcTapStore.kt`, `SpendyNfcActivityLifecycleListener.kt`, `SpendyNfcPackage.kt`, `SpendyNfcModule.kt` reading FeliCa service `0x220F` via `NfcF`, passive foreground `FLAG_READER_NFC_F` dispatch in `onResume`/`onPause`, and `ACTION_TECH_DISCOVERED` tap-to-open intent handling + `nfc_tech_filter.xml`), `apps/mobile/plugins/with-nfc-tech-filter.js` registered in `apps/mobile/app.json`, and `apps/mobile/src/lib/nfc.ts` wired into `SpendyProvider`.
- **Shared UI & Routes:** `ConnectorsScreen`, `NfcTapProvider`, `NfcTapHost`, and animated `NfcSwipeOverlay` (`packages/app/src/features/connectors/`), mounted in `SpendyProvider` and `apps/mobile/src/app/(app)/_layout.tsx`; `SettingsScreen` "Connectors" row (`packages/app/src/features/settings/screen.tsx`), `PendingSmsSection` & `ReviewSmsSheet` `connector` badges, mounted at `apps/web/src/app/(app)/settings/connectors/page.tsx` and `apps/mobile/src/app/(app)/settings/connectors.tsx`.

## Decisions

- 2026-12-26: `rapidpass.com.bd` login is gated by Google reCAPTCHA and Android sandboxes `com.bd.rapidpass.app` storage, so Rapid Pass uses offline Android NFC-F (Sony FeliCa service `0x220F`) + optional `com.bd.rapidpass.app` notification watching with 2-layer cross-source deduplication instead of automated server-side portal scraping.
- 2026-12-26: Recharges log as `transfer` (`in`) from a user-configured default funding account into the Rapid Pass account so only actual transit rides count as Transport spending.
- 2026-12-28: Tapping an `NfcF` card launches/resumes Spendy via `ACTION_TECH_DISCOVERED` and reads the FeliCa chip immediately on a background executor in `SpendyNfcActivityLifecycleListener` before React Native cold start finishes, buffering the payload in `NfcTapStore`.
- 2026-12-28: Both tap-to-open and manual "Tap card to sync" share `NfcSwipeOverlay`, queuing new trips/recharges into Home Pending (with direct row review / "Review pending" actions), showing a "No new transactions found" state when up to date, and displaying live balance + recent chip history with a "Connect Rapid Pass" button when no connector is linked yet.
- 2026-12-28: Adopted the **Wallet Pull & Swipe-In** choreography in `NfcSwipeOverlay` paired with a sleek, flat (gradient-free) Midnight Mint generic transit card emerging from Spendy's `#141A18` wallet pocket.
- 2026-12-28: Added `NfcForegroundController` to enable passive foreground `FLAG_READER_NFC_F` reader mode on `onResume`/`onPause` so tapping a card anywhere inside Spendy opens `NfcSwipeOverlay` directly instead of showing an Android "NFC tag" notification.
