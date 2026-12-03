// Device-local diary backup & merge-restore service (PLAN24 M31-001 + PLAN25 M32-002).
// Exports all persisted `beaware-diary` IndexedDB data stores (`entries`,
// `medications`, `medicationPhotos`, `tombstones` — excluding local-only `syncMeta`)
// into a versioned (`v0.2`) standard `.zip` archive (`data.json` + raw binary
// `photos/<id>.<ext>`), and merges imported `.zip` or plain `.json` backups
// atomically in one multi-store transaction.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BackupError } from './backupError';
import {
  decryptBackupBytes,
  encryptBackupBytes,
  isEncryptedBackupBytes,
} from './diaryCrypto';
import {
  ENTRIES_STORE,
  MEDICATION_PHOTOS_STORE,
  MEDICATIONS_STORE,
  TOMBSTONE_STORES,
  TOMBSTONES_STORE,
  notifyDiaryChanged,
  openDiaryDb,
  tombstoneKey,
} from './diaryDb';

export { BackupError };

export const BACKUP_APP_ID = 'beaware-diary';
export const CURRENT_BACKUP_VERSION = 'v0.2';
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024; // 50 MiB safety cap

function migrateV01ToV02(payload) {
  return {
    ...payload,
    version: 'v0.2',
    stores: {
      ...(payload.stores ?? {}),
      tombstones: Array.isArray(payload.stores?.tombstones) ? payload.stores.tombstones : [],
    },
  };
}

// Ordered version migration registry for schema bumps ('v0.1' -> 'v0.2', etc.).
export const MIGRATIONS = Object.freeze({
  'v0.1': migrateV01ToV02,
});

const VALID_ENTRY_TYPES = new Set(['seizure', 'headache', 'medication', 'sideEffects', 'health']);
const VALID_TOMBSTONE_STORES = new Set(TOMBSTONE_STORES);
const SAFE_PHOTO_PATH_RE = /^photos\/[A-Za-z0-9._-]+$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatBackupFilename(date = new Date(), { encrypted = false } = {}) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return encrypted
    ? `beaware-diary-${y}${m}${d}-${hh}${mm}${ss}.beaware.enc`
    : `beaware-diary-${y}${m}${d}-${hh}${mm}${ss}.zip`;
}

function extensionForMimeType(mimeType) {
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/gif') return 'gif';
  return 'jpg';
}

function sanitizePathSegment(id) {
  return String(id).replace(/[^A-Za-z0-9._-]/g, '_');
}

async function blobToUint8Array(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  if (typeof blob?.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (typeof FileReader !== 'undefined' && blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read binary blob'));
      reader.readAsArrayBuffer(blob);
    });
  }
  throw new BackupError('INVALID_ARCHIVE', 'Unsupported binary input');
}

function isZipBytes(bytes) {
  return bytes.length >= 4
    && bytes[0] === 0x50
    && bytes[1] === 0x4b
    && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
}

function isSafePhotoPath(filePath) {
  return typeof filePath === 'string'
    && SAFE_PHOTO_PATH_RE.test(filePath)
    && !filePath.includes('..');
}

function readAllStores(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [ENTRIES_STORE, MEDICATIONS_STORE, MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE],
      'readonly',
    );
    let entries = [];
    let medications = [];
    let medicationPhotos = [];
    let tombstones = [];

    tx.objectStore(ENTRIES_STORE).getAll().onsuccess = (event) => {
      entries = event.target.result ?? [];
    };
    tx.objectStore(MEDICATIONS_STORE).getAll().onsuccess = (event) => {
      medications = event.target.result ?? [];
    };
    tx.objectStore(MEDICATION_PHOTOS_STORE).getAll().onsuccess = (event) => {
      medicationPhotos = event.target.result ?? [];
    };
    tx.objectStore(TOMBSTONES_STORE).getAll().onsuccess = (event) => {
      tombstones = event.target.result ?? [];
    };

    tx.oncomplete = () => resolve({ entries, medications, medicationPhotos, tombstones });
    tx.onerror = () => reject(tx.error ?? new Error('Failed to read diary database'));
    tx.onabort = () => reject(tx.error ?? new Error('Diary database read aborted'));
  });
}

