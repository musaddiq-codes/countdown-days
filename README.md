# TickToo / Time Left: offline-first countdowns

An Expo (SDK 58) React Native app for counting down to events. It is **local-first**: everything
lives in an on-device SQLite database, there is **no account, no login, and no server**. Pro features are
sold through Google Play Billing, managed by RevenueCat.

> The old NestJS API (`../time-left-api`) is **legacy and unused**. The app never calls it.

## What changed from the server version

| Before | Now |
| --- | --- |
| Login / register / forgot password, JWT in SecureStore | None. App opens straight to the dashboard |
| Events cached in AsyncStorage + synced to NestJS | Events in SQLite (`expo-sqlite`), nothing is synced |
| Account/profile screen, sync banner, "Sync now", logout | Removed. Settings has Subscription, Preferences, Data & Backup |
| – | Free/Pro plans via RevenueCat, CSV / Excel / JSON import & export |

## Setup

```bash
npm install
cp .env.example .env        # then fill in the RevenueCat public key
npx expo start --dev-client # needs a development build, see below
```

### Environment variables (public values only)

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_REVENUECAT_API_KEY` | RevenueCat **public SDK key**. `test_…` = RevenueCat Test Store (development only). `goog_…` = Google Play (use this for the Play Store build). |

Never put a RevenueCat secret key (`sk_…`), a Google service-account JSON, or any other server credential in
the app or this repo. Anything `EXPO_PUBLIC_*` is readable from the APK.
If the key is missing the app still runs fully on the Free plan and shows "Subscription unavailable".

For EAS cloud builds, provide the same variable to the build (EAS environment variables, or the build profile `env`);
it is a public key either way.

### Builds

Native modules (SQLite, RevenueCat) do **not** run in Expo Go.

```bash
npx eas-cli@latest build --profile development --platform android   # dev client (APK)
npx eas-cli@latest build --profile production  --platform android   # AAB for Google Play
```

## Plans and feature gating

All limits and flags live in one file: `src/features/subscription/planConfig.ts`.

| | Free | Pro |
| --- | --- | --- |
| Active countdowns (target date in the future) | **5** | Unlimited |
| Create / edit / delete / sort / filter, export & import | ✓ | ✓ |

* The limit is enforced in the use-case layer (`events.service.ts`, inside the same SQLite transaction as the
  insert), not by hiding buttons. Reaching it shows an upgrade prompt.
* Finished countdowns do not count. Editing a finished event so it is active again does count.
* **If Pro ends, nothing is hidden or deleted.** The user can still view, edit, export and delete everything;
  they just cannot create/re-activate events while at or above the Free limit.
* **Imports are not limited by plan.** This is a deliberate trade-off (data preservation, restoring a backup
  on a new phone). It means a Free user can exceed the limit via import. Client-side gating is a practical
  control, not tamper-proof authorization; a modified APK can bypass it.
* Premium themes / extra customization / widgets are **proposed but not implemented** (the app has no such
  features), so they are intentionally not sold or listed in the paywall.

## RevenueCat + Google Play setup (manual steps)

1. **Google Play Console**: create the app `com.omnix.timeleft`, upload a build to an Internal testing track,
   then create products: a subscription `monthly`, a subscription `yearly`, and a one-time (in-app) product `lifetime`.
   Add your tester Google accounts as License testers.
2. **RevenueCat dashboard**: add the Android app (package `com.omnix.timeleft`) and connect Google Play
   (service-account credentials are entered **in the RevenueCat dashboard only**).
3. Import the three products. Create the entitlement **`countdown_days_pro`** and attach all three products.
4. Create an **Offering** (mark it *Current*) with three packages (Monthly, Annual, Lifetime) pointing at the products.
5. (Optional but recommended) Design a **Paywall** for that offering and enable **Customer Center**. The app
   works without them: the Subscription screen lists the offering's packages itself and falls back to the Google
   Play subscription page if Customer Center is unavailable.
6. Copy the **public** Android SDK key (`goog_…`) into `EXPO_PUBLIC_REVENUECAT_API_KEY` for release builds.

Behavior implemented:

* Anonymous RevenueCat user (no login). **Restore Purchases** re-links purchases to the Google Play account on the phone.
* Customer info is refreshed on launch, on returning to the foreground, after a purchase/restore, and via
  RevenueCat's live listener. Offline, RevenueCat's own cache is used; if there is no cached Pro entitlement the app
  stays Free. We never persist an `isPro` flag.
* Cancelled-but-not-expired and grace-period subscriptions follow RevenueCat's entitlement result (still Pro);
  a billing problem is shown to the user.
* A purchase is only reported as successful once the SDK confirms the `countdown_days_pro` entitlement is active.

**Limitation:** Google Play Billing only works for builds installed from Google Play (internal/closed/open testing or
production) on a device with a Play account. A sideloaded APK cannot purchase. No other payment system is used.
The `test_` key uses RevenueCat's Test Store, which is for development only; a Test Store
key must not be shipped in a release build (see RevenueCat's Test Store docs), so release with the `goog_` key.

## Data, migration, and backup

**Database**: `ticktoo.db` (SQLite, WAL). Tables: `events`, `settings`, `app_metadata` (schema version + migration
markers). Migrations are append-only (`src/database/migrations.ts`). Countdown time is always derived from each event's
absolute `targetDate`; nothing is written every second.

**One-time legacy migration** (`src/database/legacyMigration.ts`): on first launch after upgrading, events cached by the
previous app under AsyncStorage keys `ticktoo:events:v1:<userId>` are imported into SQLite.

* Duplicates across account keys are merged by event id: the record with the latest `max(updatedAt, clientUpdatedAt)` wins;
  on an exact tie the record from the alphabetically first storage key wins.
* Legacy `pending` sync ops and `lastSyncedAt` are ignored. Invalid events/corrupt payloads are skipped (counts are logged, never
  the content) and left untouched.
* The completion marker is written in the **same transaction** as the inserts, after the row count is verified. It never
  runs twice, so events you delete later never come back. Old event keys are **kept** on the device for recovery
  (a later release can clean them up). Old tokens and the cached user profile are removed only after the commit.
* Saved preferences (12/24-hour, show completed) are carried over.
* `expo-secure-store` and `@react-native-async-storage/async-storage` stay in the app **only** for this migration/cleanup.

> ⚠️ **Events that exist only on the old NestJS server and were never cached on the phone cannot be recovered by this
> offline app.** Export them from the old backend/database (or restore from a user backup) *before* shutting the server down.

**Data & Backup** (Settings): export to **CSV**, **Excel (.xlsx)**, or **JSON backup** through the system share sheet;
import from any of them through the system file picker. Nothing is uploaded anywhere.

* **Columns**: `id, title, description, targetDate, category, priority, color, createdAt, updatedAt`. Headers are matched
  case-insensitively with aliases (e.g. `name`→title, `date`→targetDate, `colour`→color). `title` and `targetDate` are required.
  Defaults: category `Other`, priority `MEDIUM`, color `#8B5CF6`, createdAt = now.
