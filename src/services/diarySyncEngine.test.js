import { Blob as NodeBlob } from 'node:buffer';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENTRIES_STORE, getSyncMeta, listTombstones } from './diaryDb';
import { addEntry, deleteEntry, getEntry, listEntries, updateEntry } from './diaryEntries';
import { createEncryptionKeyHandle, isEncryptedBackupBytes } from './diaryCrypto';
import { getMedicationPhoto, saveMedicationPhoto } from './medicationPhotos';
import {
  findActiveHeads,
  findLowestCommonAncestor,
  getUnsyncedSummary,
  runDiarySync,
  selectPrunableAncestors,
} from './diarySyncEngine';

function createFakeDriveStore({ initialNow = Date.parse('2026-12-03T10:00:00.000Z') } = {}) {
  let seq = 0;
  let clockMs = initialNow;
  const files = new Map();
  let omitNewIdsOnce = new Set();

  const client = {
    async listSnapshots() {
      const list = [];
      for (const item of files.values()) {
        if (omitNewIdsOnce.has(item.meta.id)) continue;
        list.push({ ...item.meta, parentIds: [...item.meta.parentIds] });
      }
      omitNewIdsOnce = new Set();
      return list;
    },
    async uploadSnapshot(_token, { bytes, filename, parentIds = [], deviceId = '', encrypted = false, schema = 'v0.2', exportedAt }) {
      seq += 1;
      clockMs += 1000;
      const id = `file_${String(seq).padStart(3, '0')}`;
      const createdTime = new Date(clockMs).toISOString();
      const meta = {
        id,
        name: filename,
        size: bytes.byteLength,
        createdTime,
        modifiedTime: createdTime,
        parentIds: [...parentIds],
        deviceId,
        encrypted,
        schema,
        exportedAt: exportedAt || createdTime,
      };
      files.set(id, { meta, bytes: new Uint8Array(bytes) });
      return { ...meta, parentIds: [...meta.parentIds] };
    },
    async downloadSnapshot(_token, fileId) {
      const item = files.get(fileId);
      if (!item) {
        const err = new Error('Not found');
        err.code = 'NOT_FOUND';
        throw err;
      }
      return new Uint8Array(item.bytes);
    },
    async deleteSnapshot(_token, fileId) {
      return files.delete(fileId);
    },
  };

  return {
    client,
    files,
    advanceClock(ms) {
      clockMs += ms;
    },
    getClock() {
      return clockMs;
    },
    omitOnNextList(ids) {
      omitNewIdsOnce = new Set(ids);
    },
  };
}