export async function exportDiaryBackup(
  factory,
  { passphrase, keyHandle, kdfIterations } = {},
) {
  const db = await openDiaryDb(factory);
  const { entries, medications, medicationPhotos, tombstones } = await readAllStores(db);

  const zipFiles = {};
  const photoManifest = [];

  for (const photo of medicationPhotos) {
    if (!photo?.id || !photo.blob) continue;
    const mimeType = photo.mimeType || photo.blob.type || 'image/jpeg';
    const ext = extensionForMimeType(mimeType);
    const filePath = `photos/${sanitizePathSegment(photo.id)}.${ext}`;
    const bytes = await blobToUint8Array(photo.blob);
    // Store images uncompressed (level 0) since WebP/JPEG are already compressed.
    zipFiles[filePath] = [bytes, { level: 0 }];
    photoManifest.push({
      id: photo.id,
      mimeType,
      updatedAt: photo.updatedAt ?? '',
      file: filePath,
    });
  }

  const now = new Date();
  const payload = {
    app: BACKUP_APP_ID,
    version: CURRENT_BACKUP_VERSION,
    exportedAt: now.toISOString(),
    stores: {
      entries,
      medications,
      medicationPhotos: photoManifest,
      tombstones,
    },
  };

  zipFiles['data.json'] = [strToU8(JSON.stringify(payload, null, 2)), { level: 6 }];
  const archiveBytes = zipSync(zipFiles);

  const encrypted = Boolean(keyHandle?.key || (typeof passphrase === 'string' && passphrase.length > 0));
  const outputBytes = encrypted
    ? await encryptBackupBytes(archiveBytes, {
        passphrase,
        keyHandle,
        ...(kdfIterations ? { iterations: kdfIterations } : {}),
      })
    : archiveBytes;
  const blob = new Blob([outputBytes], {
    type: encrypted ? 'application/octet-stream' : 'application/zip',
  });

  return {
    blob,
    bytes: outputBytes,
    filename: formatBackupFilename(now, { encrypted }),
    exportedAt: payload.exportedAt,
    version: CURRENT_BACKUP_VERSION,
    encrypted,
    summary: {
      entries: entries.length,
      medications: medications.length,
      photos: photoManifest.length,
    },
  };
}

function applyMigrations(rawPayload, migrations) {
  let current = rawPayload;
  const visited = new Set();

  while (current.version !== CURRENT_BACKUP_VERSION) {
    if (visited.has(current.version)) {
      throw new BackupError(
        'UNSUPPORTED_VERSION',
        `Migration cycle detected at version "${current.version}"`,
        { version: current.version },
      );
    }
    visited.add(current.version);

    const migrate = migrations?.[current.version];
    if (typeof migrate !== 'function') {
      throw new BackupError(
        'UNSUPPORTED_VERSION',
        `Unsupported backup version "${current.version}"`,
        { version: current.version },
      );
    }

    const next = migrate(current);
    if (!next || typeof next !== 'object' || typeof next.version !== 'string') {
      throw new BackupError('INVALID_FORMAT', 'Migration produced an invalid backup payload');
    }
    current = next;
  }

  return current;
}

