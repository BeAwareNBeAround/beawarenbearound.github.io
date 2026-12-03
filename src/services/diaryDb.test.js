import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DB_NAME,
  DB_VERSION,
  ENTRIES_STORE,
  MEDICATION_PHOTOS_STORE,
  MEDICATIONS_STORE,
  SYNC_META_STORE,
  TOMBSTONES_STORE,
  deleteSyncMeta,
  getSyncMeta,
  listTombstones,
  notifyDiaryChanged,
  openDiaryDb,
  pruneOldTombstones,
  setSyncMeta,
  subscribeDiaryChanges,
  tombstoneKey,
} from './diaryDb';

describe('diaryDb v3 (PLAN25 M32-002)', () => {
  let factory;

  beforeEach(() => {
    factory = new IDBFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('upgrades an existing v2 database to v3 without losing data and adds tombstones + syncMeta stores', async () => {
    // Seed a v2 database directly
    await new Promise((resolve, reject) => {
      const req = factory.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        const entries = db.createObjectStore(ENTRIES_STORE, { keyPath: 'id' });
        entries.createIndex('by_time', ['time', 'id']);
        entries.createIndex('by_type_time', ['type', 'time', 'id']);
        db.createObjectStore(MEDICATIONS_STORE, { keyPath: 'id' });
        db.createObjectStore(MEDICATION_PHOTOS_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction([ENTRIES_STORE, MEDICATIONS_STORE], 'readwrite');
        tx.objectStore(ENTRIES_STORE).put({
          id: 'v2-entry',
          type: 'seizure',
          time: '2026-11-01T10:00',
          createdAt: '2026-11-01T10:00:00.000Z',
          updatedAt: '2026-11-01T10:00:00.000Z',
          data: { notes: 'preserved' },
        });
        tx.objectStore(MEDICATIONS_STORE).put({
          id: 'v2-med',
          name: 'Keppra',
          status: 'active',
          updatedAt: '2026-11-01T10:00:00.000Z',
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    expect(DB_VERSION).toBe(3);
    const db = await openDiaryDb(factory);
    expect(db.version).toBe(3);
    expect(db.objectStoreNames.contains(ENTRIES_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(MEDICATIONS_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(MEDICATION_PHOTOS_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(TOMBSTONES_STORE)).toBe(true);
    expect(db.objectStoreNames.contains(SYNC_META_STORE)).toBe(true);

    // Verify v2 data survived upgrade intact
    const entry = await new Promise((resolve, reject) => {
      const req = db.transaction(ENTRIES_STORE, 'readonly').objectStore(ENTRIES_STORE).get('v2-entry');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    expect(entry.data.notes).toBe('preserved');
  });

  it('round-trips syncMeta values and supports deletion', async () => {
    expect(await getSyncMeta('syncState', factory)).toBeUndefined();
    await setSyncMeta('syncState', { connected: true, lastSyncedHeadId: 'file_1' }, factory);
    expect(await getSyncMeta('syncState', factory)).toEqual({
      connected: true,
      lastSyncedHeadId: 'file_1',
    });
    await deleteSyncMeta('syncState', factory);
    expect(await getSyncMeta('syncState', factory)).toBeUndefined();
  });

  it('prunes tombstones older than maxAgeDays while keeping recent ones', async () => {
    const db = await openDiaryDb(factory);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(TOMBSTONES_STORE, 'readwrite');
      const store = tx.objectStore(TOMBSTONES_STORE);
      store.put({
        key: tombstoneKey(ENTRIES_STORE, 'old-entry'),
        id: 'old-entry',
        store: ENTRIES_STORE,
        deletedAt: '2026-01-01T00:00:00.000Z',
      });
      store.put({
        key: tombstoneKey(ENTRIES_STORE, 'recent-entry'),
        id: 'recent-entry',
        store: ENTRIES_STORE,
        deletedAt: '2026-11-20T00:00:00.000Z',
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const prunedCount = await pruneOldTombstones(90, factory, new Date('2026-12-03T00:00:00.000Z'));
    expect(prunedCount).toBe(1);

    const remaining = await listTombstones(factory);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('recent-entry');
  });

  it('notifies and unsubscribes diary change listeners safely', () => {
    const seen = [];
    const unsubscribe = subscribeDiaryChanges((detail) => seen.push(detail));

    notifyDiaryChanged({ store: ENTRIES_STORE, action: 'add', id: 'e1' });
    unsubscribe();
    notifyDiaryChanged({ store: ENTRIES_STORE, action: 'delete', id: 'e1' });

    expect(seen).toEqual([{ store: ENTRIES_STORE, action: 'add', id: 'e1' }]);
  });
});
