# ADR 0001: Client-Side Google Drive Two-Way Diary Sync & Encryption

- **Status:** Accepted
- **Date:** 2026-12-03
- **Scope:** Epilepsy & Headache Diary (`beaware-diary` IndexedDB), local backup Export/Import, and Google Drive synchronization in `webapp`.

---

## 1. Context & Constraints

Be Aware n' Be Around (`webapp`) is a **100% static React 19 + Vite PWA** deployed to `care.epilepsy.org.hk` (with configurable staging/testing paths and origins). The Diary view makes an explicit privacy guarantee to patients and caregivers:

> *"Privacy: data is stored only on your device or in your cloud, never uploaded to the Foundation."*

Key requirements and constraints:
1. **No Foundation backend for diary data:** All diary records (`entries`, `medications`, `medicationPhotos`) live strictly in device-local IndexedDB (`beaware-diary`) and sync directly from the user's browser to the user's own Google Drive.
2. **Offline-first PWA:** Logging seizures, headaches, and medications must work reliably offline (e.g., on transit, in hospitals, or in airplane mode) and reconcile cleanly when back online.
3. **Active two-way sync across devices:** Users may edit on multiple devices or restore on a new phone. Deletions must propagate without resurrecting deleted entries, concurrent edits must never silently overwrite another client's upload, and true conflicts must be surfaced to the user for explicit resolution.
4. **Optional client-side passphrase encryption:** Users who want end-to-end protection against even Google account exposure can set a passphrase covering **both** Google Drive snapshots and manual local Export/Import files, with clear guidance explaining *why* to set it, *when* they will need it, and that forgotten passphrases cannot be recovered.
5. **Configurable environments:** Production (`care.epilepsy.org.hk`), staging, and local development must remain isolated so test backups never collide with real user data.

---

## 2. Key Architectural Decisions & Tradeoffs

### 2.1 Authentication: 100% Static GIS Token Model (Modular Adapter)
- **Decision:** Use Google Identity Services (`google.accounts.oauth2.initTokenClient`) directly in the browser with no backend server. Isolate all auth logic behind `src/services/googleAuth.js`.
- **Tradeoff:** Google never issues a `refresh_token` to pure client-side web apps — access tokens live in memory for **~1 hour** (we treat tokens as expired with a 60-second safety margin).
  - While the session token is active, edits auto-sync silently in the background.
  - Once the 1-hour token expires (e.g., after closing and reopening an iOS Home Screen PWA the next day), browsers block popups outside a direct user gesture. The app therefore **never** fires background OAuth popups; instead, it displays a persistent 1-tap **"Sync now (N unsynced changes)"** indicator that calls `requestAccessToken()` inside a real click handler.
- **Escape hatch:** Because `googleAuth.js` exposes a tiny adapter interface (`isConfigured`, `getCachedToken`, `requestAccessToken`, `revokeAndDisconnect`), switching to a lightweight OAuth token-broker endpoint later only requires replacing one module without touching the Drive client, sync engine, encryption, or UI.

### 2.2 Google Drive Scope: Hidden `drive.appdata` (`appDataFolder`)
- **Decision:** Request only `https://www.googleapis.com/auth/drive.appdata`.
- **Why `drive.appdata` over `drive.file` or `drive`:**
  - **Least privilege & privacy:** The app cannot read or see any other file in the user's Google Drive, and sensitive medical backups stay hidden from casual My Drive browsing/sharing. Users cannot accidentally rename, move, or break backup files in My Drive, while manual **Export data** already exists for portable user-visible archives.
  - **Non-sensitive scope:** Google classifies `drive.appdata` as **Non-Sensitive**, avoiding annual CASA third-party security audits required by restricted scopes (`drive` / `drive.readonly`). Production still completes standard Google OAuth Brand Verification (verified `epilepsy.org.hk` domain + hosted Privacy Policy).
  - **New-device restore & project isolation:** `appDataFolder` is scoped per **(Google Account, Google Cloud Project)**, not per device or domain. Restoring on a new phone works automatically when signing into the same Google Account against the same Google Cloud Project. Crucially, **Production (`care.epilepsy.org.hk`) and Staging/Dev MUST use separate Google Cloud Projects** (`VITE_GOOGLE_CLIENT_ID`) so staging tests never pollute production backups.