function validateAndNormalizePayload(payload, zipEntries) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new BackupError('INVALID_FORMAT', 'Backup data must be a JSON object');
  }
  const stores = payload.stores;
  if (!stores || typeof stores !== 'object' || Array.isArray(stores)) {
    throw new BackupError('INVALID_FORMAT', 'Backup data is missing stores');
  }

  const rawEntries = stores.entries;
  const rawMedications = stores.medications;
  const rawPhotos = stores.medicationPhotos ?? [];
  const rawTombstones = stores.tombstones ?? [];

  if (
    !Array.isArray(rawEntries)
    || !Array.isArray(rawMedications)
    || !Array.isArray(rawPhotos)
    || !Array.isArray(rawTombstones)
  ) {
    throw new BackupError('INVALID_FORMAT', 'Backup stores must be arrays');
  }

  const entries = rawEntries.map((entry) => {
    if (
      !entry
      || typeof entry !== 'object'
      || typeof entry.id !== 'string'
      || !entry.id.trim()
      || typeof entry.type !== 'string'
      || !VALID_ENTRY_TYPES.has(entry.type)
      || typeof entry.time !== 'string'
      || !entry.time.trim()
      || !entry.data
      || typeof entry.data !== 'object'
    ) {
      throw new BackupError('INVALID_FORMAT', 'Backup contains an invalid diary entry record');
    }
    return entry;
  });

  const medications = rawMedications.map((med) => {
    if (
      !med
      || typeof med !== 'object'
      || typeof med.id !== 'string'
      || !med.id.trim()
      || typeof med.name !== 'string'
    ) {
      throw new BackupError('INVALID_FORMAT', 'Backup contains an invalid medication record');
    }
    return med;
  });

  const medicationPhotos = [];
  for (const meta of rawPhotos) {
    if (!meta || typeof meta !== 'object' || typeof meta.id !== 'string' || !meta.id.trim()) {
      continue;
    }
    if (!zipEntries || !isSafePhotoPath(meta.file)) {
      continue;
    }
    const photoBytes = zipEntries[meta.file];
    if (!(photoBytes instanceof Uint8Array)) {
      continue;
    }
    const mimeType = typeof meta.mimeType === 'string' && meta.mimeType ? meta.mimeType : 'image/jpeg';
    medicationPhotos.push({
      id: meta.id,
      blob: new Blob([photoBytes], { type: mimeType }),
      mimeType,
      updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : '',
    });
  }

  const tombstones = [];
  for (const item of rawTombstones) {
    if (
      !item
      || typeof item !== 'object'
      || typeof item.id !== 'string'
      || !item.id.trim()
      || typeof item.store !== 'string'
      || !VALID_TOMBSTONE_STORES.has(item.store)
      || typeof item.deletedAt !== 'string'
      || !item.deletedAt.trim()
    ) {
      throw new BackupError('INVALID_FORMAT', 'Backup contains an invalid tombstone record');
    }
    tombstones.push({
      key: tombstoneKey(item.store, item.id),
      id: item.id,
      store: item.store,
      deletedAt: item.deletedAt,
    });
  }

  return {
    app: BACKUP_APP_ID,
    version: CURRENT_BACKUP_VERSION,
    exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : null,
    stores: {
      entries,
      medications,
      medicationPhotos,
      tombstones,
    },
    summary: {
      entries: entries.length,
      medications: medications.length,
      photos: medicationPhotos.length,
    },
  };
}

export async function parseDiaryBackup(
  input,
  {
    migrations = MIGRATIONS,
    maxBytes = MAX_BACKUP_BYTES,
    maxUncompressedBytes = MAX_BACKUP_BYTES,
    passphrase,
    keyHandle,
  } = {},
) {
  let bytes;
  if (typeof input === 'string') {
    bytes = strToU8(input);
  } else {
    if (typeof input?.size === 'number' && input.size > maxBytes) {
      throw new BackupError('FILE_TOO_LARGE', 'Backup file exceeds the maximum allowed size');
    }
    bytes = await blobToUint8Array(input);
  }

  if (bytes.byteLength > maxBytes) {
    throw new BackupError('FILE_TOO_LARGE', 'Backup file exceeds the maximum allowed size');
  }

  let encrypted = false;
  if (isEncryptedBackupBytes(bytes)) {
    encrypted = true;
    bytes = await decryptBackupBytes(bytes, { passphrase, keyHandle });
    if (bytes.byteLength > maxBytes) {
      throw new BackupError('FILE_TOO_LARGE', 'Decrypted backup exceeds the maximum allowed size');
    }
  }

  let jsonText;
  let zipEntries = null;

  if (isZipBytes(bytes)) {
    let declaredUncompressed = 0;
    let sizeLimitExceeded = false;
    try {
      zipEntries = unzipSync(bytes, {
        filter(file) {
          if (file.name !== 'data.json' && !isSafePhotoPath(file.name)) {
            return false;
          }
          declaredUncompressed += file.originalSize || 0;
          if (declaredUncompressed > maxUncompressedBytes) {
            sizeLimitExceeded = true;
            return false;
          }
          return true;
        },
      });
    } catch {
      throw new BackupError('INVALID_ARCHIVE', 'Backup archive could not be unzipped');
    }

    if (sizeLimitExceeded) {
      throw new BackupError('FILE_TOO_LARGE', 'Uncompressed backup archive exceeds the maximum allowed size');
    }

    let actualUncompressed = 0;
    for (const entryBytes of Object.values(zipEntries)) {
      actualUncompressed += entryBytes.byteLength;
      if (actualUncompressed > maxUncompressedBytes) {
        throw new BackupError('FILE_TOO_LARGE', 'Uncompressed backup archive exceeds the maximum allowed size');
      }
    }

    if (!zipEntries['data.json']) {
      throw new BackupError('INVALID_FORMAT', 'Backup archive is missing data.json');
    }
    jsonText = strFromU8(zipEntries['data.json']);
  } else {
    jsonText = strFromU8(bytes);
  }

  let rawPayload;
  try {
    rawPayload = JSON.parse(jsonText);
  } catch {
    throw new BackupError('INVALID_FORMAT', 'Backup file is not valid JSON');
  }

  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new BackupError('INVALID_FORMAT', 'Backup file is not a valid backup object');
  }
  if (rawPayload.app !== BACKUP_APP_ID) {
    throw new BackupError('INVALID_FORMAT', 'Backup file does not belong to Be Aware Diary');
  }
  if (typeof rawPayload.version !== 'string' || !rawPayload.version.trim()) {
    throw new BackupError('INVALID_FORMAT', 'Backup file is missing version metadata');
  }

  const migrated = applyMigrations(rawPayload, migrations);
  return {
    ...validateAndNormalizePayload(migrated, zipEntries),
    encrypted,
  };
}

