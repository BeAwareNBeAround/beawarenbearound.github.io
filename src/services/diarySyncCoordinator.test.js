import { Blob as NodeBlob } from 'node:buffer';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addEntry } from './diaryEntries';
import { createDiarySyncCoordinator } from './diarySyncCoordinator';

function createFakeDrive() {
  let seq = 0;
  const files = new Map();
  return {
    files,
    async listSnapshots() {
      return [...files.values()].map((f) => ({ ...f.meta, parentIds: [...f.meta.parentIds] }));
    },
    async uploadSnapshot(_tok, { bytes, filename, parentIds = [], deviceId = '', encrypted = false, schema = 'v0.2', exportedAt }) {
      seq += 1;
      const id = `f_${seq}`;
      const now = new Date().toISOString();
      const meta = {
        id,
        name: filename,
        size: bytes.byteLength,
        createdTime: now,
        modifiedTime: now,
        parentIds: [...parentIds],
        deviceId,
        encrypted,
        schema,
        exportedAt: exportedAt || now,
      };
      files.set(id, { meta, bytes: new Uint8Array(bytes) });
      return meta;
    },
    async downloadSnapshot(_tok, id) {
      return new Uint8Array(files.get(id).bytes);
    },
    async deleteSnapshot(_tok, id) {
      return files.delete(id);
    },
  };
}

function createFakeAuth({ token = { accessToken: 'tok-1', expiresAt: Date.now() + 3600_000 } } = {}) {
  let cached = token;
  return {
    isConfigured: () => true,
    getCachedToken: () => cached,
    clearCachedToken: () => { cached = null; },
    setCachedToken: (next) => { cached = next; },
    requestAccessToken: vi.fn(async () => {
      cached = { accessToken: 'tok-fresh', expiresAt: Date.now() + 3600_000 };
      return cached;
    }),
    revokeAndDisconnect: vi.fn(async () => { cached = null; }),
  };
}

describe('diarySyncCoordinator (PLAN25 M34-001)', () => {
  beforeEach(() => {
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal('Blob', NodeBlob);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks offline edits durably and auto-syncs on window online while Google token is valid', async () => {
    const factory = new IDBFactory();
    const drive = createFakeDrive();
    const auth = createFakeAuth();
    let online = true;
    const inFlightStates = [];

    const coord = createDiarySyncCoordinator({
      auth,
      driveClient: drive,
      deviceIdProvider: () => 'dev-1',
      factory,
      debounceMs: 10,
      jitterMs: 0,
      isOnline: () => online,
      onSyncInFlightChange: (flag) => inFlightStates.push(flag),
    });

    const stop = coord.start();
    try {
      await coord.connectAndSync();
      expect(coord.getState().status).toBe('synced');
      expect(inFlightStates).toContain(true);
      expect(inFlightStates.at(-1)).toBe(false);

      // Go offline and add an entry
      online = false;
      window.dispatchEvent(new Event('offline'));
      expect(coord.getState().status).toBe('offline');

      await addEntry({ type: 'seizure', time: '2026-12-03T10:00', data: { notes: 'offline edit' } }, factory);
      await new Promise((r) => setTimeout(r, 30));
      expect(coord.getState().unsyncedCount).toBe(1);
      expect(coord.getState().status).toBe('offline');

      // Back online with valid token -> auto-syncs without calling requestAccessToken again
      online = true;
      window.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 50));

      expect(coord.getState().status).toBe('synced');
      expect(coord.getState().unsyncedCount).toBe(0);
      expect(auth.requestAccessToken).toHaveBeenCalledTimes(1); // only the initial connect
      expect(drive.files.size).toBe(2);
    } finally {
      stop();
    }
  });

  it('transitions to pending-auth without opening a popup when token expired, then syncs on 1-tap syncNow', async () => {
    const factory = new IDBFactory();
    const drive = createFakeDrive();
    const auth = createFakeAuth();
    const coord = createDiarySyncCoordinator({
      auth,
      driveClient: drive,
      deviceIdProvider: () => 'dev-1',
      factory,
      debounceMs: 10,
      jitterMs: 0,
      isOnline: () => true,
    });

    const stop = coord.start();
    try {
      await coord.connectAndSync();
      expect(auth.requestAccessToken).toHaveBeenCalledTimes(1);

      // Simulate 1-hour token expiration
      auth.setCachedToken(null);
      await addEntry({ type: 'headache', time: '2026-12-03T11:00', data: { notes: 'next day edit' } }, factory);
      await new Promise((r) => setTimeout(r, 40));

      // Must NOT open popup automatically; enters pending-auth with unsyncedCount = 1
      expect(auth.requestAccessToken).toHaveBeenCalledTimes(1);
      expect(coord.getState().status).toBe('pending-auth');
      expect(coord.getState().unsyncedCount).toBe(1);

      // User taps Sync now -> refreshes token and syncs
      await coord.syncNow();
      expect(auth.requestAccessToken).toHaveBeenCalledTimes(2);
      expect(coord.getState().status).toBe('synced');
      expect(coord.getState().unsyncedCount).toBe(0);
    } finally {
      stop();
    }
  });
});
