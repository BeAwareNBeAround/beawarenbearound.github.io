// 3-way DAG two-way synchronization engine for Google Drive `appDataFolder` (PLAN25 M33-003).
// Implements Pull-before-Push, immutable snapshot lineage (`parentIds`), LCA 3-way merge,
// user conflict resolution (`keep-local`, `keep-remote`, `keep-both`), simultaneous-upload
// fork convergence, safe idempotent ancestor pruning, and Web Locks multi-tab serialization.
import { BackupError } from './backupError';
import {
  CURRENT_BACKUP_VERSION,
  exportDiaryBackup,
  parseDiaryBackup,
} from './diaryBackup';
import {
  isEncryptedBackupBytes,
  parseEncryptedEnvelope,
} from './diaryCrypto';
import {
  ENTRIES_STORE,
  MEDICATION_PHOTOS_STORE,
  MEDICATIONS_STORE,
  TOMBSTONE_STORES,
  TOMBSTONES_STORE,
  getSyncMeta,
  notifyDiaryChanged,
  openDiaryDb,
  setSyncMeta,
  tombstoneKey,
} from './diaryDb';

export const SYNC_STATE_META_KEY = 'syncState';
export const DEFAULT_RETAIN_ANCESTORS = 3;
export const DEFAULT_PRUNE_MIN_AGE_MS = 10 * 60 * 1000; // 10 minutes
export const DEFAULT_FORK_JITTER_MS = 2500;

const SYNC_LOCK_NAME = 'beaware-diary-sync';
let fallbackLockChain = Promise.resolve();

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function withSyncLock(task) {
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(SYNC_LOCK_NAME, () => task());
  }
  const previous = fallbackLockChain;
  let release;
  fallbackLockChain = new Promise((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}

function canonicalValue(val) {
  if (Array.isArray(val)) {
    return val.map(canonicalValue);
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const key of Object.keys(val).sort()) {
      if (val[key] !== undefined) {
        out[key] = canonicalValue(val[key]);
      }
    }
    return out;
  }
  return val;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', u8);
  return bytesToHex(new Uint8Array(digest));
}

