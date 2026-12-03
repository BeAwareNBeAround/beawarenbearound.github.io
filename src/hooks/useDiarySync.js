import { useSyncExternalStore } from 'react';
import { diarySyncCoordinator } from '../services/diarySyncCoordinator';

export function useDiarySync(coordinator = diarySyncCoordinator) {
  const state = useSyncExternalStore(
    (onStoreChange) => coordinator.subscribe(onStoreChange),
    () => coordinator.getState(),
    () => coordinator.getState(),
  );

  return {
    ...state,
    connectAndSync: () => coordinator.connectAndSync(),
    syncNow: (opts) => coordinator.syncNow(opts),
    resolveConflictsAndSync: (resolutions) => coordinator.resolveConflictsAndSync(resolutions),
    unlockWithPassphrase: (passphrase) => coordinator.unlockWithPassphrase(passphrase),
    setupPassphrase: (passphrase, opts) => coordinator.setupPassphrase(passphrase, opts),
    disablePassphrase: () => coordinator.disablePassphrase(),
    disconnect: () => coordinator.disconnect(),
  };
}