### 2.3 Storage Topology: Append-Only Immutable Snapshots + `parentIds` DAG
- **Decision:** Never overwrite a single mutable Drive file (`PATCH`) and never maintain a shared `manifest.json` index file. Every upload creates a **new immutable snapshot file** via atomic `POST` with lineage metadata (`parentIds`) stored in that file's `appProperties`.
- **Why:** Google Drive v3 binary media uploads do not guarantee strict atomic compare-and-swap locking (`If-Match` behaves inconsistently on media uploads). Immutable `POST`-only files make write-write overwrites **impossible** and eliminate shared-index write conflicts completely.

---

## 3. Storage, Archive & Encryption Format

### 3.1 IndexedDB Schema `v3` (`beaware-diary`)
Existing stores (`entries`, `medications`, `medicationPhotos`) and their compound indexes stay completely untouched so no existing list/calendar/report queries need tombstone filtering:
- **`tombstones`** (`keyPath: 'key'`, where `key = "${store}:${id}"`):
  - Shape: `{ key, id, store: 'entries' | 'medications' | 'medicationPhotos', deletedAt: '<ISO-8601>' }`.
  - Written atomically in the same `readwrite` transaction whenever a record is deleted; cleared automatically if that `id` is recreated or restored; pruned after **90 days**.
- **`syncMeta`** (`keyPath: 'key'`, local-only — never exported):
  - `syncState`: `{ connected, lastSyncedHeadId, lastSyncedAt, syncedBaseline, deviceId }`.
  - `encryptionKey`: `{ key: CryptoKey (non-extractable), salt, iterations, configuredAt }`.

### 3.2 Backup Archive Format `v0.2`
- Extends `v0.1` (`data.json` + uncompressed `photos/<id>.<ext>` in `.zip`, 50 MiB cap) by adding `stores.tombstones` inside `data.json`.
- Registers `'v0.1' -> 'v0.2'` in `MIGRATIONS` (defaulting `tombstones: []`) so all existing `v0.1` local backups remain 100% importable.

### 3.3 Optional Client-Side Encryption Envelope (`BAWE` v1)
Uses the browser's native **Web Crypto API (`crypto.subtle`)** with zero external crypto dependencies, shared identically by Google Drive sync and manual local Export/Import:

```text
+---------------+---------+----------------+-------------------+---------------------------+
| Magic (4 B)   | Ver(1B) | HeaderLen (2B) | Header JSON (UTF8)| AES-256-GCM Ciphertext    |
| "BAWE"        |  0x01   | uint16 BE      | { kdf, iterations,| (zip bytes + 16B auth tag)|
| 42 41 57 45   |         |                |   salt, iv }      |                           |
+---------------+---------+----------------+-------------------+---------------------------+
```

- **KDF:** `PBKDF2-SHA256`, **`600,000` iterations**, random **16-byte salt** → 256-bit `AES-GCM` key.
- **Cipher:** `AES-256-GCM` with a fresh random **12-byte IV** on every export/upload. Any wrong passphrase or tampered byte fails GCM authentication deterministically (`BackupError('INVALID_PASSPHRASE')`).
- **Trusted-device UX & performance:** PBKDF2 600k runs only during setup, rotation, or first-time unlock on a new device (~150–400ms on mobile). The derived **non-extractable `CryptoKey`** is stored in IndexedDB `syncMeta` (the raw passphrase is never stored anywhere), allowing routine auto-sync encryption/decryption in `<5ms` without re-prompting.
- **Passphrase rotation across devices:** If Device A enables or rotates the passphrase and uploads an encrypted snapshot, Device B detects `PASSPHRASE_REQUIRED` / `INVALID_PASSPHRASE` on download, pauses sync without altering local IndexedDB, and prompts for the updated passphrase.

---

## 4. Sync Protocol, DAG Convergence & Safety Invariants

### 4.1 Snapshot Metadata (`appProperties`)
Each uploaded file sets `parents: ['appDataFolder']` and `appProperties`:
- `kind`: `'diary-snapshot'`
- `schema`: `'v0.2'`
- `deviceId`: this browser's `installId`
- `encrypted`: `'0'` or `'1'`
- `exportedAt`: ISO-8601 timestamp
- `p0`, `p1`, ...: comma-separated `parentIds` chunked within Google Drive's 124-byte-per-property limit.

