import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addEntry,
  deleteEntry,
  getEntry,
  listEntries,
  listEntriesByDateRange,
  listRecent,
  updateEntry,
} from './diaryEntries';
import { ENTRIES_STORE, listTombstones, subscribeDiaryChanges, tombstoneKey } from './diaryDb';

// Each test gets a fresh fake IndexedDB factory; the service is called with
// it explicitly. listEntries builds IDBKeyRange bounds, so the fake Range
// class must back the global the service reads.
function freshFactory() {
  return new IDBFactory();
}

function entry(overrides) {
  return { type: 'seizure', time: '2026-09-14T10:00', data: { notes: '' }, ...overrides };
}

describe('diaryEntries', () => {
  let factory;

  beforeEach(() => {
    factory = freshFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('addEntry / getEntry', () => {
    it('round-trips every field and stamps identical creation timestamps', async () => {
      const data = { severity: 'major', pattern: 'cluster', clusterCount: 3, auras: ['visual'], triggers: ['stress'], notes: 'in the morning' };
      const created = await addEntry(entry({ time: '2026-09-14T10:00', data }), factory);

      expect(created.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(created.type).toBe('seizure');
      expect(created.time).toBe('2026-09-14T10:00');
      expect(created.createdAt).toBe(created.updatedAt);

      const stored = await getEntry(created.id, factory);
      expect(stored).toEqual(created);
      expect(stored.data).toEqual(data);
    });

    it('resolves undefined for a missing id', async () => {
      await expect(getEntry('does-not-exist', factory)).resolves.toBeUndefined();
    });
  });

  describe('updateEntry', () => {
    it('replaces time and data but preserves id, type and createdAt', async () => {
      const created = await addEntry(entry({ data: { notes: 'first' } }), factory);
      await new Promise((resolve) => setTimeout(resolve, 5));

      const updated = await updateEntry(created.id, { time: '2026-09-15T08:30', data: { notes: 'edited' } }, factory);

      expect(updated.id).toBe(created.id);
      expect(updated.type).toBe(created.type);
      expect(updated.createdAt).toBe(created.createdAt);
      expect(updated.updatedAt).not.toBe(created.updatedAt);
      expect(updated.time).toBe('2026-09-15T08:30');
      await expect(getEntry(created.id, factory)).resolves.toMatchObject({
        createdAt: created.createdAt,
        time: '2026-09-15T08:30',
        data: { notes: 'edited' },
      });
    });

    it('resolves undefined for a missing id without creating a record', async () => {
      await expect(updateEntry('does-not-exist', { time: '2026-09-15T08:30', data: {} }, factory)).resolves.toBeUndefined();
    });
  });

  describe('deleteEntry', () => {
    it('removes the record, writes a tombstone atomically, and notifies change subscribers', async () => {
      const events = [];
      const unsubscribe = subscribeDiaryChanges((ev) => events.push(ev));
      try {
        const created = await addEntry(entry(), factory);
        await deleteEntry(created.id, factory);
        await expect(getEntry(created.id, factory)).resolves.toBeUndefined();

        const tombstones = await listTombstones(factory);
        expect(tombstones).toHaveLength(1);
        expect(tombstones[0]).toMatchObject({
          key: tombstoneKey(ENTRIES_STORE, created.id),
          id: created.id,
          store: ENTRIES_STORE,
        });
        expect(typeof tombstones[0].deletedAt).toBe('string');
        expect(events.map((e) => e.action)).toEqual(['add', 'delete']);
      } finally {
        unsubscribe();
      }
    });

    it('is a no-op for a missing id and does not write a tombstone', async () => {
      await expect(deleteEntry('does-not-exist', factory)).resolves.not.toThrow();
      expect(await listTombstones(factory)).toEqual([]);
    });
  });

  describe('listEntries', () => {
    it('returns an empty array for an empty store', async () => {
      await expect(listEntries({ limit: 25 }, factory)).resolves.toEqual([]);
    });

    it('returns the newest entries first', async () => {
      await addEntry(entry({ time: '2026-09-12T10:00', data: { tag: 'old' } }), factory);
      await addEntry(entry({ time: '2026-09-15T10:00', data: { tag: 'new' } }), factory);
      await addEntry(entry({ time: '2026-09-13T10:00', data: { tag: 'middle' } }), factory);

      const entries = await listEntries({ limit: 25 }, factory);
      expect(entries.map((e) => e.data.tag)).toEqual(['new', 'middle', 'old']);
    });

    it('returns everything when the limit exceeds the store', async () => {
      await addEntry(entry({ time: '2026-09-12T10:00' }), factory);
      await addEntry(entry({ time: '2026-09-13T10:00' }), factory);
      await expect(listEntries({ limit: 25 }, factory)).resolves.toHaveLength(2);
    });

    it('pages with a [time, id] cursor without overlap or gaps, including identical timestamps', async () => {
      const times = ['2026-09-10T10:00', '2026-09-10T10:00', '2026-09-10T10:00', '2026-09-11T10:00', '2026-09-12T10:00'];
      const created = [];
      for (const time of times) created.push(await addEntry(entry({ time }), factory));

      // Index order is (time DESC, id DESC): ties sort by id descending.
      const ordered = [...created].sort((a, b) =>
        b.time.localeCompare(a.time) || b.id.localeCompare(a.id),
      );

      const firstPage = await listEntries({ limit: 2 }, factory);
      expect(firstPage.map((e) => e.id)).toEqual(ordered.slice(0, 2).map((e) => e.id));

      const last = firstPage.at(-1);
      const secondPage = await listEntries({ limit: 2, before: [last.time, last.id] }, factory);
      expect(secondPage.map((e) => e.id)).toEqual(ordered.slice(2, 4).map((e) => e.id));

      const thirdPage = await listEntries({ limit: 2, before: [secondPage.at(-1).time, secondPage.at(-1).id] }, factory);
      expect(thirdPage.map((e) => e.id)).toEqual(ordered.slice(4).map((e) => e.id));

      const paged = [...firstPage, ...secondPage, ...thirdPage];
      expect(paged.map((e) => e.id)).toEqual(ordered.map((e) => e.id));
    });

    it('filters by type using by_type_time with stable newest-first pagination', async () => {
      await addEntry(entry({ type: 'seizure', time: '2026-09-10T10:00', data: { tag: 's1' } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-11T08:00', data: { tag: 'm1' } }), factory);
      await addEntry(entry({ type: 'seizure', time: '2026-09-12T10:00', data: { tag: 's2' } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-12T20:00', data: { tag: 'm2' } }), factory);
      await addEntry(entry({ type: 'headache', time: '2026-09-13T09:00', data: { tag: 'h1' } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-14T08:00', data: { tag: 'm3' } }), factory);

      const page1 = await listEntries({ limit: 2, type: 'medication' }, factory);
      expect(page1.map((e) => e.data.tag)).toEqual(['m3', 'm2']);

      const last = page1.at(-1);
      const page2 = await listEntries({ limit: 2, before: [last.time, last.id], type: 'medication' }, factory);
      expect(page2.map((e) => e.data.tag)).toEqual(['m1']);

      const seizures = await listEntries({ limit: 10, type: 'seizure' }, factory);
      expect(seizures.map((e) => e.data.tag)).toEqual(['s2', 's1']);

      const all = await listEntries({ limit: 10, type: 'all' }, factory);
      expect(all).toHaveLength(6);
    });

    it('upgrades an existing v1 database cleanly and preserves entries', async () => {
      // Seed a v1 database directly before calling diaryEntries.
      await new Promise((resolve, reject) => {
        const req = factory.open('beaware-diary', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('entries', { keyPath: 'id' }).createIndex('by_time', ['time', 'id']);
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('entries', 'readwrite');
          tx.objectStore('entries').put({
            id: 'legacy-1',
            type: 'seizure',
            time: '2026-09-01T09:00',
            createdAt: '2026-09-01T09:00:00.000Z',
            updatedAt: '2026-09-01T09:00:00.000Z',
            data: { notes: 'from v1' },
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });

      const found = await listEntries({ limit: 10, type: 'seizure' }, factory);
      expect(found).toHaveLength(1);
      expect(found[0].id).toBe('legacy-1');
    });

    it('filters by date and combines date with type, including after-midnight medication logs', async () => {
      await addEntry(entry({ type: 'seizure', time: '2026-09-13T23:00', data: { tag: 'prev-day' } }), factory);
      await addEntry(entry({ type: 'seizure', time: '2026-09-14T10:00', data: { tag: 's-day' } }), factory);
      await addEntry(entry({ type: 'headache', time: '2026-09-14T15:00', data: { tag: 'h-day' } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-15T00:15', data: { tag: 'med-midnight', mode: 'scheduled', date: '2026-09-14', slot: 'bedtime', status: 'late', items: [] } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-15T08:00', data: { tag: 'med-next', mode: 'scheduled', date: '2026-09-15', slot: 'morning', status: 'taken', items: [] } }), factory);

      const allOnDay = await listEntries({ limit: 10, date: '2026-09-14' }, factory);
      expect(allOnDay.map((e) => e.data.tag)).toEqual(['med-midnight', 'h-day', 's-day']);

      const onlySeizuresOnDay = await listEntries({ limit: 10, date: '2026-09-14', type: 'seizure' }, factory);
      expect(onlySeizuresOnDay.map((e) => e.data.tag)).toEqual(['s-day']);

      const onlyMedsOnDay = await listEntries({ limit: 10, date: '2026-09-14', type: 'medication' }, factory);
      expect(onlyMedsOnDay.map((e) => e.data.tag)).toEqual(['med-midnight']);

      // Pagination within a single day still works cleanly.
      const page1 = await listEntries({ limit: 2, date: '2026-09-14' }, factory);
      expect(page1.map((e) => e.data.tag)).toEqual(['med-midnight', 'h-day']);
      const last = page1.at(-1);
      const page2 = await listEntries({ limit: 2, before: [last.time, last.id], date: '2026-09-14' }, factory);
      expect(page2.map((e) => e.data.tag)).toEqual(['s-day']);
    });
  });

  describe('listEntriesByDateRange', () => {
    it('returns entries whose effective calendar date falls within [startDate, endDate]', async () => {
      await addEntry(entry({ type: 'seizure', time: '2026-09-07T23:59', data: { tag: 'before' } }), factory);
      await addEntry(entry({ type: 'seizure', time: '2026-09-08T00:00', data: { tag: 'start' } }), factory);
      await addEntry(entry({ type: 'health', time: '2026-09-12T12:00', data: { tag: 'mid' } }), factory);
      await addEntry(entry({ type: 'medication', time: '2026-09-15T00:20', data: { tag: 'after-midnight-for-14', mode: 'scheduled', date: '2026-09-14', slot: 'bedtime', status: 'late', items: [] } }), factory);
      await addEntry(entry({ type: 'seizure', time: '2026-09-15T08:00', data: { tag: 'after' } }), factory);

      const range = await listEntriesByDateRange('2026-09-08', '2026-09-14', factory);
      expect(range.map((e) => e.data.tag)).toEqual(['after-midnight-for-14', 'mid', 'start']);
    });

    it('rejects when storage is unavailable', async () => {
      const failingFactory = {
        open() {
          const request = { onerror: null };
          setTimeout(() => request.onerror?.({ target: { error: new Error('blocked') } }), 0);
          return request;
        },
      };
      await expect(listEntriesByDateRange('2026-09-08', '2026-09-14', failingFactory)).rejects.toThrow();
    });
  });

  describe('listRecent', () => {
    it('returns at most five newest entries when more exist', async () => {
      for (let day = 10; day <= 19; day += 1) {
        await addEntry(entry({ time: `2026-09-${day}T10:00`, data: { day } }), factory);
      }
      const recent = await listRecent(5, factory);
      expect(recent).toHaveLength(5);
      expect(recent.map((e) => e.data.day)).toEqual([19, 18, 17, 16, 15]);
    });
  });

  describe('hasMedicationEntries', () => {
    it('returns true only when at least one medication entry references the medicationId', async () => {
      const { hasMedicationEntries } = await import('./diaryEntries');
      await addEntry(entry({ type: 'seizure', time: '2026-09-10T10:00', data: { items: [{ medicationId: 'med-1' }] } }), factory);
      await addEntry(
        entry({
          type: 'medication',
          time: '2026-09-11T08:00',
          data: {
            mode: 'scheduled',
            date: '2026-09-11',
            slot: 'morning',
            status: 'taken',
            items: [{ medicationId: 'med-2', name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
          },
        }),
        factory,
      );

      expect(await hasMedicationEntries('med-1', factory)).toBe(false);
      expect(await hasMedicationEntries('med-2', factory)).toBe(true);
      expect(await hasMedicationEntries('med-missing', factory)).toBe(false);
      expect(await hasMedicationEntries(null, factory)).toBe(false);
    });
  });

  describe('failed open', () => {
    it('rejects every operation when the database cannot be opened', async () => {
      const failingFactory = {
        open() {
          const request = { onerror: null };
          setTimeout(() => request.onerror?.({ target: { error: new Error('blocked') } }), 0);
          return request;
        },
      };
      await expect(addEntry(entry(), failingFactory)).rejects.toThrow();
      await expect(getEntry('any', failingFactory)).rejects.toThrow();
      await expect(updateEntry('any', { time: '2026-09-15T08:30', data: {} }, failingFactory)).rejects.toThrow();
      await expect(deleteEntry('any', failingFactory)).rejects.toThrow();
      await expect(listEntries({ limit: 25 }, failingFactory)).rejects.toThrow();
    });
  });
});
