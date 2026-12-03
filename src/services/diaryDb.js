// Shared IndexedDB opener for the device-local diary (PLAN12 + PLAN18 + PLAN25).
// All diary services open the single `beaware-diary` database through here
// so schema upgrades stay atomic and version numbers never drift.
export const DB_NAME = 'beaware-diary';
export const DB_VERSION = 3;
export const ENTRIES_STORE = 'entries';
export const ENTRIES_BY_TIME_INDEX = 'by_time';
export const ENTRIES_BY_TYPE_TIME_INDEX = 'by_type_time';
export const MEDICATIONS_STORE = 'medications';
export const MEDICATION_PHOTOS_STORE = 'medicationPhotos';
export const TOMBSTONES_STORE = 'tombstones';
export const SYNC_META_STORE = 'syncMeta';

export const TOMBSTONE_STORES = Object.freeze([
  ENTRIES_STORE,
  MEDICATIONS_STORE,
  MEDICATION_PHOTOS_STORE,
]);

// Memoized per factory so unit tests can inject fresh fake IDBFactory
// instances while the app shares one real indexedDB handle.
const dbCache = new WeakMap();
const changeListeners = new Set();

export function defaultFactory() {
  return typeof indexedDB === 'undefined' ? null : indexedDB;
}

export function tombstoneKey(store, id) {
  return `${store}:${id}`;
}

export function subscribeDiaryChanges(listener) {
  if (typeof listener !== 'function') return () => {};
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function notifyDiaryChanged(detail = {}) {
  for (const listener of [...changeListeners]) {
    try {
      listener(detail);
    } catch {
      // Isolate subscriber errors so storage commits never fail.
    }
  }
}

export function openDiaryDb(factory = defaultFactory()) {
  if (!factory) {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment'));
  }
  if (!dbCache.has(factory)) {
    dbCache.set(factory, new Promise((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        let entriesStore;
        if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
          entriesStore = db.createObjectStore(ENTRIES_STORE, { keyPath: 'id' });
        } else {
          entriesStore = request.transaction.objectStore(ENTRIES_STORE);
        }
        if (!entriesStore.indexNames.contains(ENTRIES_BY_TIME_INDEX)) {
          entriesStore.createIndex(ENTRIES_BY_TIME_INDEX, ['time', 'id']);
        }
        if (!entriesStore.indexNames.contains(ENTRIES_BY_TYPE_TIME_INDEX)) {
          entriesStore.createIndex(ENTRIES_BY_TYPE_TIME_INDEX, ['type', 'time', 'id']);
        }
        if (!db.objectStoreNames.contains(MEDICATIONS_STORE)) {
          db.createObjectStore(MEDICATIONS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(MEDICATION_PHOTOS_STORE)) {
          db.createObjectStore(MEDICATION_PHOTOS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(TOMBSTONES_STORE)) {
          db.createObjectStore(TOMBSTONES_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(SYNC_META_STORE)) {
          db.createObjectStore(SYNC_META_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Diary database open failed'));
      request.onblocked = () => reject(new Error('Diary database open blocked'));
    }));
  }
  return dbCache.get(factory);
}

export async function listTombstones(factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const req = db.transaction(TOMBSTONES_STORE, 'readonly').objectStore(TOMBSTONES_STORE).getAll();
    req.onsuccess = () => resolve(req.result ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function pruneOldTombstones(maxAgeDays = 90, factory, now = new Date()) {
  const cutoffIso = new Date(now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000).toISOString();
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TOMBSTONES_STORE, 'readwrite');
    const store = tx.objectStore(TOMBSTONES_STORE);
    let pruned = 0;
    const req = store.getAll();
    req.onsuccess = () => {
      for (const item of req.result ?? []) {
        if (typeof item?.deletedAt === 'string' && item.deletedAt < cutoffIso) {
          store.delete(item.key);
          pruned += 1;
        }
      }
    };
    tx.oncomplete = () => resolve(pruned);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getSyncMeta(key, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const req = db.transaction(SYNC_META_STORE, 'readonly').objectStore(SYNC_META_STORE).get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function setSyncMeta(key, value, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SYNC_META_STORE, 'readwrite');
    tx.objectStore(SYNC_META_STORE).put({ key, value });
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function deleteSyncMeta(key, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SYNC_META_STORE, 'readwrite');
    tx.objectStore(SYNC_META_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
