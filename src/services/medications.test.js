import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMedication,
  adjustMedicationDose,
  deleteMedication,
  getMedication,
  listMedications,
  stopMedication,
  updateMedication,
} from './medications';
import { MEDICATIONS_STORE, listTombstones, subscribeDiaryChanges, tombstoneKey } from './diaryDb';

function sampleMed(overrides = {}) {
  return {
    drugId: 'levetiracetam',
    name: 'Levetiracetam (Keppra)',
    photoId: null,
    unit: 'mg',
    scheduleType: 'scheduled',
    frequency: 'BID',
    slots: [
      { slot: 'morning', dose: '500', time: '08:00' },
      { slot: 'evening', dose: '500', time: '20:00' },
    ],
    prnDose: '',
    startDate: '2026-06-01',
    changeType: 'initial',
    changeReason: '',
    outcomeNotes: '',
    ...overrides,
  };
}

describe('medications service', () => {
  let factory;

  beforeEach(() => {
    factory = new IDBFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds, gets, and lists active medications', async () => {
    const created = await addMedication(sampleMed(), factory);
    expect(created.id).toBeTruthy();
    expect(created.status).toBe('active');
    expect(created.endDate).toBeNull();
    expect(created.previousId).toBeNull();
    expect(created.icon).toBe('capsule');
    expect(created.iconColor).toBe('blue');
    expect(created.defaultDose).toBe('');

    const fetched = await getMedication(created.id, factory);
    expect(fetched).toEqual(created);

    const all = await listMedications(factory);
    expect(all).toEqual([created]);
  });

  it('persists custom icon, iconColor, and defaultDose', async () => {
    const created = await addMedication(
      sampleMed({ icon: 'oval-pill', iconColor: 'yellow', defaultDose: '1', unit: 'tablet' }),
      factory,
    );
    expect(created.icon).toBe('oval-pill');
    expect(created.iconColor).toBe('yellow');
    expect(created.defaultDose).toBe('1');
    expect(created.unit).toBe('tablet');
  });

  it('updates details in place while preserving id and createdAt', async () => {
    const created = await addMedication(sampleMed(), factory);
    await new Promise((r) => setTimeout(r, 5));

    const updated = await updateMedication(created.id, { name: 'Keppra 500', photoId: 'photo-1' }, factory);
    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.updatedAt).not.toBe(created.updatedAt);
    expect(updated.name).toBe('Keppra 500');
    expect(updated.photoId).toBe('photo-1');
  });

  it('adjustMedicationDose closes the previous record and links a new active record', async () => {
    const original = await addMedication(sampleMed({ startDate: '2026-05-01' }), factory);

    const next = await adjustMedicationDose(
      original.id,
      {
        slots: [
          { slot: 'morning', dose: '500', time: '08:00' },
          { slot: 'evening', dose: '1000', time: '20:00' },
        ],
        startDate: '2026-06-01',
        changeType: 'increased',
        changeReason: 'Suboptimal control',
      },
      factory,
    );

    expect(next.id).not.toBe(original.id);
    expect(next.status).toBe('active');
    expect(next.previousId).toBe(original.id);
    expect(next.changeType).toBe('increased');
    expect(next.slots[1].dose).toBe('1000');

    const oldStored = await getMedication(original.id, factory);
    expect(oldStored.status).toBe('discontinued');
    expect(oldStored.endDate).toBe('2026-05-31');
  });

  it('stopMedication marks a medication discontinued with endDate and reason', async () => {
    const original = await addMedication(sampleMed(), factory);
    const stopped = await stopMedication(
      original.id,
      { endDate: '2026-09-10', changeReason: 'Side effects', outcomeNotes: 'Tremor improved' },
      factory,
    );

    expect(stopped.status).toBe('discontinued');
    expect(stopped.endDate).toBe('2026-09-10');
    expect(stopped.changeType).toBe('stopped');
    expect(stopped.changeReason).toBe('Side effects');
    expect(stopped.outcomeNotes).toBe('Tremor improved');
  });

  it('deleteMedication removes the record, records a tombstone, and notifies change subscribers', async () => {
    const events = [];
    const unsubscribe = subscribeDiaryChanges((ev) => events.push(ev));
    try {
      const created = await addMedication(sampleMed(), factory);
      await deleteMedication(created.id, factory);
      await expect(getMedication(created.id, factory)).resolves.toBeUndefined();

      const tombstones = await listTombstones(factory);
      expect(tombstones).toHaveLength(1);
      expect(tombstones[0]).toMatchObject({
        key: tombstoneKey(MEDICATIONS_STORE, created.id),
        id: created.id,
        store: MEDICATIONS_STORE,
      });
      expect(events.map((e) => e.action)).toEqual(['add', 'delete']);
    } finally {
      unsubscribe();
    }
  });

  it('rejects when database cannot open', async () => {
    const failingFactory = {
      open() {
        const request = { onerror: null };
        setTimeout(() => request.onerror?.({ target: { error: new Error('blocked') } }), 0);
        return request;
      },
    };
    await expect(listMedications(failingFactory)).rejects.toThrow();
  });
});