* **Dates** must be ISO-8601 **with a timezone/offset** (`2027-01-15T18:30:00Z` or `…+05:00`). They are stored exactly as
  written. Dates without a timezone or spreadsheet date serials are rejected rather than guessed.
* **Preview first**: file name, rows, new, duplicates, invalid rows (with reasons). Nothing is written until you confirm; you can cancel.
* **Duplicates**: rows with an `id` that already exists → you choose *Skip* (default) or *Update*. Rows without an `id`
  are matched on title (case-insensitive) + the same instant and are always skipped, never overwritten. Duplicate ids/rows
  inside the file are reported as invalid.
* **Transactional**: the import is a single SQLite transaction. If anything fails, nothing is imported. It never wipes data.
* **Limits**: 5 MB and 5,000 rows per import.
* **CSV**: RFC-4180 parsing via PapaParse (quotes, commas, newlines, Unicode); written as UTF-8 with BOM so Excel shows Unicode.
  **Formula-injection protection**: text cells (id, title, description, category) that start with `=`, `+`, `-`, `@`
  (or tab/CR) get a leading `'` on export; import removes exactly one leading `'` from cells shaped `'…` + trigger, so the
  round trip is lossless (including text that already starts with `'`).
* **XLSX**: a small pure-JS writer/reader (`fflate` + `fast-xml-parser`). All cells are written as inline *strings* (never
  formulas), and only the first sheet's cell values are read: formulas are never evaluated; zip parts are size-capped.
* **JSON** (`ticktoo-backup`, version 1) is the lossless format. It holds events only: no settings, subscription or account data.
* **Files are not encrypted.** Anyone who has an exported file can read it. Store backups somewhere you control.
* Restoring a Pro purchase does **not** restore countdowns, and restoring a backup does not restore Pro. They are separate.
* Local data is lost if the app is uninstalled, its data is cleared, or the phone is lost; export backups regularly.

## Project layout

```
src/app/                 routes (tabs: Dashboard, Events, Settings; events/*; subscription; backup/import)
src/database/            SQLite client, migrations, repositories, legacy migration
src/features/events/     schema (zod), use cases (events.service), hydrated store, hooks
src/features/settings/   preferences (SQLite-backed)
src/features/subscription/ planConfig, RevenueCat wrapper (purchases.ts), store
src/features/backup/     csv / xlsx / json services, validation, import transaction, file IO
src/features/app/        startup (database first; subscription refresh runs alongside)
```

## Quality checks

```bash
npx tsc --noEmit    # typecheck
npx expo lint       # lint
npm test            # vitest (65 tests: SQL, migrations, plan limits, import/export, entitlement logic)
npx expo-doctor
```

Tests run in Node against Node's built-in SQLite (a stand-in for `expo-sqlite`) and mocked RevenueCat/AsyncStorage.
They do **not** replace testing on a real device (see below).

### Known pre-existing lint errors (not introduced by the offline conversion)

`npx expo lint` reports 3 errors from the React Compiler rules in code that predates this work:
`src/components/events/EventForm.tsx:98` (`Date.now()` flagged as impure) and
`src/components/ui/ScalePressable.tsx:24-25` (Reanimated shared-value writes in press handlers).

## Manual verification still required (needs a real Android device / Play Console)

- [ ] Development build installs and opens; create/edit/delete/sort/filter in airplane mode; data survives force-close and reboot.
- [ ] Upgrade a device that has the **old** version with cached events → events appear once, deleted ones do not return.
- [ ] Free limit (6th active event blocked), upgrade prompt, then Pro unlocks unlimited.
- [ ] Purchase monthly / yearly / lifetime with a license tester; cancel; let it expire; Restore on a second device with the same Google account.
- [ ] Offline launch with a cached Pro entitlement stays Pro; offline with none stays Free.
- [ ] RevenueCat Paywall and Customer Center render (requires dashboard configuration).
- [ ] CSV / XLSX / JSON export → share sheet; import from Files/Drive on a clean install; open the exported `.xlsx` in Excel/Sheets.
- [ ] Release build uses the `goog_` key, not `test_`.