Payloads `<= 5 MiB` upload via atomic `POST /upload/drive/v3/files?uploadType=multipart`; payloads `> 5 MiB` automatically switch to `uploadType=resumable`. In both modes, incomplete uploads never appear in `files.list`.

### 4.2 Active Heads & Pull-Before-Push
Every sync starts by listing all non-trashed `diary-snapshot` files in `spaces=appDataFolder` (paginating `nextPageToken` until exhausted):

```js
const referenced = new Set(files.flatMap((f) => f.parentIds));
const activeHeads = files.filter((f) => !referenced.has(f.id));
```

- **Empty new device protection:** If local IndexedDB has no records and remote `activeHeads` exist, the client restores remote data directly and **never** uploads an empty snapshot.
- **Pull-before-Push:** A client never uploads without first pulling and merging any remote head(s) it has not yet incorporated.

### 4.3 Deterministic 3-Way Diff & User Conflict Resolution
Each record is fingerprinted with a canonical sorted-key JSON SHA-256 hash (and SHA-256 of raw bytes + `mimeType` for photos) so identical edits on two devices never trigger false conflicts.

Given `(base, local, remote)` for each record `id`:

| Local vs. Base | Remote vs. Base | Result |
| :--- | :--- | :--- |
| Unchanged | Added / Updated / Deleted | Auto-apply remote silently |
| Added / Updated / Deleted | Unchanged | Keep local (queued for upload) |
| Changed identically | Changed identically | No-op |
| Changed/Deleted | Changed/Deleted differently | **Conflict** — pause & prompt user |

- **User conflict actions:**
  - `keep-local`: Keep this device's record (or deletion tombstone).
  - `keep-remote`: Adopt Google Drive's record (or deletion tombstone).
  - `keep-both` (diary `entries` on `edit-edit` conflicts): Keep local entry and insert remote entry as a cloned copy with a new UUID.
- **Conservative 2-way fallback (`base === null`):** If an ancient ancestor was already pruned or two pre-populated devices sync for the first time, records present on only one side auto-merge, identical records no-op, and any differing record surfaces as a user conflict rather than silently overwriting.

### 4.4 Simultaneous Upload Fork Convergence & LCA Base Selection
If Phone A and Phone B both list `file_1` at the exact same moment and both upload (`POST`):

```text
          ┌──► file_A (parentIds: [file_1])   ← Phone A
file_1 ───┤
          └──► file_B (parentIds: [file_1])   ← Phone B
                    │
                    ▼  (Post-upload check sees 2 heads; LCA(file_A, file_B) = file_1)
               file_M (parentIds: [file_A, file_B])  ← Converged head
```

