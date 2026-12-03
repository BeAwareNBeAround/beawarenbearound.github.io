import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteMedicationPhoto,
  deletePhotoIfUnused,
  getMedicationPhoto,
  saveMedicationPhoto,
} from './medicationPhotos';
import { addMedication } from './medications';
import { addEntry } from './diaryEntries';
import { MEDICATION_PHOTOS_STORE, listTombstones, tombstoneKey } from './diaryDb';

describe('medicationPhotos service', () => {
  let factory;

  beforeEach(() => {
    factory = new IDBFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips a photo blob and deletes it', async () => {
    const blob = new Blob(['fake-image-bytes'], { type: 'image/webp' });
    const saved = await saveMedicationPhoto(blob, factory);

    expect(saved.id).toBeTruthy();
    expect(saved.mimeType).toBe('image/webp');

    const loaded = await getMedicationPhoto(saved.id, factory);
    expect(loaded.id).toBe(saved.id);
    expect(loaded.mimeType).toBe('image/webp');

    await deleteMedicationPhoto(saved.id, factory);
    await expect(getMedicationPhoto(saved.id, factory)).resolves.toBeUndefined();
    const tombstones = await listTombstones(factory);
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]).toMatchObject({
      key: tombstoneKey(MEDICATION_PHOTOS_STORE, saved.id),
      id: saved.id,
      store: MEDICATION_PHOTOS_STORE,
    });
  });

  it('deletePhotoIfUnused keeps the photo while referenced by a medication or entry, and deletes once unreferenced', async () => {
    const blob = new Blob(['pill'], { type: 'image/jpeg' });
    const saved = await saveMedicationPhoto(blob, factory);

    await addMedication({
      drugId: 'levetiracetam',
      name: 'Keppra',
      photoId: saved.id,
      unit: 'mg',
      scheduleType: 'scheduled',
      frequency: 'QD',
      slots: [{ slot: 'morning', dose: '500', time: '08:00' }],
      startDate: '2026-06-01',
    }, factory);

    const deletedWhileReferenced = await deletePhotoIfUnused(saved.id, factory);
    expect(deletedWhileReferenced).toBe(false);
    await expect(getMedicationPhoto(saved.id, factory)).resolves.toBeDefined();

    // Unreferenced photo is deleted cleanly.
    const orphan = await saveMedicationPhoto(new Blob(['orphan'], { type: 'image/jpeg' }), factory);
    const deletedOrphan = await deletePhotoIfUnused(orphan.id, factory);
    expect(deletedOrphan).toBe(true);
    await expect(getMedicationPhoto(orphan.id, factory)).resolves.toBeUndefined();

    // Photo referenced only by a diary entry is also kept.
    const entryOnly = await saveMedicationPhoto(new Blob(['hist'], { type: 'image/jpeg' }), factory);
    await addEntry({
      type: 'medication',
      time: '2026-09-14T08:00',
      data: {
        mode: 'scheduled',
        date: '2026-09-14',
        slot: 'morning',
        status: 'taken',
        items: [{ medicationId: null, photoId: entryOnly.id, name: 'Old Drug', dose: '100', unit: 'mg', status: 'taken' }],
        notes: '',
      },
    }, factory);
    expect(await deletePhotoIfUnused(entryOnly.id, factory)).toBe(false);
  });
});