function isIncomingNewer(existing, incoming) {
  const existingUpdated = typeof existing?.updatedAt === 'string' ? existing.updatedAt : '';
  const incomingUpdated = typeof incoming?.updatedAt === 'string' ? incoming.updatedAt : '';
  if (!incomingUpdated) return false;
  if (!existingUpdated) return true;
  return incomingUpdated > existingUpdated;
}

function mergeStoreRecords(
  storeName,
  store,
  existingRecords,
  incomingRecords,
  tombstoneStore,
  tombstonesByKey,
) {
  const existingById = new Map(existingRecords.map((item) => [item.id, item]));
  const counts = { added: 0, updated: 0, skipped: 0 };

  for (const incoming of incomingRecords) {
    const tKey = tombstoneKey(storeName, incoming.id);
    const localTombstone = tombstonesByKey.get(tKey);
    const incomingUpdated = typeof incoming?.updatedAt === 'string' ? incoming.updatedAt : '';

    // Do not resurrect a record that was deleted more recently (or at same timestamp) locally.
    if (localTombstone && localTombstone.deletedAt >= incomingUpdated) {
      counts.skipped += 1;
      continue;
    }

    const existing = existingById.get(incoming.id);
    if (!existing) {
      if (localTombstone) {
        tombstoneStore.delete(tKey);
        tombstonesByKey.delete(tKey);
      }
      store.put(incoming);
      existingById.set(incoming.id, incoming);
      counts.added += 1;
    } else if (isIncomingNewer(existing, incoming)) {
      if (localTombstone) {
        tombstoneStore.delete(tKey);
        tombstonesByKey.delete(tKey);
      }
      store.put(incoming);
      existingById.set(incoming.id, incoming);
      counts.updated += 1;
    } else {
      counts.skipped += 1;
    }
  }

  return { counts, recordsById: existingById };
}

function mergeTombstones(tombstoneStore, tombstonesByKey, incomingTombstones, storeHandles, recordsByStore) {
  for (const incoming of incomingTombstones) {
    const tKey = tombstoneKey(incoming.store, incoming.id);
    const recordMap = recordsByStore[incoming.store];
    const storeHandle = storeHandles[incoming.store];
    if (!recordMap || !storeHandle) continue;

    const currentRecord = recordMap.get(incoming.id);
    const currentUpdated = typeof currentRecord?.updatedAt === 'string' ? currentRecord.updatedAt : '';
    if (currentRecord) {
      if (incoming.deletedAt > currentUpdated) {
        storeHandle.delete(incoming.id);
        recordMap.delete(incoming.id);
        const mergedTombstone = {
          key: tKey,
          id: incoming.id,
          store: incoming.store,
          deletedAt: incoming.deletedAt,
        };
        tombstoneStore.put(mergedTombstone);
        tombstonesByKey.set(tKey, mergedTombstone);
      }
      continue;
    }

    const existingTombstone = tombstonesByKey.get(tKey);
    if (!existingTombstone || incoming.deletedAt > existingTombstone.deletedAt) {
      const mergedTombstone = {
        key: tKey,
        id: incoming.id,
        store: incoming.store,
        deletedAt: incoming.deletedAt,
      };
      tombstoneStore.put(mergedTombstone);
      tombstonesByKey.set(tKey, mergedTombstone);
    }
  }
}