1. **Zero overwrite:** Both `file_A` and `file_B` coexist safely in `appDataFolder`.
2. **Exact LCA 3-way base:** When merging `file_A` and `file_B`, the client MUST NOT use `file_A` as the 3-way base (which would mistake Phone A's edits for "unchanged"). Instead, a BFS over `parentIds` finds `LCA(file_A, file_B) = file_1`, and `syncedBaseline` does **not** advance until post-upload verification confirms a single head.
3. **Leader tie-breaker:** Immediately after uploading, the client merges its own `POST` response into a fresh `files.list`. If `activeHeads.length > 1`, the client whose head has the lexicographically smaller `fileId` converges immediately into `file_M` (`parentIds: [file_A, file_B]`), while the other waits a short jitter (~2.5s) and re-lists (usually fast-forwarding straight to `file_M`). Even if both merge simultaneously, deterministic non-conflicting merges produce identical content and collapse cleanly on the next sync.
4. **Next sync on Phone B:** Phone B sees `activeHeads = [file_M]`, walks `file_M.parentIds`, and sees its own `file_B` is an ancestor of `file_M`. Thus `LCA(file_B, file_M) = file_B` (already Phone B's local `syncedBaseline` — zero extra downloads!). Phone B fast-forwards cleanly to `file_M`, or merges only its brand-new edits since `file_B` and uploads `file_N` (`parentIds: [file_M]`).

### 4.5 `files.list` Eventual Consistency & Safe Idempotent Pruning
- **Brief Drive listing lag:** The uploading client merges its own `POST` response into its local `files.list` view immediately. If a sibling upload is temporarily invisible for ~200ms, it stays untouched and merges on the next sync.
- **Pruning invariants:** A client may `DELETE` snapshot `X` **only** when all three hold:
  1. `X` is referenced in another snapshot's `parentIds` (never a live head).
  2. `X` is outside the **newest 3 ancestors** (rollback buffer).
  3. `X.createdTime` is older than **10 minutes** (grace window for concurrent readers).
- `DELETE` treats `404 Not Found` as idempotent success, and dangling `parentIds` pointing to already-pruned files are safely ignored by both `activeHeads` calculation and LCA BFS.

### 4.6 Multi-Tab & PWA Reload Safety
- **Multi-tab serialization:** All sync cycles execute inside `navigator.locks.request('beaware-diary-sync', ...)` (with an in-tab mutex fallback) so two open tabs on the same browser never race on IndexedDB or Drive.
- **PWA auto-refresh guard:** `App.jsx` hooks `diarySyncCoordinator.isSyncInFlight()` into `setPwaReloadGuard()` in `src/services/pwa.js` so an incoming service worker update never reloads mid-upload and flushes cleanly once sync finishes.

---

## 5. Offline Editing & Reconnection Lifecycle

- **Durable dirty state:** Because `syncedBaseline` lives in IndexedDB `syncMeta`, unsynced counts (`added` / `updated` / `deleted`) survive app closes and device reboots and are recomputed directly from IndexedDB vs. `syncedBaseline`.
- **Foreground sync triggers:**
  1. Debounced post-edit (~5s after any write/delete via `subscribeDiaryChanges`).
  2. `window` `'online'` event.
  3. `document` `'visibilitychange'` → `'visible'`.
  4. App mount when connected and online.
- **Behavior per auth state:**
  - Online + cached token valid (`>= 60s` remaining) → syncs automatically in the background.
  - Online + token expired + unsynced changes → transitions to `'pending-auth'` and displays a 1-tap **"Sync now"** action (no blocked popups).
  - Offline → commits locally, updates durable `unsyncedCount`, and sets `'offline'`.
- **Why not Service Worker `BackgroundSync`:** iOS Safari does not support `BackgroundSync`, and a closed-app service worker cannot refresh an expired Google OAuth token in a 100% static app. Durable IndexedDB baselines + foreground lifecycle triggers + persistent pending indicator work reliably across iOS, Android, and desktop.

---

## 6. Deployment & Google Cloud Console Checklist

Only **2 Google Cloud Projects / OAuth Client IDs** are needed in practice (each Web Client ID accepts multiple Authorized JavaScript Origins; origins are host-only with no path):

1. **Production Project (`care.epilepsy.org.hk`):**
   - Enable **Google Drive API** (`drive.googleapis.com`).
   - Configure OAuth Consent Screen (External, scope `https://www.googleapis.com/auth/drive.appdata`, authorized domain `epilepsy.org.hk`, homepage + Privacy Policy URL) and submit for Google **OAuth Brand Verification** (non-sensitive scope — no CASA audit required).
   - Create OAuth 2.0 Web Application Client ID with Authorized JavaScript Origin: `https://care.epilepsy.org.hk`.
   - Set GitHub Actions repository/environment variable `VITE_GOOGLE_CLIENT_ID` (alongside `VITE_BASE_PATH`).
2. **Dev / Staging Project:**
   - Separate Google Cloud Project (keeps staging `appDataFolder` isolated from production).
   - Enable **Google Drive API**, keep OAuth Consent Screen in **Testing** mode (up to 100 test Google accounts, no verification required).
   - Create 1 Web Application Client ID listing all non-prod origins (`http://localhost:5173`, `http://localhost:4173`, `https://yookoala.github.io`, `https://beawarenbearound.github.io`, staging hosts).
   - Use `scripts/setup-google-oauth.sh` (added in M33) to automate project creation, API enablement, deep-linked Console setup instructions, and `.env.local` / GitHub variable wiring.