async function blobToUint8Array(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  if (typeof blob?.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Uint8Array(0);
}

export async function hashRecord(storeName, record) {
  if (storeName === MEDICATION_PHOTOS_STORE) {
    const mimeBytes = new TextEncoder().encode(`${record.mimeType || ''}:`);
    const blobBytes = await blobToUint8Array(record.blob);
    const combined = new Uint8Array(mimeBytes.length + blobBytes.length);
    combined.set(mimeBytes, 0);
    combined.set(blobBytes, mimeBytes.length);
    return sha256Hex(combined);
  }
  // Exclude volatile updatedAt so identical edits on two devices never cause false conflicts.
  const content = { ...record };
  delete content.updatedAt;
  const canonical = JSON.stringify(canonicalValue(content));
  return sha256Hex(new TextEncoder().encode(canonical));
}

export async function computeStateHashes(state) {
  const result = {
    [ENTRIES_STORE]: {},
    [MEDICATIONS_STORE]: {},
    [MEDICATION_PHOTOS_STORE]: {},
  };
  for (const storeName of TOMBSTONE_STORES) {
    const list = state[storeName] ?? [];
    for (const record of list) {
      if (record?.id) {
        result[storeName][record.id] = await hashRecord(storeName, record);
      }
    }
  }
  return result;
}

async function readFullLocalState(factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [ENTRIES_STORE, MEDICATIONS_STORE, MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE],
      'readonly',
    );
    let entries = [];
    let medications = [];
    let medicationPhotos = [];
    let tombstones = [];

    tx.objectStore(ENTRIES_STORE).getAll().onsuccess = (e) => { entries = e.target.result ?? []; };
    tx.objectStore(MEDICATIONS_STORE).getAll().onsuccess = (e) => { medications = e.target.result ?? []; };
    tx.objectStore(MEDICATION_PHOTOS_STORE).getAll().onsuccess = (e) => { medicationPhotos = e.target.result ?? []; };
    tx.objectStore(TOMBSTONES_STORE).getAll().onsuccess = (e) => { tombstones = e.target.result ?? []; };

    tx.oncomplete = () => resolve({
      [ENTRIES_STORE]: entries,
      [MEDICATIONS_STORE]: medications,
      [MEDICATION_PHOTOS_STORE]: medicationPhotos,
      tombstones,
    });
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function replaceLocalStateAtomically(state, factory) {
  const db = await openDiaryDb(factory);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [ENTRIES_STORE, MEDICATIONS_STORE, MEDICATION_PHOTOS_STORE, TOMBSTONES_STORE],
      'readwrite',
    );
    const stores = {
      [ENTRIES_STORE]: tx.objectStore(ENTRIES_STORE),
      [MEDICATIONS_STORE]: tx.objectStore(MEDICATIONS_STORE),
      [MEDICATION_PHOTOS_STORE]: tx.objectStore(MEDICATION_PHOTOS_STORE),
      [TOMBSTONES_STORE]: tx.objectStore(TOMBSTONES_STORE),
    };

    for (const storeName of TOMBSTONE_STORES) {
      stores[storeName].clear();
      for (const rec of state[storeName] ?? []) {
        stores[storeName].put(rec);
      }
    }
    stores[TOMBSTONES_STORE].clear();
    for (const tomb of state.tombstones ?? []) {
      stores[TOMBSTONES_STORE].put(tomb);
    }

    tx.oncomplete = () => {
      notifyDiaryChanged({ store: 'all', action: 'sync' });
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function isStateEmpty(state) {
  return (state[ENTRIES_STORE]?.length ?? 0) === 0
    && (state[MEDICATIONS_STORE]?.length ?? 0) === 0
    && (state[MEDICATION_PHOTOS_STORE]?.length ?? 0) === 0
    && (state.tombstones?.length ?? 0) === 0;
}

export async function getUnsyncedSummary(factory) {
  const [localState, syncState] = await Promise.all([
    readFullLocalState(factory),
    getSyncMeta(SYNC_STATE_META_KEY, factory),
  ]);
  const localHashes = await computeStateHashes(localState);
  const baseline = syncState?.syncedBaseline ?? null;

  let added = 0;
  let updated = 0;
  let deleted = 0;

  for (const storeName of TOMBSTONE_STORES) {
    const curr = localHashes[storeName] ?? {};
    const base = baseline?.[storeName] ?? {};
    const allIds = new Set([...Object.keys(curr), ...Object.keys(base)]);
    for (const id of allIds) {
      const hasCurr = Object.prototype.hasOwnProperty.call(curr, id);
      const hasBase = Object.prototype.hasOwnProperty.call(base, id);
      if (hasCurr && !hasBase) added += 1;
      else if (!hasCurr && hasBase) deleted += 1;
      else if (hasCurr && hasBase && curr[id] !== base[id]) updated += 1;
    }
  }

  const total = added + updated + deleted;
  return { total, added, updated, deleted, hasChanges: total > 0 };
}

export function findActiveHeads(snapshots = []) {
  const referenced = new Set();
  for (const snap of snapshots) {
    for (const parentId of snap.parentIds ?? []) {
      referenced.add(parentId);
    }
  }
  return snapshots
    .filter((snap) => !referenced.has(snap.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function isAncestor(snapshotsById, candidateAncestorId, descendantId) {
  if (!candidateAncestorId || !descendantId) return false;
  if (candidateAncestorId === descendantId) return true;
  const visited = new Set([descendantId]);
  const queue = [descendantId];
  while (queue.length > 0) {
    const currId = queue.shift();
    const node = snapshotsById.get(currId);
    if (!node) continue;
    for (const parentId of node.parentIds ?? []) {
      if (parentId === candidateAncestorId) return true;
      if (!visited.has(parentId) && snapshotsById.has(parentId)) {
        visited.add(parentId);
        queue.push(parentId);
      }
    }
  }
  return false;
}

export function findLowestCommonAncestor(snapshotsById, headA, headB) {
  if (!headA || !headB) return null;
  if (headA === headB) return snapshotsById.has(headA) ? headA : null;

  const distA = new Map();
  const queueA = [[headA, 0]];
  distA.set(headA, 0);
  while (queueA.length > 0) {
    const [currId, depth] = queueA.shift();
    const node = snapshotsById.get(currId);
    if (!node) continue;
    for (const parentId of node.parentIds ?? []) {
      if (!distA.has(parentId) && snapshotsById.has(parentId)) {
        distA.set(parentId, depth + 1);
        queueA.push([parentId, depth + 1]);
      }
    }
  }

  let bestId = null;
  let bestScore = Infinity;
  const visitedB = new Set([headB]);
  const queueB = [[headB, 0]];
  while (queueB.length > 0) {
    const [currId, depthB] = queueB.shift();
    if (distA.has(currId)) {
      const score = distA.get(currId) + depthB;
      if (score < bestScore) {
        bestScore = score;
        bestId = currId;
      }
    }
    const node = snapshotsById.get(currId);
    if (!node) continue;
    for (const parentId of node.parentIds ?? []) {
      if (!visitedB.has(parentId) && snapshotsById.has(parentId)) {
        visitedB.add(parentId);
        queueB.push([parentId, depthB + 1]);
      }
    }
  }
  return bestId;
}

export function selectPrunableAncestors(
  snapshots = [],
  { retainCount = DEFAULT_RETAIN_ANCESTORS, minAgeMs = DEFAULT_PRUNE_MIN_AGE_MS, now = Date.now() } = {},
) {
  const referenced = new Set();
  for (const snap of snapshots) {
    for (const parentId of snap.parentIds ?? []) {
      referenced.add(parentId);
    }
  }

  const nonHeads = snapshots
    .filter((snap) => referenced.has(snap.id))
    .sort((a, b) => (b.createdTime || '').localeCompare(a.createdTime || '') || b.id.localeCompare(a.id));

  const candidates = nonHeads.slice(retainCount);
  return candidates.filter((snap) => {
    const createdMs = Date.parse(snap.createdTime || '');
    return !Number.isNaN(createdMs) && now - createdMs >= minAgeMs;
  });
}

function indexById(list = []) {
  return new Map(list.map((item) => [item.id, item]));
}

function indexTombstones(list = []) {
  return new Map(list.map((item) => [item.key || tombstoneKey(item.store, item.id), item]));
}

function pickLaterTombstone(tA, tB) {
  if (!tA) return tB ?? null;
  if (!tB) return tA;
  return tA.deletedAt >= tB.deletedAt ? tA : tB;
}

export function diffAndMergeStates({ baseHashes, localState, localHashes, remoteState, remoteHashes }) {
  const merged = {
    [ENTRIES_STORE]: [],
    [MEDICATIONS_STORE]: [],
    [MEDICATION_PHOTOS_STORE]: [],
    tombstones: [],
  };
  const conflicts = [];
  let changedLocal = false;
  let needsUpload = false;

  const localTombs = indexTombstones(localState.tombstones);
  const remoteTombs = indexTombstones(remoteState.tombstones);
  const mergedTombs = new Map();

  for (const storeName of TOMBSTONE_STORES) {
    const localMap = indexById(localState[storeName]);
    const remoteMap = indexById(remoteState[storeName]);
    const baseStore = baseHashes ? (baseHashes[storeName] ?? {}) : null;

    const allIds = new Set([
      ...localMap.keys(),
      ...remoteMap.keys(),
      ...(baseStore ? Object.keys(baseStore) : []),
    ]);

    // Include IDs that only appear in tombstones for this store
    for (const t of localTombs.values()) {
      if (t.store === storeName) allIds.add(t.id);
    }
    for (const t of remoteTombs.values()) {
      if (t.store === storeName) allIds.add(t.id);
    }

    for (const id of allIds) {
      const tKey = tombstoneKey(storeName, id);
      const localRec = localMap.get(id) ?? null;
      const remoteRec = remoteMap.get(id) ?? null;
      const localHash = localHashes[storeName]?.[id] ?? null;
      const remoteHash = remoteHashes[storeName]?.[id] ?? null;
      const localTomb = localTombs.get(tKey) ?? null;
      const remoteTomb = remoteTombs.get(tKey) ?? null;

      if (!baseStore) {
        // Conservative 2-way mode (no common ancestor available)
        if (!localRec && !remoteRec) {
          const tomb = pickLaterTombstone(localTomb, remoteTomb);
          if (tomb) mergedTombs.set(tKey, tomb);
          continue;
        }
        if (localRec && !remoteRec) {
          if (remoteTomb) {
            conflicts.push({
              key: tKey,
              store: storeName,
              id,
              kind: 'edit-delete',
              localRecord: localRec,
              remoteRecord: null,
              localDeletedAt: null,
              remoteDeletedAt: remoteTomb.deletedAt,
            });
          } else {
            merged[storeName].push(localRec);
            needsUpload = true;
          }
          continue;
        }
        if (!localRec && remoteRec) {
          if (localTomb) {
            conflicts.push({
              key: tKey,
              store: storeName,
              id,
              kind: 'delete-edit',
              localRecord: null,
              remoteRecord: remoteRec,
              localDeletedAt: localTomb.deletedAt,
              remoteDeletedAt: null,
            });
          } else {
            merged[storeName].push(remoteRec);
            changedLocal = true;
          }
          continue;
        }
        if (localHash === remoteHash) {
          merged[storeName].push(localRec);
          continue;
        }
        conflicts.push({
          key: tKey,
          store: storeName,
          id,
          kind: 'edit-edit',
          localRecord: localRec,
          remoteRecord: remoteRec,
          localDeletedAt: null,
          remoteDeletedAt: null,
        });
        continue;
      }

      // Exact 3-way mode
      const baseHash = baseStore[id] ?? null;
      const localChanged = localHash !== baseHash;
      const remoteChanged = remoteHash !== baseHash;

      if (!localChanged && !remoteChanged) {
        if (localRec) merged[storeName].push(localRec);
        else {
          const tomb = pickLaterTombstone(localTomb, remoteTomb);
          if (tomb) mergedTombs.set(tKey, tomb);
        }
        continue;
      }

      if (!localChanged && remoteChanged) {
        if (remoteRec) {
          merged[storeName].push(remoteRec);
        } else {
          const tomb = pickLaterTombstone(remoteTomb, localTomb) || {
            key: tKey,
            id,
            store: storeName,
            deletedAt: new Date().toISOString(),
          };
          mergedTombs.set(tKey, tomb);
        }
        changedLocal = true;
        continue;
      }

      if (localChanged && !remoteChanged) {
        if (localRec) {
          merged[storeName].push(localRec);
        } else {
          const tomb = pickLaterTombstone(localTomb, remoteTomb) || {
            key: tKey,
            id,
            store: storeName,
            deletedAt: new Date().toISOString(),
          };
          mergedTombs.set(tKey, tomb);
        }
        needsUpload = true;
        continue;
      }

      // Both changed since base
      if (localHash === remoteHash) {
        if (localRec) {
          merged[storeName].push(localRec);
        } else {
          const tomb = pickLaterTombstone(localTomb, remoteTomb);
          if (tomb) mergedTombs.set(tKey, tomb);
        }
        continue;
      }

      const kind = localRec && remoteRec
        ? 'edit-edit'
        : localRec
          ? 'edit-delete'
          : 'delete-edit';
      conflicts.push({
        key: tKey,
        store: storeName,
        id,
        kind,
        localRecord: localRec,
        remoteRecord: remoteRec,
        localDeletedAt: localTomb?.deletedAt ?? null,
        remoteDeletedAt: remoteTomb?.deletedAt ?? null,
      });
    }
  }

  merged.tombstones = [...mergedTombs.values()];
  return { merged, conflicts, changedLocal, needsUpload };
}

export function applyConflictResolutions(diffResult, resolutions = {}) {
  const merged = {
    [ENTRIES_STORE]: [...diffResult.merged[ENTRIES_STORE]],
    [MEDICATIONS_STORE]: [...diffResult.merged[MEDICATIONS_STORE]],
    [MEDICATION_PHOTOS_STORE]: [...diffResult.merged[MEDICATION_PHOTOS_STORE]],
    tombstones: [...diffResult.merged.tombstones],
  };
  let changedLocal = diffResult.changedLocal;
  let needsUpload = diffResult.needsUpload;
  const unresolved = [];

  for (const conflict of diffResult.conflicts) {
    const choice = resolutions[conflict.key];
    if (!choice) {
      unresolved.push(conflict);
      continue;
    }

    if (choice === 'keep-local') {
      if (conflict.localRecord) {
        merged[conflict.store].push(conflict.localRecord);
      } else {
        merged.tombstones.push({
          key: conflict.key,
          id: conflict.id,
          store: conflict.store,
          deletedAt: conflict.localDeletedAt || new Date().toISOString(),
        });
      }
      needsUpload = true;
    } else if (choice === 'keep-remote') {
      if (conflict.remoteRecord) {
        merged[conflict.store].push(conflict.remoteRecord);
      } else {
        merged.tombstones.push({
          key: conflict.key,
          id: conflict.id,
          store: conflict.store,
          deletedAt: conflict.remoteDeletedAt || new Date().toISOString(),
        });
      }
      changedLocal = true;
      needsUpload = true;
    } else if (choice === 'keep-both' && conflict.store === ENTRIES_STORE && conflict.localRecord && conflict.remoteRecord) {
      merged[ENTRIES_STORE].push(conflict.localRecord);
      const now = new Date().toISOString();
      merged[ENTRIES_STORE].push({
        ...conflict.remoteRecord,
        id: crypto.randomUUID(),
        createdAt: conflict.remoteRecord.createdAt || now,
        updatedAt: now,
      });
      changedLocal = true;
      needsUpload = true;
    } else {
      unresolved.push(conflict);
    }
  }

  return { merged, unresolved, changedLocal, needsUpload };
}

async function downloadAndParseSnapshot(driveClient, accessToken, fileId, { passphrase, keyHandle }) {
  const bytes = await driveClient.downloadSnapshot(accessToken, fileId);
  const envelopeHeader = isEncryptedBackupBytes(bytes) ? parseEncryptedEnvelope(bytes).header : null;
  const parsed = await parseDiaryBackup(bytes, { passphrase, keyHandle });
  const state = {
    [ENTRIES_STORE]: parsed.stores.entries ?? [],
    [MEDICATIONS_STORE]: parsed.stores.medications ?? [],
    [MEDICATION_PHOTOS_STORE]: parsed.stores.medicationPhotos ?? [],
    tombstones: parsed.stores.tombstones ?? [],
  };
  const hashes = await computeStateHashes(state);
  return { state, hashes, parsed, envelopeHeader };
}

function mergeKnownSnapshotIntoList(list, knownSnapshot) {
  if (!knownSnapshot) return list;
  if (list.some((item) => item.id === knownSnapshot.id)) return list;
  return [...list, knownSnapshot];
}

export async function runDiarySync({
  driveClient,
  accessToken,
  keyHandle = null,
  passphrase = '',
  resolutions = null,
  deviceId = '',
  factory,
  forceUpload = false,
  retainAncestors = DEFAULT_RETAIN_ANCESTORS,
  pruneMinAgeMs = DEFAULT_PRUNE_MIN_AGE_MS,
  jitterMs = DEFAULT_FORK_JITTER_MS,
  now = () => Date.now(),
} = {}) {
  return withSyncLock(async () => {
    const syncState = (await getSyncMeta(SYNC_STATE_META_KEY, factory)) ?? {};
    let localState = await readFullLocalState(factory);
    let localHashes = await computeStateHashes(localState);

    let snapshots = await driveClient.listSnapshots(accessToken);
    let activeHeads = findActiveHeads(snapshots);
    let uploaded = false;
    let appliedRemote = false;
    let restored = false;
    let unlockedHeader = null;

    const persistSyncState = async (headId, latestHashes) => {
      await setSyncMeta(
        SYNC_STATE_META_KEY,
        {
          ...syncState,
          connected: true,
          lastSyncedHeadId: headId,
          lastSyncedAt: new Date(now()).toISOString(),
          syncedBaseline: latestHashes,
          deviceId: deviceId || syncState.deviceId || '',
        },
        factory,
      );
    };

    const pruneBestEffort = async (allSnaps) => {
      const toDelete = selectPrunableAncestors(allSnaps, {
        retainCount: retainAncestors,
        minAgeMs: pruneMinAgeMs,
        now: now(),
      });
      let pruned = 0;
      for (const snap of toDelete) {
        try {
          const deleted = await driveClient.deleteSnapshot(accessToken, snap.id);
          if (deleted) pruned += 1;
        } catch {
          // Best-effort pruning never fails a completed sync.
        }
      }
      return pruned;
    };

    const uploadWithConvergence = async (parentIds) => {
      const exported = await exportDiaryBackup(factory, {
        ...(keyHandle?.key ? { keyHandle } : {}),
      });
      const created = await driveClient.uploadSnapshot(accessToken, {
        bytes: exported.bytes,
        filename: exported.filename,
        mimeType: exported.encrypted ? 'application/octet-stream' : 'application/zip',
        parentIds,
        deviceId,
        encrypted: exported.encrypted,
        schema: CURRENT_BACKUP_VERSION,
        exportedAt: exported.exportedAt,
      });
      uploaded = true;

      // Post-upload verification (merge our own created file to tolerate brief Drive list lag).
      let postSnapshots = mergeKnownSnapshotIntoList(await driveClient.listSnapshots(accessToken), created);
      let postHeads = findActiveHeads(postSnapshots);

      if (postHeads.length <= 1) {
        return { status: 'synced', finalHeadId: created.id, latestSnapshots: postSnapshots };
      }

      // Simultaneous upload fork detected! Apply smaller-fileId leader tie-breaker + jitter.
      const smallestHeadId = postHeads[0].id;
      if (created.id !== smallestHeadId && jitterMs > 0) {
        await sleep(jitterMs);
        postSnapshots = mergeKnownSnapshotIntoList(await driveClient.listSnapshots(accessToken), created);
        postHeads = findActiveHeads(postSnapshots);
        if (postHeads.length === 1) {
          // Leader already converged — fast-forward cleanly on next pass.
          return { status: 'needs-remerge', latestSnapshots: postSnapshots, createdHead: created };
        }
      }

      return { status: 'needs-remerge', latestSnapshots: postSnapshots, createdHead: created };
    };

    // Pass loop (at most 2 passes to converge a simultaneous upload fork cleanly)
    let knownUploadedHead = null;
    for (let pass = 0; pass < 2; pass += 1) {
      if (pass > 0) {
        snapshots = mergeKnownSnapshotIntoList(await driveClient.listSnapshots(accessToken), knownUploadedHead);
        activeHeads = findActiveHeads(snapshots);
        localState = await readFullLocalState(factory);
        localHashes = await computeStateHashes(localState);
      }

      // Case 1: Empty Drive -> upload local snapshot
      if (activeHeads.length === 0) {
        const up = await uploadWithConvergence([]);
        if (up.status === 'synced') {
          await persistSyncState(up.finalHeadId, localHashes);
          const pruned = await pruneBestEffort(up.latestSnapshots);
          return { status: 'synced', headId: up.finalHeadId, uploaded, appliedRemote, restored, pruned };
        }
        knownUploadedHead = up.createdHead;
        continue;
      }

      // Case 2: Brand-new / completely empty local device with existing remote head(s)
      if (!syncState.lastSyncedHeadId && isStateEmpty(localState) && activeHeads.length === 1) {
        try {
          const remote = await downloadAndParseSnapshot(driveClient, accessToken, activeHeads[0].id, {
            passphrase,
            keyHandle,
          });
          if (remote.envelopeHeader && passphrase) {
            unlockedHeader = remote.envelopeHeader;
          }
          await replaceLocalStateAtomically(remote.state, factory);
          appliedRemote = true;
          restored = true;
          await persistSyncState(activeHeads[0].id, remote.hashes);
          const pruned = await pruneBestEffort(snapshots);
          return {
            status: 'synced',
            headId: activeHeads[0].id,
            uploaded: false,
            appliedRemote,
            restored,
            pruned,
            unlockedHeader,
          };
        } catch (err) {
          if (err instanceof BackupError && err.code === 'PASSPHRASE_REQUIRED') {
            return { status: 'passphrase-required', headId: activeHeads[0].id };
          }
          if (err instanceof BackupError && err.code === 'INVALID_PASSPHRASE') {
            return { status: 'invalid-passphrase', headId: activeHeads[0].id };
          }
          throw err;
        }
      }

      // Case 3: Single remote head matching our lastSyncedHeadId -> push only if local changed
      if (activeHeads.length === 1 && activeHeads[0].id === syncState.lastSyncedHeadId) {
        const summary = await getUnsyncedSummary(factory);
        if (!summary.hasChanges && !forceUpload) {
          await persistSyncState(activeHeads[0].id, localHashes);
          const pruned = await pruneBestEffort(snapshots);
          return { status: 'synced', headId: activeHeads[0].id, uploaded: false, appliedRemote: false, restored: false, pruned };
        }
        const up = await uploadWithConvergence([activeHeads[0].id]);
        if (up.status === 'synced') {
          await persistSyncState(up.finalHeadId, localHashes);
          const pruned = await pruneBestEffort(up.latestSnapshots);
          return { status: 'synced', headId: up.finalHeadId, uploaded, appliedRemote, restored, pruned };
        }
        knownUploadedHead = up.createdHead;
        continue;
      }

      // Case 4: Pull & 3-way merge remote head(s) into local state
      const snapshotsById = new Map(snapshots.map((s) => [s.id, s]));
      const headsToMerge = activeHeads.filter((h) => h.id !== knownUploadedHead?.id);

      let workingState = localState;
      let workingHashes = localHashes;
      let anyLocalChanged = false;
      let anyNeedsUpload = activeHeads.length > 1 || forceUpload;
      const allConflicts = [];

      for (const remoteHead of headsToMerge) {
        let remote;
        try {
          remote = await downloadAndParseSnapshot(driveClient, accessToken, remoteHead.id, {
            passphrase,
            keyHandle,
          });
          if (remote.envelopeHeader && passphrase) {
            unlockedHeader = remote.envelopeHeader;
          }
        } catch (err) {
          if (err instanceof BackupError && err.code === 'PASSPHRASE_REQUIRED') {
            return { status: 'passphrase-required', headId: remoteHead.id };
          }
          if (err instanceof BackupError && err.code === 'INVALID_PASSPHRASE') {
            return { status: 'invalid-passphrase', headId: remoteHead.id };
          }
          throw err;
        }

        // Resolve exact 3-way merge base via DAG ancestry / LCA
        let baseHashes = null;
        if (syncState.lastSyncedHeadId) {
          if (isAncestor(snapshotsById, syncState.lastSyncedHeadId, remoteHead.id)) {
            baseHashes = syncState.syncedBaseline ?? null;
          } else {
            const lcaId = findLowestCommonAncestor(snapshotsById, syncState.lastSyncedHeadId, remoteHead.id);
            if (lcaId === syncState.lastSyncedHeadId) {
              baseHashes = syncState.syncedBaseline ?? null;
            } else if (lcaId) {
              try {
                const lca = await downloadAndParseSnapshot(driveClient, accessToken, lcaId, {
                  passphrase,
                  keyHandle,
                });
                baseHashes = lca.hashes;
              } catch {
                // Pruned or unreadable ancestor -> fall back to conservative 2-way diff
                baseHashes = null;
              }
            }
          }
        }

        const diff = diffAndMergeStates({
          baseHashes,
          localState: workingState,
          localHashes: workingHashes,
          remoteState: remote.state,
          remoteHashes: remote.hashes,
        });

        if (diff.conflicts.length > 0) {
          if (!resolutions) {
            allConflicts.push(...diff.conflicts);
            continue;
          }
          const applied = applyConflictResolutions(diff, resolutions);
          if (applied.unresolved.length > 0) {
            allConflicts.push(...applied.unresolved);
            continue;
          }
          workingState = applied.merged;
          workingHashes = await computeStateHashes(workingState);
          anyLocalChanged = anyLocalChanged || applied.changedLocal;
          anyNeedsUpload = anyNeedsUpload || applied.needsUpload;
        } else {
          workingState = diff.merged;
          workingHashes = await computeStateHashes(workingState);
          anyLocalChanged = anyLocalChanged || diff.changedLocal;
          anyNeedsUpload = anyNeedsUpload || diff.needsUpload;
        }
      }

      if (allConflicts.length > 0) {
        return {
          status: 'conflict',
          conflicts: allConflicts,
          activeHeadIds: activeHeads.map((h) => h.id),
        };
      }

      if (anyLocalChanged) {
        await replaceLocalStateAtomically(workingState, factory);
        appliedRemote = true;
      }

      if (!anyNeedsUpload && activeHeads.length === 1) {
        await persistSyncState(activeHeads[0].id, workingHashes);
        const pruned = await pruneBestEffort(snapshots);
        return { status: 'synced', headId: activeHeads[0].id, uploaded, appliedRemote, restored, pruned, unlockedHeader };
      }

      const up = await uploadWithConvergence(activeHeads.map((h) => h.id));
      if (up.status === 'synced') {
        await persistSyncState(up.finalHeadId, workingHashes);
        const pruned = await pruneBestEffort(up.latestSnapshots);
        return { status: 'synced', headId: up.finalHeadId, uploaded, appliedRemote, restored, pruned, unlockedHeader };
      }
      knownUploadedHead = up.createdHead;
    }

    // If still diverged after 2 passes (extreme burst), safely keep latest local state and let next sync converge.
    const latestSnaps = mergeKnownSnapshotIntoList(await driveClient.listSnapshots(accessToken), knownUploadedHead);
    const finalHeadId = knownUploadedHead?.id || findActiveHeads(latestSnaps)[0]?.id || syncState.lastSyncedHeadId || null;
    return { status: 'synced', headId: finalHeadId, uploaded, appliedRemote, restored, pruned: 0 };
  });
}
