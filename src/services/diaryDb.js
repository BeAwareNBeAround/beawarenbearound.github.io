// Shared IndexedDB opener for the device-local diary (PLAN12 + PLAN18).
// All diary services open the single `beaware-diary` database through here
// so schema upgrades stay atomic and version numbers never drift.
export const DB_NAME = 'beaware-diary';
export const DB_VERSION = 2;
export const ENTRIES_STORE = 'entries';
export const ENTRIES_BY_TIME_INDEX = 'by_time';
export const ENTRIES_BY_TYPE_TIME_INDEX = 'by_type_time';
export const MEDICATIONS_STORE = 'medications';
export const MEDICATION_PHOTOS_STORE = 'medicationPhotos';

// Memoized per factory so unit tests can inject fresh fake IDBFactory
// instances while the app shares one real indexedDB handle.
const dbCache = new WeakMap();

export function defaultFactory() {
  return typeof indexedDB === 'undefined' ? null : indexedDB;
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
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Diary database open failed'));
      request.onblocked = () => reject(new Error('Diary database open blocked'));
    }));
  }
  return dbCache.get(factory);
}
