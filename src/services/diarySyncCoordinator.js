// App-level offline/online Google Drive sync coordinator (PLAN25 M34-001).
// Tracks durable unsynced counts from IndexedDB, auto-syncs silently while Google's
// 1-hour access token is active (on debounced edits, `online`, `visibilitychange`, mount),
// never opens blocked OAuth popups outside user taps, and notifies the PWA reload guard
// while a transfer is in flight.
import {
  base64ToBytes,
  clearEncryptionKeyHandle,
  createEncryptionKeyHandle,
  loadEncryptionKeyHandle,
  saveEncryptionKeyHandle,
} from './diaryCrypto';
import {
  deleteSyncMeta,
  getSyncMeta,
  setSyncMeta,
  subscribeDiaryChanges,
} from './diaryDb';
import {
  SYNC_STATE_META_KEY,
  getUnsyncedSummary,
  runDiarySync,
} from './diarySyncEngine';
import { GoogleAuthError, googleAuth } from './googleAuth';
import { DriveApiError, googleDriveClient } from './googleDriveClient';
import { getInstallId } from './install';

export const DEFAULT_SYNC_DEBOUNCE_MS = 5000;

function defaultIsOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export function createDiarySyncCoordinator({
  auth = googleAuth,
  driveClient = googleDriveClient,
  deviceIdProvider = () => getInstallId(),
  factory,
  debounceMs = DEFAULT_SYNC_DEBOUNCE_MS,
  jitterMs,
  isOnline = defaultIsOnline,
  onSyncInFlightChange,
} = {}) {
  let state = {
    configured: auth.isConfigured(),
    initialized: false,
    connected: false,
    status: 'idle',
    lastSyncedAt: null,
    unsyncedCount: 0,
    encryptionEnabled: false,
    pendingConflicts: [],
    remoteChangeSeq: 0,
    errorCode: null,
    errorMessage: '',
  };

  const listeners = new Set();
  let syncInFlight = false;
  let debounceTimer = null;
  let activeCleanup = null;

  function emit(patch) {
    const next = { ...state, ...patch };
    state = next;
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  function setInFlight(flag) {
    if (syncInFlight === flag) return;
    syncInFlight = flag;
    onSyncInFlightChange?.(flag);
  }

  function getState() {
    return state;
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function isSyncInFlight() {
    return syncInFlight;
  }

  async function refreshStateFromStorage() {
    const configured = auth.isConfigured();
    try {
      const [syncMeta, keyHandle, unsynced] = await Promise.all([
        getSyncMeta(SYNC_STATE_META_KEY, factory),
        loadEncryptionKeyHandle(factory),
        getUnsyncedSummary(factory),
      ]);
      const connected = Boolean(syncMeta?.connected);
      const encryptionEnabled = Boolean(keyHandle?.key);
      let nextStatus = state.status;

      if (!connected) {
        nextStatus = 'idle';
      } else if (state.pendingConflicts.length > 0) {
        nextStatus = 'conflict';
      } else if (state.status === 'passphrase-required') {
        nextStatus = 'passphrase-required';
      } else if (!isOnline()) {
        nextStatus = 'offline';
      } else if (unsynced.total > 0 && !auth.getCachedToken()) {
        nextStatus = 'pending-auth';
      } else if (unsynced.total === 0 && syncMeta?.lastSyncedAt) {
        nextStatus = 'synced';
      }

      emit({
        configured,
        initialized: true,
        connected,
        lastSyncedAt: syncMeta?.lastSyncedAt ?? null,
        unsyncedCount: unsynced.total,
        encryptionEnabled,
        status: nextStatus,
      });
    } catch {
      emit({ configured, initialized: true });
    }
  }

  async function executeSync({
    accessToken,
    resolutions = null,
    passphrase = '',
    forceUpload = false,
  }) {
    if (syncInFlight) return { status: 'busy' };
    clearTimeout(debounceTimer);
    debounceTimer = null;

    setInFlight(true);
    emit({ status: 'syncing', errorCode: null, errorMessage: '' });

    try {
      const keyHandle = await loadEncryptionKeyHandle(factory);
      const result = await runDiarySync({
        driveClient,
        accessToken,
        keyHandle,
        passphrase,
        resolutions,
        deviceId: deviceIdProvider(),
        factory,
        forceUpload,
        ...(typeof jitterMs === 'number' ? { jitterMs } : {}),
      });

      if (result.status === 'conflict') {
        emit({
          connected: true,
          status: 'conflict',
          pendingConflicts: result.conflicts,
        });
        return result;
      }

      if (result.status === 'passphrase-required' || result.status === 'invalid-passphrase') {
        emit({
          connected: true,
          status: 'passphrase-required',
          errorCode: result.status === 'invalid-passphrase' ? 'INVALID_PASSPHRASE' : null,
        });
        return result;
      }

      // If unlocked with a passphrase for the first time on this device, cache non-extractable CryptoKey
      if (passphrase && result.unlockedHeader) {
        const handle = await createEncryptionKeyHandle(passphrase, {
          saltBytes: base64ToBytes(result.unlockedHeader.salt),
          iterations: result.unlockedHeader.iterations,
        });
        await saveEncryptionKeyHandle(handle, factory);
      }

      const [syncMeta, latestKeyHandle, unsynced] = await Promise.all([
        getSyncMeta(SYNC_STATE_META_KEY, factory),
        loadEncryptionKeyHandle(factory),
        getUnsyncedSummary(factory),
      ]);

      emit({
        connected: true,
        status: unsynced.total > 0 ? 'pending-auth' : 'synced',
        lastSyncedAt: syncMeta?.lastSyncedAt ?? new Date().toISOString(),
        unsyncedCount: unsynced.total,
        encryptionEnabled: Boolean(latestKeyHandle?.key),
        pendingConflicts: [],
        remoteChangeSeq: result.appliedRemote ? state.remoteChangeSeq + 1 : state.remoteChangeSeq,
        errorCode: null,
        errorMessage: '',
      });
      return result;
    } catch (err) {
      if (err instanceof DriveApiError && err.code === 'TOKEN_EXPIRED') {
        auth.clearCachedToken();
        emit({
          status: 'pending-auth',
          errorCode: 'TOKEN_EXPIRED',
          errorMessage: err.message,
        });
        return { status: 'pending-auth', error: err };
      }
      if (!isOnline() || (err instanceof DriveApiError && err.code === 'NETWORK_ERROR')) {
        emit({
          status: 'offline',
          errorCode: 'NETWORK_ERROR',
          errorMessage: err?.message || 'Offline',
        });
        return { status: 'offline', error: err };
      }
      emit({
        status: 'error',
        errorCode: err?.code || 'SYNC_ERROR',
        errorMessage: err?.message || 'Sync failed',
      });
      return { status: 'error', error: err };
    } finally {
      setInFlight(false);
    }
  }

  async function maybeBackgroundSync() {
    if (!state.connected || syncInFlight) return;
    if (state.pendingConflicts.length > 0 || state.status === 'passphrase-required') return;

    await refreshStateFromStorage();
    if (!state.connected) return;
    if (!isOnline()) {
      emit({ status: 'offline' });
      return;
    }

    const token = auth.getCachedToken();
    if (!token) {
      if (state.unsyncedCount > 0) {
        emit({ status: 'pending-auth' });
      }
      return;
    }

    await executeSync({ accessToken: token.accessToken });
  }

  function scheduleDebouncedAutoSync() {
    if (!state.connected) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      maybeBackgroundSync();
    }, debounceMs);
  }

  async function ensureInteractiveToken(prompt = '') {
    const cached = auth.getCachedToken();
    if (cached?.accessToken) return cached.accessToken;
    const fresh = await auth.requestAccessToken({ prompt });
    return fresh.accessToken;
  }

  async function connectAndSync() {
    if (!auth.isConfigured()) {
      emit({ status: 'error', errorCode: 'NOT_CONFIGURED' });
      return { status: 'error', code: 'NOT_CONFIGURED' };
    }
    try {
      const token = await auth.requestAccessToken({ prompt: 'select_account' });
      const existingMeta = (await getSyncMeta(SYNC_STATE_META_KEY, factory)) ?? {};
      await setSyncMeta(SYNC_STATE_META_KEY, { ...existingMeta, connected: true }, factory);
      emit({ connected: true, errorCode: null, errorMessage: '' });
      return await executeSync({ accessToken: token.accessToken });
    } catch (err) {
      if (err instanceof GoogleAuthError && err.code === 'USER_CANCELLED') {
        return { status: 'cancelled' };
      }
      const nextStatus = err instanceof GoogleAuthError && err.code === 'OFFLINE' ? 'offline' : 'error';
      emit({
        status: nextStatus,
        errorCode: err?.code || 'AUTH_ERROR',
        errorMessage: err?.message || 'Google sign-in failed',
      });
      return { status: nextStatus, error: err };
    }
  }

  async function syncNow({ forceUpload = false } = {}) {
    if (!state.connected) return connectAndSync();
    if (!isOnline()) {
      emit({ status: 'offline' });
      return { status: 'offline' };
    }
    try {
      const accessToken = await ensureInteractiveToken('');
      return await executeSync({ accessToken, forceUpload });
    } catch (err) {
      if (err instanceof GoogleAuthError && err.code === 'USER_CANCELLED') {
        return { status: 'cancelled' };
      }
      emit({
        status: 'error',
        errorCode: err?.code || 'AUTH_ERROR',
        errorMessage: err?.message || 'Google sign-in failed',
      });
      return { status: 'error', error: err };
    }
  }

  async function resolveConflictsAndSync(resolutions) {
    if (!isOnline()) {
      emit({ status: 'offline' });
      return { status: 'offline' };
    }
    try {
      const accessToken = await ensureInteractiveToken('');
      return await executeSync({ accessToken, resolutions });
    } catch (err) {
      emit({
        status: 'error',
        errorCode: err?.code || 'AUTH_ERROR',
        errorMessage: err?.message || 'Could not resolve sync conflict',
      });
      return { status: 'error', error: err };
    }
  }

  async function unlockWithPassphrase(passphrase) {
    if (!isOnline()) {
      emit({ status: 'offline' });
      return { status: 'offline' };
    }
    try {
      const accessToken = await ensureInteractiveToken('');
      return await executeSync({ accessToken, passphrase });
    } catch (err) {
      emit({
        status: 'error',
        errorCode: err?.code || 'AUTH_ERROR',
        errorMessage: err?.message || 'Could not unlock backup',
      });
      return { status: 'error', error: err };
    }
  }

  async function setupPassphrase(passphrase, { iterations } = {}) {
    const handle = await createEncryptionKeyHandle(passphrase, iterations ? { iterations } : {});
    await saveEncryptionKeyHandle(handle, factory);
    emit({ encryptionEnabled: true });
    if (state.connected && isOnline()) {
      return syncNow({ forceUpload: true });
    }
    return { status: 'saved' };
  }

  async function disablePassphrase() {
    await clearEncryptionKeyHandle(factory);
    emit({ encryptionEnabled: false });
    if (state.connected && isOnline()) {
      return syncNow({ forceUpload: true });
    }
    return { status: 'disabled' };
  }

  async function disconnect() {
    clearTimeout(debounceTimer);
    debounceTimer = null;
    await auth.revokeAndDisconnect();
    await deleteSyncMeta(SYNC_STATE_META_KEY, factory);
    emit({
      connected: false,
      status: 'idle',
      lastSyncedAt: null,
      unsyncedCount: 0,
      pendingConflicts: [],
      errorCode: null,
      errorMessage: '',
    });
  }

  function start() {
    if (activeCleanup) return activeCleanup;
    if (!auth.isConfigured()) {
      return () => {};
    }

    let running = true;

    const unsubChanges = subscribeDiaryChanges((detail) => {
      if (!running || detail?.action === 'sync') return;
      refreshStateFromStorage().then(() => {
        if (running) scheduleDebouncedAutoSync();
      });
    });

    const handleOnline = () => {
      if (running) maybeBackgroundSync();
    };
    const handleOffline = () => {
      if (running && state.connected) {
        emit({ status: 'offline' });
      }
    };
    const handleVisibility = () => {
      if (running && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        maybeBackgroundSync();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    refreshStateFromStorage().then(() => {
      if (running) maybeBackgroundSync();
    });

    activeCleanup = () => {
      running = false;
      clearTimeout(debounceTimer);
      debounceTimer = null;
      unsubChanges();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      activeCleanup = null;
    };
    return activeCleanup;
  }

  return {
    getState,
    subscribe,
    isSyncInFlight,
    start,
    refreshStateFromStorage,
    maybeBackgroundSync,
    connectAndSync,
    syncNow,
    resolveConflictsAndSync,
    unlockWithPassphrase,
    setupPassphrase,
    disablePassphrase,
    disconnect,
  };
}

export const diarySyncCoordinator = createDiarySyncCoordinator();