export async function mergeDiaryBackup(parsedBackup, factory) {
  if (!parsedBackup?.stores) {
    throw new BackupError('INVALID_FORMAT', 'Parsed backup payload is required for merge');
  }

  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [ENTRIES_STORE, MEDICATIONS_STORE, MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE],
      'readwrite',
    );
    const entriesStore = tx.objectStore(ENTRIES_STORE);
    const medsStore = tx.objectStore(MEDICATIONS_STORE);
    const photosStore = tx.objectStore(MEDICATION_PHOTOS_STORE);
    const tombstonesStore = tx.objectStore(TOMBSTONES_STORE);

    let existingEntries = null;
    let existingMeds = null;
    let existingPhotos = null;
    let existingTombstones = null;
    let result = null;
    let failedError = null;

    function maybeMerge() {
      if (
        existingEntries === null
        || existingMeds === null
        || existingPhotos === null
        || existingTombstones === null
      ) {
        return;
      }
      try {
        const tombstonesByKey = new Map(existingTombstones.map((item) => [item.key, item]));
        const entriesRes = mergeStoreRecords(
          ENTRIES_STORE,
          entriesStore,
          existingEntries,
          parsedBackup.stores.entries ?? [],
          tombstonesStore,
          tombstonesByKey,
        );
        const medsRes = mergeStoreRecords(
          MEDICATIONS_STORE,
          medsStore,
          existingMeds,
          parsedBackup.stores.medications ?? [],
          tombstonesStore,
          tombstonesByKey,
        );
        const photosRes = mergeStoreRecords(
          MEDICATION_PHOTOS_STORE,
          photosStore,
          existingPhotos,
          parsedBackup.stores.medicationPhotos ?? [],
          tombstonesStore,
          tombstonesByKey,
        );

        mergeTombstones(
          tombstonesStore,
          tombstonesByKey,
          parsedBackup.stores.tombstones ?? [],
          {
            [ENTRIES_STORE]: entriesStore,
            [MEDICATIONS_STORE]: medsStore,
            [MEDICATION_PHOTOS_STORE]: photosStore,
          },
          {
            [ENTRIES_STORE]: entriesRes.recordsById,
            [MEDICATIONS_STORE]: medsRes.recordsById,
            [MEDICATION_PHOTOS_STORE]: photosRes.recordsById,
          },
        );

        result = {
          entries: entriesRes.counts,
          medications: medsRes.counts,
          photos: photosRes.counts,
        };
      } catch (err) {
        failedError = err;
        try {
          tx.abort();
        } catch {
          // ignore if transaction already aborting
        }
      }
    }

    entriesStore.getAll().onsuccess = (event) => {
      existingEntries = event.target.result ?? [];
      maybeMerge();
    };
    medsStore.getAll().onsuccess = (event) => {
      existingMeds = event.target.result ?? [];
      maybeMerge();
    };
    photosStore.getAll().onsuccess = (event) => {
      existingPhotos = event.target.result ?? [];
      maybeMerge();
    };
    tombstonesStore.getAll().onsuccess = (event) => {
      existingTombstones = event.target.result ?? [];
      maybeMerge();
    };

    tx.oncomplete = () => {
      notifyDiaryChanged({ store: 'all', action: 'import' });
      resolve(result);
    };
    tx.onerror = () => reject(failedError ?? tx.error ?? new Error('Diary backup merge failed'));
    tx.onabort = () => reject(failedError ?? tx.error ?? new Error('Diary backup merge aborted'));
  });
}
