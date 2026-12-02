import { afterEach, expect, test, vi } from 'vitest';
import { flushPendingPwaReload, initPwaUpdates, setPwaReloadGuard } from './pwa';

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn(),
}));

function createFakeSW(initialController = null) {
  const listeners = new Map();
  return {
    controller: initialController,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

function createFakeDoc(initialState = 'visible') {
  const listeners = new Map();
  return {
    visibilityState: initialState,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
  };
}

afterEach(() => {
  setPwaReloadGuard(() => false);
});

test('does not reload on first-ever SW install, but reloads when replacing an existing controller', () => {
  const sw = createFakeSW(null);
  const reload = vi.fn();
  const cleanup = initPwaUpdates({ register: vi.fn(), sw, doc: createFakeDoc(), reload, intervalMs: 0 });

  // First install: no previous controller -> should NOT reload.
  sw.dispatch('controllerchange');
  expect(reload).not.toHaveBeenCalled();

  // Subsequent update: replaces active controller -> reloads once.
  sw.dispatch('controllerchange');
  expect(reload).toHaveBeenCalledTimes(1);

  sw.dispatch('controllerchange');
  expect(reload).toHaveBeenCalledTimes(1);
  cleanup();
});

test('defers reload while guard is active (e.g. Emergency Mode or dirty form) and flushes once safe', () => {
  const sw = createFakeSW({});
  const reload = vi.fn();
  let busy = true;
  setPwaReloadGuard(() => busy);

  const cleanup = initPwaUpdates({ register: vi.fn(), sw, doc: createFakeDoc(), reload, intervalMs: 0 });

  sw.dispatch('controllerchange');
  expect(reload).not.toHaveBeenCalled();
  expect(flushPendingPwaReload(reload)).toBe(false);
  expect(reload).not.toHaveBeenCalled();

  busy = false;
  expect(flushPendingPwaReload(reload)).toBe(true);
  expect(reload).toHaveBeenCalledTimes(1);
  // One-shot: subsequent flush does nothing.
  expect(flushPendingPwaReload(reload)).toBe(false);
  cleanup();
});

test('checks registration.update() on registration and when returning to visible tab', () => {
  const sw = createFakeSW({});
  const doc = createFakeDoc('hidden');
  const update = vi.fn(async () => {});
  const register = vi.fn(({ onRegisteredSW }) => {
    onRegisteredSW('/sw.js', { update });
  });

  const cleanup = initPwaUpdates({ register, sw, doc, reload: vi.fn(), intervalMs: 0 });
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ immediate: true }));
  expect(update).toHaveBeenCalledTimes(1);

  doc.visibilityState = 'visible';
  doc.dispatch('visibilitychange');
  expect(update).toHaveBeenCalledTimes(2);

  doc.visibilityState = 'hidden';
  doc.dispatch('visibilitychange');
  expect(update).toHaveBeenCalledTimes(2);
  cleanup();
});
