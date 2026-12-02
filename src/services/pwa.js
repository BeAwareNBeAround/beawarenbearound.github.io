import { registerSW } from 'virtual:pwa-register';

const UPDATE_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

// Optional guard callback set by AppRoutes so an incoming SW update never
// interrupts Emergency Mode or unsaved diary form edits.
let deferReloadCheck = () => false;
let pendingReload = false;

export function setPwaReloadGuard(shouldDefer) {
  deferReloadCheck = typeof shouldDefer === 'function' ? shouldDefer : () => false;
}

export function flushPendingPwaReload(reload = () => window.location.reload()) {
  if (!pendingReload) return false;
  if (deferReloadCheck()) return false;
  pendingReload = false;
  reload();
  return true;
}

export function initPwaUpdates({
  register = registerSW,
  sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined,
  doc = typeof document !== 'undefined' ? document : undefined,
  reload = () => window.location.reload(),
  intervalMs = UPDATE_INTERVAL_MS,
} = {}) {
  if (!sw) return () => {};

  // Only reload when an EXISTING controller is replaced (never on first-ever
  // SW install, which would cause an unnecessary reload on first visit).
  let hadController = Boolean(sw.controller);
  let reloaded = false;
  let timerId = null;
  let visibilityHandler = null;
  let activeRegistration = null;

  function checkForUpdate() {
    if (!activeRegistration) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    Promise.resolve(activeRegistration.update()).catch(() => {});
  }

  function handleControllerChange() {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloaded) return;
    if (deferReloadCheck()) {
      pendingReload = true;
      return;
    }
    reloaded = true;
    reload();
  }

  sw.addEventListener('controllerchange', handleControllerChange);

  register({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      activeRegistration = registration;
      // Check for updates immediately, when returning to the tab, and periodically.
      checkForUpdate();
      if (doc) {
        visibilityHandler = () => {
          if (doc.visibilityState === 'visible') checkForUpdate();
        };
        doc.addEventListener('visibilitychange', visibilityHandler);
      }
      if (intervalMs > 0) {
        timerId = setInterval(checkForUpdate, intervalMs);
      }
    },
  });

  return () => {
    sw.removeEventListener('controllerchange', handleControllerChange);
    if (doc && visibilityHandler) doc.removeEventListener('visibilitychange', visibilityHandler);
    if (timerId !== null) clearInterval(timerId);
    pendingReload = false;
  };
}
