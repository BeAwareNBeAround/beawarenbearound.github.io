// Device-local diary entry store (PLAN12 + PLAN18). All diary data stays on
// the device (D14 privacy note): the UI reads/writes entries only through
// these functions. Every operation rejects on storage failure so views can
// show "records unavailable" instead of the empty state.
import {
  ENTRIES_BY_TIME_INDEX,
  ENTRIES_BY_TYPE_TIME_INDEX,
  ENTRIES_STORE,
  TOMBSTONES_STORE,
  notifyDiaryChanged,
  openDiaryDb,
  tombstoneKey,
} from './diaryDb';
import { addDays, effectiveEntryDate } from '../utils/diaryCalendar';

export async function addEntry({ type, time, data }, factory) {
  const now = new Date().toISOString();
  const entry = { id: crypto.randomUUID(), type, time, createdAt: now, updatedAt: now, data };
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([ENTRIES_STORE, TOMBSTONES_STORE], 'readwrite');
    transaction.objectStore(ENTRIES_STORE).put(entry);
    transaction.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(ENTRIES_STORE, entry.id));
    transaction.oncomplete = () => {
      notifyDiaryChanged({ store: ENTRIES_STORE, action: 'add', id: entry.id });
      resolve(entry);
    };
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function getEntry(id, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const request = db.transaction(ENTRIES_STORE, 'readonly').objectStore(ENTRIES_STORE).get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function updateEntry(id, { time, data }, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([ENTRIES_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = transaction.objectStore(ENTRIES_STORE);
    // Read-modify-write in one transaction: id, type and createdAt can never
    // be overwritten by callers.
    let updated;
    const request = store.get(id);
    request.onsuccess = () => {
      const existing = request.result;
      if (!existing) return;
      updated = {
        ...existing,
        time: time ?? existing.time,
        data: data ?? existing.data,
        updatedAt: new Date().toISOString(),
      };
      store.put(updated);
      transaction.objectStore(TOMBSTONES_STORE).delete(tombstoneKey(ENTRIES_STORE, id));
    };
    transaction.oncomplete = () => {
      if (updated) {
        notifyDiaryChanged({ store: ENTRIES_STORE, action: 'update', id });
      }
      resolve(updated);
    };
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function deleteEntry(id, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([ENTRIES_STORE, TOMBSTONES_STORE], 'readwrite');
    const store = transaction.objectStore(ENTRIES_STORE);
    let existed = false;
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) return;
      existed = true;
      store.delete(id);
      transaction.objectStore(TOMBSTONES_STORE).put({
        key: tombstoneKey(ENTRIES_STORE, id),
        id,
        store: ENTRIES_STORE,
        deletedAt: new Date().toISOString(),
      });
    };
    transaction.oncomplete = () => {
      if (existed) {
        notifyDiaryChanged({ store: ENTRIES_STORE, action: 'delete', id });
      }
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function listEntries({ limit = 25, before, type, date } = {}, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(ENTRIES_STORE, 'readonly');
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
    const store = transaction.objectStore(ENTRIES_STORE);
    const filtered = Boolean(type && type !== 'all');
    const index = store.index(filtered ? ENTRIES_BY_TYPE_TIME_INDEX : ENTRIES_BY_TIME_INDEX);

    // When filtering by calendar date, pad the upper bound by +1 day so
    // after-midnight medication logs (time on next day, data.date on `date`)
    // are still visited by the cursor and matched via effectiveEntryDate.
    const lowerTime = date ? `${date}T00:00` : '';
    const maxTime = date ? `${addDays(date, 1)}T23:59` : '\uffff';

    let range;
    if (filtered) {
      const upper = before ? [type, before[0], before[1]] : [type, maxTime, '\uffff'];
      range = IDBKeyRange.bound([type, lowerTime, ''], upper, false, Boolean(before));
    } else if (date) {
      const upper = before ? [before[0], before[1]] : [maxTime, '\uffff'];
      range = IDBKeyRange.bound([lowerTime, ''], upper, false, Boolean(before));
    } else if (before) {
      range = IDBKeyRange.upperBound(before, true);
    }

    const entries = [];
    const cursor = index.openCursor(range, 'prev');
    cursor.onsuccess = () => {
      const found = cursor.result;
      if (!found || entries.length >= limit) return resolve(entries);
      const value = found.value;
      if (!date || effectiveEntryDate(value) === date) {
        entries.push(value);
      }
      found.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

export async function listEntriesByDateRange(startDate, endDate, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(ENTRIES_STORE, 'readonly');
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
    const index = transaction.objectStore(ENTRIES_STORE).index(ENTRIES_BY_TIME_INDEX);
    // Pad upper bound by +1 day for after-midnight medication logs.
    const range = IDBKeyRange.bound(
      [`${startDate}T00:00`, ''],
      [`${addDays(endDate, 1)}T23:59`, '\uffff'],
    );
    const entries = [];
    const cursor = index.openCursor(range, 'prev');
    cursor.onsuccess = () => {
      const found = cursor.result;
      if (!found) return resolve(entries);
      const value = found.value;
      const day = effectiveEntryDate(value);
      if (day >= startDate && day <= endDate) {
        entries.push(value);
      }
      found.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

export function listRecent(limit, factory) {
  return listEntries({ limit }, factory);
}

// Returns true if any stored medication diary entry references `medicationId`.
// Scoped to type === 'medication' via the by_type_time compound index.
export async function hasMedicationEntries(medicationId, factory) {
  if (!medicationId) return false;
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(ENTRIES_STORE, 'readonly');
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
    const index = transaction.objectStore(ENTRIES_STORE).index(ENTRIES_BY_TYPE_TIME_INDEX);
    const range = IDBKeyRange.bound(['medication', '', ''], ['medication', '\uffff', '\uffff']);
    const cursor = index.openCursor(range, 'prev');
    cursor.onsuccess = () => {
      const found = cursor.result;
      if (!found) return resolve(false);
      const items = found.value?.data?.items;
      if (Array.isArray(items) && items.some((item) => item.medicationId === medicationId)) {
        return resolve(true);
      }
      found.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}