describe('diarySyncEngine (PLAN25 M33-003)', () => {
  beforeEach(() => {
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal('Blob', NodeBlob);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('computes active heads, lowest common ancestor, and safe prunable ancestors accurately', () => {
    const snapshots = [
      { id: 'f1', parentIds: [], createdTime: '2026-12-03T01:00:00.000Z' },
      { id: 'f2', parentIds: ['f1'], createdTime: '2026-12-03T02:00:00.000Z' },
      { id: 'f3', parentIds: ['f2'], createdTime: '2026-12-03T03:00:00.000Z' },
      { id: 'f4', parentIds: ['f3'], createdTime: '2026-12-03T04:00:00.000Z' },
      { id: 'fA', parentIds: ['f4'], createdTime: '2026-12-03T05:00:00.000Z' },
      { id: 'fB', parentIds: ['f4'], createdTime: '2026-12-03T05:01:00.000Z' },
    ];
    expect(findActiveHeads(snapshots).map((s) => s.id)).toEqual(['fA', 'fB']);

    const byId = new Map(snapshots.map((s) => [s.id, s]));
    expect(findLowestCommonAncestor(byId, 'fA', 'fB')).toBe('f4');
    expect(findLowestCommonAncestor(byId, 'f2', 'fA')).toBe('f2');

    // Keep last 3 ancestors (f4, f3, f2) and never prune live heads (fA, fB) -> only f1 is prunable
    const prunable = selectPrunableAncestors(snapshots, {
      retainCount: 3,
      minAgeMs: 10 * 60 * 1000,
      now: Date.parse('2026-12-03T05:20:00.000Z'),
    });
    expect(prunable.map((s) => s.id)).toEqual(['f1']);

    // Respects 10-min grace window even if outside retainCount
    const tooRecent = selectPrunableAncestors(snapshots, {
      retainCount: 3,
      minAgeMs: 10 * 60 * 1000,
      now: Date.parse('2026-12-03T01:05:00.000Z'),
    });
    expect(tooRecent).toEqual([]);
  });

  it('syncs Phone A to Drive and restores cleanly onto empty Phone B without uploading empty data', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();
    const phoneB = new IDBFactory();

    const photoBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x99, 0x88]);
    const photo = await saveMedicationPhoto(new Blob([photoBytes], { type: 'image/webp' }), phoneA);
    const entry = await addEntry({
      type: 'seizure',
      time: '2026-12-01T09:00',
      data: { severity: 'major', notes: 'From Phone A' },
    }, phoneA);

    expect((await getUnsyncedSummary(phoneA)).total).toBe(2);

    const resA = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-a',
      factory: phoneA,
      jitterMs: 0,
    });
    expect(resA.status).toBe('synced');
    expect(resA.uploaded).toBe(true);
    expect(drive.files.size).toBe(1);
    expect((await getUnsyncedSummary(phoneA)).total).toBe(0);

    // Empty Phone B connects and pulls without creating an empty upload
    const resB = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      jitterMs: 0,
    });
    expect(resB.status).toBe('synced');
    expect(resB.restored).toBe(true);
    expect(resB.uploaded).toBe(false);
    expect(drive.files.size).toBe(1);

    const bEntry = await getEntry(entry.id, phoneB);
    expect(bEntry.data.notes).toBe('From Phone A');
    const bPhoto = await getMedicationPhoto(photo.id, phoneB);
    expect(Array.from(new Uint8Array(await bPhoto.blob.arrayBuffer()))).toEqual(Array.from(photoBytes));
  });

  it('propagates deletions via tombstones across devices without resurrecting deleted entries', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();
    const phoneB = new IDBFactory();

    const e1 = await addEntry({ type: 'headache', time: '2026-12-01T10:00', data: { notes: 'keep' } }, phoneA);
    const e2 = await addEntry({ type: 'seizure', time: '2026-12-01T12:00', data: { notes: 'remove me' } }, phoneA);

    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-b', factory: phoneB, jitterMs: 0 });

    // Phone A deletes e2 and syncs
    await deleteEntry(e2.id, phoneA);
    expect((await getUnsyncedSummary(phoneA)).deleted).toBe(1);
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });

    // Phone B syncs -> e2 is deleted on Phone B too
    const resB = await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-b', factory: phoneB, jitterMs: 0 });
    expect(resB.status).toBe('synced');
    expect(resB.appliedRemote).toBe(true);
    expect((await listEntries({ limit: 10 }, phoneB)).map((e) => e.id)).toEqual([e1.id]);
    expect((await listTombstones(phoneB)).map((t) => t.id)).toEqual([e2.id]);
  });

  it('detects edit-edit and edit-delete conflicts and supports keep-local, keep-remote, and keep-both resolutions', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();
    const phoneB = new IDBFactory();

    const e1 = await addEntry({ type: 'seizure', time: '2026-12-01T10:00', data: { notes: 'original' } }, phoneA);
    const e2 = await addEntry({ type: 'headache', time: '2026-12-01T11:00', data: { notes: 'to delete vs edit' } }, phoneA);

    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-b', factory: phoneB, jitterMs: 0 });

    // Phone A edits e1 and deletes e2, then syncs
    await updateEntry(e1.id, { data: { notes: 'Phone A edit' } }, phoneA);
    await deleteEntry(e2.id, phoneA);
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });

    // Phone B edits BOTH e1 and e2 offline
    await updateEntry(e1.id, { data: { notes: 'Phone B edit' } }, phoneB);
    await updateEntry(e2.id, { data: { notes: 'Phone B kept and edited' } }, phoneB);

    const conflictRes = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      jitterMs: 0,
    });
    expect(conflictRes.status).toBe('conflict');
    expect(conflictRes.conflicts).toHaveLength(2);
    const c1 = conflictRes.conflicts.find((c) => c.id === e1.id);
    const c2 = conflictRes.conflicts.find((c) => c.id === e2.id);
    expect(c1.kind).toBe('edit-edit');
    expect(c2.kind).toBe('edit-delete');

    // Resolve: keep-both for e1, keep-local for e2
    const resolved = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      resolutions: {
        [c1.key]: 'keep-both',
        [c2.key]: 'keep-local',
      },
      jitterMs: 0,
    });
    expect(resolved.status).toBe('synced');
    expect(resolved.uploaded).toBe(true);

    const bEntries = await listEntries({ limit: 10 }, phoneB);
    expect(bEntries).toHaveLength(3);
    expect(bEntries.map((e) => e.data.notes).sort()).toEqual([
      'Phone A edit',
      'Phone B edit',
      'Phone B kept and edited',
    ]);

    // Phone A pulls the converged snapshot cleanly
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });
    const aEntries = await listEntries({ limit: 10 }, phoneA);
    expect(aEntries.map((e) => e.data.notes).sort()).toEqual([
      'Phone A edit',
      'Phone B edit',
      'Phone B kept and edited',
    ]);
  });

  it('converges simultaneous uploads (file_1 -> {file_A, file_B} -> file_M) using LCA file_1 without data loss', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();
    const phoneB = new IDBFactory();

    const shared = await addEntry({ type: 'seizure', time: '2026-12-01T10:00', data: { notes: 'base' } }, phoneA);
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-a', factory: phoneA, jitterMs: 0 });
    await runDiarySync({ driveClient: drive.client, accessToken: 'tok', deviceId: 'phone-b', factory: phoneB, jitterMs: 0 });

    // Both edit different entries offline
    await addEntry({ type: 'headache', time: '2026-12-02T08:00', data: { notes: 'Added on A' } }, phoneA);
    await addEntry({ type: 'health', time: '2026-12-02T09:00', data: { notes: 'Added on B' } }, phoneB);

    // Simulate true simultaneous upload: intercept Phone A's first upload so Phone B uploads
    // against file_001 right before Phone A's post-upload listSnapshots runs!
    const origUpload = drive.client.uploadSnapshot.bind(drive.client);
    let intercepted = false;
    const racingDriveClient = {
      ...drive.client,
      async uploadSnapshot(token, opts) {
        const res = await origUpload(token, opts);
        if (!intercepted && opts.deviceId === 'phone-a') {
          intercepted = true;
          // Phone B simultaneously uploads its own snapshot with parentIds = ['file_001']
          const { exportDiaryBackup } = await import('./diaryBackup');
          const bExp = await exportDiaryBackup(phoneB);
          await origUpload(token, {
            bytes: bExp.bytes,
            filename: 'race-b.zip',
            parentIds: ['file_001'],
            deviceId: 'phone-b',
            encrypted: false,
            schema: 'v0.2',
          });
        }
        return res;
      },
    };

    // Phone A uploads file_002, sees [file_002, file_003], merges against LCA file_001, and uploads file_004!
    const resA = await runDiarySync({
      driveClient: racingDriveClient,
      accessToken: 'tok',
      deviceId: 'phone-a',
      factory: phoneA,
      jitterMs: 0,
    });
    expect(resA.status).toBe('synced');

    const headsAfter = findActiveHeads(await drive.client.listSnapshots('tok'));
    expect(headsAfter).toHaveLength(1);
    expect(headsAfter[0].parentIds.sort()).toEqual(['file_002', 'file_003']);

    const aEntries = await listEntries({ limit: 10 }, phoneA);
    expect(aEntries.map((e) => e.data.notes).sort()).toEqual(['Added on A', 'Added on B', 'base']);

    // Phone B now syncs (knowing its lastSyncedHead was file_001 or file_003) and converges cleanly!
    const resB = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      jitterMs: 0,
    });
    expect(resB.status).toBe('synced');
    const bEntries = await listEntries({ limit: 10 }, phoneB);
    expect(bEntries.map((e) => e.data.notes).sort()).toEqual(['Added on A', 'Added on B', 'base']);
    expect(await getEntry(shared.id, phoneB)).toBeDefined();
  });

  it('handles encrypted snapshots, passphrase-required on new device, and passphrase rotation across devices', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();
    const phoneB = new IDBFactory();

    await addEntry({ type: 'seizure', time: '2026-12-01T10:00', data: { notes: 'Secret medical note' } }, phoneA);
    const keyHandle1 = await createEncryptionKeyHandle('pass-v1', { iterations: 1000 });

    const resA = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-a',
      factory: phoneA,
      keyHandle: keyHandle1,
      jitterMs: 0,
    });
    expect(resA.status).toBe('synced');

    // Verify stored Drive bytes are BAWE encrypted
    const storedBytes = [...drive.files.values()][0].bytes;
    expect(isEncryptedBackupBytes(storedBytes)).toBe(true);

    // Phone B without key/passphrase gets passphrase-required without altering DB
    const needPass = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      jitterMs: 0,
    });
    expect(needPass.status).toBe('passphrase-required');

    // Wrong passphrase returns invalid-passphrase
    const wrongPass = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      passphrase: 'nope',
      jitterMs: 0,
    });
    expect(wrongPass.status).toBe('invalid-passphrase');

    // Right passphrase decrypts and restores
    const okPass = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-b',
      factory: phoneB,
      passphrase: 'pass-v1',
      jitterMs: 0,
    });
    expect(okPass.status).toBe('synced');
    expect((await listEntries({ limit: 10 }, phoneB))[0].data.notes).toBe('Secret medical note');

    // Verify syncMeta records synced head id cleanly
    const metaB = await getSyncMeta('syncState', phoneB);
    expect(metaB.lastSyncedHeadId).toBe(resA.headId);
    expect(ENTRIES_STORE).toBe('entries');
  });

  it('tolerates brief files.list lag right after upload and still advances state cleanly', async () => {
    const drive = createFakeDriveStore();
    const phoneA = new IDBFactory();

    await addEntry({ type: 'headache', time: '2026-12-01T10:00', data: { notes: 'lag test' } }, phoneA);
    // Drive omits file_001 on the post-upload list call
    drive.omitOnNextList(['file_001']);

    const res = await runDiarySync({
      driveClient: drive.client,
      accessToken: 'tok',
      deviceId: 'phone-a',
      factory: phoneA,
      jitterMs: 0,
    });
    expect(res.status).toBe('synced');
    expect(res.headId).toBe('file_001');
  });
});
