import { Blob as NodeBlob } from 'node:buffer';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_APP_ID,
  BackupError,
  CURRENT_BACKUP_VERSION,
  exportDiaryBackup,
  mergeDiaryBackup,
  parseDiaryBackup,
} from './diaryBackup';
import { ENTRIES_STORE, listTombstones, openDiaryDb, setSyncMeta, tombstoneKey } from './diaryDb';
import { addEntry, deleteEntry, listEntries } from './diaryEntries';
import { addMedication, adjustMedicationDose, listMedications } from './medications';
import { getMedicationPhoto, saveMedicationPhoto } from './medicationPhotos';

async function blobToBytes(blob) {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

async function putRawRecord(storeName, record, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

describe('diaryBackup service (PLAN24 M31-001)', () => {
  let factory;

  beforeEach(() => {
    factory = new IDBFactory();
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal('Blob', NodeBlob);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exports an empty diary database as a valid v0.2 zip containing data.json (excluding syncMeta)', async () => {
    await setSyncMeta('syncState', { connected: true, secretLocal: 'never-exported' }, factory);
    const { blob, filename, summary } = await exportDiaryBackup(factory);

    expect(filename).toMatch(/^beaware-diary-\d{8}-\d{6}\.zip$/);
    expect(blob.type).toBe('application/zip');
    expect(summary).toEqual({ entries: 0, medications: 0, photos: 0 });

    const bytes = await blobToBytes(blob);
    // ZIP local file header magic bytes PK\x03\x04
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(['data.json']);

    const payload = JSON.parse(strFromU8(files['data.json']));
    expect(payload.app).toBe(BACKUP_APP_ID);
    expect(payload.version).toBe(CURRENT_BACKUP_VERSION);
    expect(payload.version).toBe('v0.2');
    expect(typeof payload.exportedAt).toBe('string');
    expect(payload.stores).toEqual({
      entries: [],
      medications: [],
      medicationPhotos: [],
      tombstones: [],
    });
  });

  it('round-trips entries, medication history, and binary photo blobs via zip export and merge into a fresh DB', async () => {
    const photoBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04]);
    const savedPhoto = await saveMedicationPhoto(new Blob([photoBytes], { type: 'image/webp' }), factory);

    const medInitial = await addMedication({
      drugId: 'levetiracetam',
      name: 'Levetiracetam',
      photoId: savedPhoto.id,
      defaultDose: '500',
      unit: 'mg',
      scheduleType: 'scheduled',
      frequency: 'BID',
      slots: [
        { slot: 'morning', dose: '500', time: '08:00' },
        { slot: 'evening', dose: '500', time: '20:00' },
      ],
      startDate: '2026-10-01',
    }, factory);

    const medAdjusted = await adjustMedicationDose(medInitial.id, {
      defaultDose: '750',
      slots: [
        { slot: 'morning', dose: '750', time: '08:00' },
        { slot: 'evening', dose: '750', time: '20:00' },
      ],
      startDate: '2026-11-01',
      changeType: 'increased',
      changeReason: 'Breakthrough seizure',
    }, factory);

    const e1 = await addEntry({
      type: 'seizure',
      time: '2026-11-15T14:30',
      data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: ['visual'], triggers: ['stress'], notes: 'Test seizure' },
    }, factory);
    const e2 = await addEntry({
      type: 'headache',
      time: '2026-11-16T09:00',
      data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: '' },
    }, factory);
    const e3 = await addEntry({
      type: 'medication',
      time: '2026-11-17T08:05',
      data: {
        mode: 'scheduled',
        date: '2026-11-17',
        slot: 'morning',
        status: 'taken',
        items: [{ medicationId: medAdjusted.id, photoId: savedPhoto.id, status: 'taken' }],
      },
    }, factory);
    const e4 = await addEntry({
      type: 'sideEffects',
      time: '2026-11-18T11:00',
      data: { selected: [{ id: 'drowsiness' }], notes: '' },
    }, factory);
    const e5 = await addEntry({
      type: 'health',
      time: '2026-11-19T18:00',
      data: { selectedTags: ['period'], customItems: ['Late night'], notes: '' },
    }, factory);

    const exported = await exportDiaryBackup(factory);
    expect(exported.summary).toEqual({ entries: 5, medications: 2, photos: 1 });

    // Confirm binary photo lives under photos/<id>.webp in the zip, not inline base64
    const zipEntries = unzipSync(await blobToBytes(exported.blob));
    const expectedPhotoPath = `photos/${savedPhoto.id}.webp`;
    expect(zipEntries[expectedPhotoPath]).toBeInstanceOf(Uint8Array);
    expect(Array.from(zipEntries[expectedPhotoPath])).toEqual(Array.from(photoBytes));

    const manifest = JSON.parse(strFromU8(zipEntries['data.json']));
    expect(manifest.stores.medicationPhotos).toEqual([
      {
        id: savedPhoto.id,
        mimeType: 'image/webp',
        updatedAt: savedPhoto.updatedAt,
        file: expectedPhotoPath,
      },
    ]);

    // Parse and merge into a brand new IndexedDB instance
    const targetFactory = new IDBFactory();
    const parsed = await parseDiaryBackup(exported.blob);
    expect(parsed.version).toBe('v0.2');
    expect(parsed.summary).toEqual({ entries: 5, medications: 2, photos: 1 });

    const result = await mergeDiaryBackup(parsed, targetFactory);
    expect(result).toEqual({
      entries: { added: 5, updated: 0, skipped: 0 },
      medications: { added: 2, updated: 0, skipped: 0 },
      photos: { added: 1, updated: 0, skipped: 0 },
    });

    const restoredEntries = await listEntries({ limit: 20 }, targetFactory);
    expect(restoredEntries.map((e) => e.id).sort()).toEqual([e1.id, e2.id, e3.id, e4.id, e5.id].sort());

    const restoredMeds = await listMedications(targetFactory);
    expect(restoredMeds).toHaveLength(2);
    const restoredAdjusted = restoredMeds.find((m) => m.id === medAdjusted.id);
    expect(restoredAdjusted.previousId).toBe(medInitial.id);
    expect(restoredAdjusted.photoId).toBe(savedPhoto.id);

    const restoredPhoto = await getMedicationPhoto(savedPhoto.id, targetFactory);
    expect(restoredPhoto).toBeDefined();
    expect(restoredPhoto.mimeType).toBe('image/webp');
    expect(Array.from(await blobToBytes(restoredPhoto.blob))).toEqual(Array.from(photoBytes));
  });

  it('merges by id using updatedAt (newer wins) while preserving unrelated local records', async () => {
    const localOnly = {
      id: 'local-only',
      type: 'headache',
      time: '2026-11-01T10:00',
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
      data: { severity: 'minor', notes: 'Local only' },
    };
    const localNewer = {
      id: 'shared-local-newer',
      type: 'seizure',
      time: '2026-11-02T10:00',
      createdAt: '2026-11-02T10:00:00.000Z',
      updatedAt: '2026-11-05T12:00:00.000Z',
      data: { severity: 'minor', notes: 'Newer local edit' },
    };
    const localOlder = {
      id: 'shared-incoming-newer',
      type: 'seizure',
      time: '2026-11-03T10:00',
      createdAt: '2026-11-03T10:00:00.000Z',
      updatedAt: '2026-11-03T10:00:00.000Z',
      data: { severity: 'minor', notes: 'Older local' },
    };
    const localSame = {
      id: 'shared-same-ts',
      type: 'health',
      time: '2026-11-04T10:00',
      createdAt: '2026-11-04T10:00:00.000Z',
      updatedAt: '2026-11-04T10:00:00.000Z',
      data: { selectedTags: ['period'], notes: 'Same' },
    };

    await putRawRecord(ENTRIES_STORE, localOnly, factory);
    await putRawRecord(ENTRIES_STORE, localNewer, factory);
    await putRawRecord(ENTRIES_STORE, localOlder, factory);
    await putRawRecord(ENTRIES_STORE, localSame, factory);

    const incomingPayload = {
      app: BACKUP_APP_ID,
      version: CURRENT_BACKUP_VERSION,
      exportedAt: '2026-12-03T09:00:00.000Z',
      stores: {
        entries: [
          {
            id: 'incoming-new',
            type: 'sideEffects',
            time: '2026-11-06T08:00',
            createdAt: '2026-11-06T08:00:00.000Z',
            updatedAt: '2026-11-06T08:00:00.000Z',
            data: { selected: [{ id: 'tremor' }], notes: '' },
          },
          {
            ...localNewer,
            updatedAt: '2026-11-02T11:00:00.000Z',
            data: { severity: 'major', notes: 'Stale backup edit' },
          },
          {
            ...localOlder,
            updatedAt: '2026-11-08T15:00:00.000Z',
            data: { severity: 'major', notes: 'Newer backup edit' },
          },
          {
            ...localSame,
          },
        ],
        medications: [],
        medicationPhotos: [],
      },
    };

    const parsed = await parseDiaryBackup(JSON.stringify(incomingPayload));
    const result = await mergeDiaryBackup(parsed, factory);

    expect(result.entries).toEqual({ added: 1, updated: 1, skipped: 2 });

    const all = await listEntries({ limit: 20 }, factory);
    expect(all).toHaveLength(5);

    const byId = Object.fromEntries(all.map((item) => [item.id, item]));
    expect(byId['local-only'].data.notes).toBe('Local only');
    expect(byId['incoming-new'].type).toBe('sideEffects');
    expect(byId['shared-local-newer'].data.notes).toBe('Newer local edit');
    expect(byId['shared-incoming-newer'].data.notes).toBe('Newer backup edit');
  });

  it('accepts plain JSON fallback and gracefully skips missing photo files', async () => {
    const plainJson = JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.1',
      exportedAt: '2026-12-01T00:00:00.000Z',
      stores: {
        entries: [
          {
            id: 'json-entry-1',
            type: 'seizure',
            time: '2026-12-01T12:00',
            createdAt: '2026-12-01T12:00:00.000Z',
            updatedAt: '2026-12-01T12:00:00.000Z',
            data: { severity: 'minor' },
          },
        ],
        medications: [
          {
            id: 'json-med-1',
            name: 'Valproate',
            photoId: 'missing-photo',
            startDate: '2026-11-01',
            status: 'active',
            updatedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        medicationPhotos: [
          {
            id: 'missing-photo',
            mimeType: 'image/webp',
            updatedAt: '2026-12-01T00:00:00.000Z',
            file: 'photos/missing-photo.webp',
          },
        ],
      },
    });

    const parsed = await parseDiaryBackup(new Blob([plainJson], { type: 'application/json' }));
    expect(parsed.summary).toEqual({ entries: 1, medications: 1, photos: 0 });

    const res = await mergeDiaryBackup(parsed, factory);
    expect(res.entries.added).toBe(1);
    expect(res.medications.added).toBe(1);
    expect(res.photos.added).toBe(0);
  });

  it('rejects unsupported / future versions with BackupError(UNSUPPORTED_VERSION)', async () => {
    const futureZip = zipSync({
      'data.json': strToU8(JSON.stringify({
        app: BACKUP_APP_ID,
        version: 'v99.0',
        exportedAt: '2030-01-01T00:00:00.000Z',
        stores: { entries: [], medications: [], medicationPhotos: [] },
      })),
    });

    await expect(parseDiaryBackup(futureZip)).rejects.toSatisfy(
      (err) => err instanceof BackupError && err.code === 'UNSUPPORTED_VERSION' && err.version === 'v99.0',
    );
  });

  it('applies sequential migrations from older versions until CURRENT_BACKUP_VERSION', async () => {
    const legacyZip = zipSync({
      'data.json': strToU8(JSON.stringify({
        app: BACKUP_APP_ID,
        version: 'v0.0',
        exportedAt: '2026-01-01T00:00:00.000Z',
        records: [
          { id: 'legacy-1', type: 'headache', time: '2026-01-01T08:00', data: { severity: 'minor' } },
        ],
      })),
    });

    const migrations = {
      'v0.0': (raw) => ({
        ...raw,
        version: 'v0.0.5',
        migratedStep1: true,
      }),
      'v0.0.5': (raw) => ({
        app: raw.app,
        version: 'v0.1',
        exportedAt: raw.exportedAt,
        stores: {
          entries: raw.records.map((r) => ({ ...r, updatedAt: '2026-01-01T08:00:00.000Z' })),
          medications: [],
          medicationPhotos: [],
        },
      }),
      'v0.1': (raw) => ({
        ...raw,
        version: 'v0.2',
        stores: {
          ...raw.stores,
          tombstones: [],
        },
      }),
    };

    const parsed = await parseDiaryBackup(legacyZip, { migrations });
    expect(parsed.version).toBe('v0.2');
    expect(parsed.stores.entries).toHaveLength(1);
    expect(parsed.stores.entries[0].id).toBe('legacy-1');
    expect(parsed.stores.tombstones).toEqual([]);
  });

  it('migrates real v0.1 backups automatically to v0.2 and merges tombstones without resurrecting deleted entries', async () => {
    // 1) Legacy v0.1 backup migrates cleanly with built-in MIGRATIONS
    const v01Json = JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.1',
      exportedAt: '2026-12-01T00:00:00.000Z',
      stores: {
        entries: [
          {
            id: 'e-to-delete',
            type: 'seizure',
            time: '2026-11-10T10:00',
            createdAt: '2026-11-10T10:00:00.000Z',
            updatedAt: '2026-11-10T10:00:00.000Z',
            data: { severity: 'minor', notes: 'initial' },
          },
          {
            id: 'e-to-update',
            type: 'headache',
            time: '2026-11-11T10:00',
            createdAt: '2026-11-11T10:00:00.000Z',
            updatedAt: '2026-11-11T10:00:00.000Z',
            data: { severity: 'minor', notes: 'initial' },
          },
        ],
        medications: [],
        medicationPhotos: [],
      },
    });
    const parsedV01 = await parseDiaryBackup(v01Json);
    expect(parsedV01.version).toBe('v0.2');
    expect(parsedV01.stores.tombstones).toEqual([]);
    await mergeDiaryBackup(parsedV01, factory);

    // 2) Incoming v0.2 backup with a newer tombstone deletes e-to-delete on target
    const v02WithTombstone = await parseDiaryBackup(JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.2',
      exportedAt: '2026-12-02T00:00:00.000Z',
      stores: {
        entries: [],
        medications: [],
        medicationPhotos: [],
        tombstones: [
          {
            key: tombstoneKey(ENTRIES_STORE, 'e-to-delete'),
            id: 'e-to-delete',
            store: ENTRIES_STORE,
            deletedAt: '2026-11-15T12:00:00.000Z',
          },
        ],
      },
    }));
    await mergeDiaryBackup(v02WithTombstone, factory);

    let allEntries = await listEntries({ limit: 20 }, factory);
    expect(allEntries.map((e) => e.id)).toEqual(['e-to-update']);
    let tombstones = await listTombstones(factory);
    expect(tombstones.map((t) => t.id)).toEqual(['e-to-delete']);

    // 3) Re-importing the older v0.1 backup does NOT resurrect e-to-delete
    await mergeDiaryBackup(parsedV01, factory);
    allEntries = await listEntries({ limit: 20 }, factory);
    expect(allEntries.map((e) => e.id)).toEqual(['e-to-update']);

    // 4) Deleting locally records tombstone that is included in exported v0.2 zip
    await deleteEntry('e-to-update', factory);
    const exported = await exportDiaryBackup(factory);
    const exportedParsed = await parseDiaryBackup(exported.blob);
    expect(exportedParsed.stores.tombstones.map((t) => t.id).sort()).toEqual(['e-to-delete', 'e-to-update']);
  });

  it('rejects corrupt zip files, invalid JSON, wrong app id, and invalid record shapes', async () => {
    // Corrupt bytes with ZIP header
    const badZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x01]);
    await expect(parseDiaryBackup(badZip)).rejects.toMatchObject({
      code: 'INVALID_ARCHIVE',
    });

    // Zip without data.json
    const missingDataZip = zipSync({ 'other.txt': strToU8('hello') });
    await expect(parseDiaryBackup(missingDataZip)).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
    });

    // Wrong app identifier
    await expect(parseDiaryBackup(JSON.stringify({
      app: 'some-other-app',
      version: 'v0.1',
      stores: { entries: [], medications: [], medicationPhotos: [] },
    }))).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
    });

    // Entry missing required fields (id/type/time)
    await expect(parseDiaryBackup(JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.1',
      stores: {
        entries: [{ id: 'bad-entry', type: 'seizure' }],
        medications: [],
        medicationPhotos: [],
      },
    }))).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
    });
  });

  it('rejects files exceeding max size and ignores unsafe photo traversal paths', async () => {
    const validSmall = JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.1',
      exportedAt: '2026-12-03T00:00:00.000Z',
      stores: { entries: [], medications: [], medicationPhotos: [] },
    });

    await expect(parseDiaryBackup(validSmall, { maxBytes: 10 })).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });

    // Uncompressed payload cap inside zip (zip bomb guard)
    const bigDataZip = zipSync({
      'data.json': strToU8(JSON.stringify({
        app: BACKUP_APP_ID,
        version: 'v0.1',
        exportedAt: '2026-12-03T00:00:00.000Z',
        stores: {
          entries: [{ id: 'e1', type: 'seizure', time: '2026-12-03T00:00', data: { notes: 'a'.repeat(5000) } }],
          medications: [],
          medicationPhotos: [],
        },
      })),
    });
    await expect(parseDiaryBackup(bigDataZip, { maxUncompressedBytes: 512 })).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });

    // Path traversal photo entry is ignored safely
    const traversalZip = zipSync({
      'data.json': strToU8(JSON.stringify({
        app: BACKUP_APP_ID,
        version: 'v0.1',
        exportedAt: '2026-12-03T00:00:00.000Z',
        stores: {
          entries: [],
          medications: [],
          medicationPhotos: [
            { id: 'p1', mimeType: 'image/webp', updatedAt: '2026-12-03T00:00:00.000Z', file: '../secret.webp' },
          ],
        },
      })),
      '../secret.webp': new Uint8Array([1, 2, 3]),
    });

    const parsed = await parseDiaryBackup(traversalZip);
    expect(parsed.stores.medicationPhotos).toEqual([]);
  });

  it('rolls back atomically if a write fails mid-transaction', async () => {
    const existing = await addEntry({
      type: 'seizure',
      time: '2026-11-20T10:00',
      data: { severity: 'minor', notes: 'Original' },
    }, factory);

    const parsed = await parseDiaryBackup(JSON.stringify({
      app: BACKUP_APP_ID,
      version: 'v0.1',
      exportedAt: '2026-12-03T00:00:00.000Z',
      stores: {
        entries: [
          {
            id: 'new-entry-before-failure',
            type: 'headache',
            time: '2026-12-01T10:00',
            createdAt: '2026-12-01T10:00:00.000Z',
            updatedAt: '2026-12-01T10:00:00.000Z',
            data: { severity: 'minor' },
          },
        ],
        medications: [
          // Intentionally corrupt keyPath (null id) bypassed directly into parsed payload
          // to trigger IndexedDB DataError mid-transaction.
          { id: 'temp-ok', name: 'TestMed', updatedAt: '2026-12-01T10:00:00.000Z' },
        ],
        medicationPhotos: [],
      },
    }));
    // Mutate parsed medication to invalid key so IDB throws during the same transaction
    parsed.stores.medications[0].id = undefined;

    await expect(mergeDiaryBackup(parsed, factory)).rejects.toThrow();

    // Verify new-entry-before-failure was rolled back and original entry remains intact
    const remainingEntries = await listEntries({ limit: 20 }, factory);
    expect(remainingEntries.map((e) => e.id)).toEqual([existing.id]);
    const remainingMeds = await listMedications(factory);
    expect(remainingMeds).toEqual([]);
  });

  it('round-trips a passphrase-encrypted v0.2 backup and rejects missing/wrong passphrase cleanly', async () => {
    const saved = await addEntry({
      type: 'seizure',
      time: '2026-12-01T14:00',
      data: { severity: 'major', notes: 'Encrypted note' },
    }, factory);

    const exported = await exportDiaryBackup(factory, {
      passphrase: 'strong-passphrase-123',
      kdfIterations: 1000,
    });
    expect(exported.encrypted).toBe(true);
    expect(exported.filename).toMatch(/^beaware-diary-\d{8}-\d{6}\.beaware\.enc$/);
    expect(exported.blob.type).toBe('application/octet-stream');

    const rawBytes = await blobToBytes(exported.blob);
    // Starts with BAWE magic, NOT PK zip header
    expect(Array.from(rawBytes.slice(0, 4))).toEqual([0x42, 0x41, 0x57, 0x45]);

    await expect(parseDiaryBackup(exported.blob)).rejects.toMatchObject({
      code: 'PASSPHRASE_REQUIRED',
    });
    await expect(parseDiaryBackup(exported.blob, { passphrase: 'wrong' })).rejects.toMatchObject({
      code: 'INVALID_PASSPHRASE',
    });

    const parsed = await parseDiaryBackup(exported.blob, { passphrase: 'strong-passphrase-123' });
    expect(parsed.version).toBe('v0.2');
    expect(parsed.encrypted).toBe(true);
    expect(parsed.stores.entries).toHaveLength(1);
    expect(parsed.stores.entries[0].id).toBe(saved.id);
    expect(parsed.stores.entries[0].data.notes).toBe('Encrypted note');
  });
});
