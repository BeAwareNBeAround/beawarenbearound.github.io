import { useCallback, useEffect, useRef, useState } from 'react';

const ALERT_THRESHOLD_SECONDS = 300;
const TICK_INTERVAL_MS = 500;

export function useSeizureTimer() {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isRunning, setIsRunning] = useState(false);

  const startTimestampRef = useRef(null);
  const accumulatedMsRef = useRef(0);
  const intervalRef = useRef(null);
  const isRunningRef = useRef(false);
  const wakeLockRef = useRef(null);

  const computeElapsedSeconds = useCallback(() => {
    const totalMs = isRunningRef.current && startTimestampRef.current !== null
      ? accumulatedMsRef.current + (Date.now() - startTimestampRef.current)
      : accumulatedMsRef.current;
    return Math.max(0, Math.floor(totalMs / 1000));
  }, []);

  const syncElapsed = useCallback(() => {
    setElapsedSeconds(computeElapsedSeconds());
  }, [computeElapsedSeconds]);

  const requestWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.wakeLock?.request) return;
    if (wakeLockRef.current) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (wakeLockRef.current === sentinel) {
          wakeLockRef.current = null;
        }
      });
    } catch {
      // Wake Lock is best-effort; ignore unsupported/background rejections.
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    wakeLockRef.current = null;
    if (!sentinel) return;
    try {
      await sentinel.release();
    } catch {
      // Ignore already-released sentinel errors.
    }
  }, []);

  const stopTick = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    if (isRunningRef.current) return;
    isRunningRef.current = true;
    startTimestampRef.current = Date.now();
    setIsRunning(true);
    syncElapsed();
    stopTick();
    intervalRef.current = setInterval(syncElapsed, TICK_INTERVAL_MS);
    requestWakeLock();
  }, [requestWakeLock, stopTick, syncElapsed]);

  const pause = useCallback(() => {
    if (!isRunningRef.current) return;
    if (startTimestampRef.current !== null) {
      accumulatedMsRef.current += Date.now() - startTimestampRef.current;
      startTimestampRef.current = null;
    }
    stopTick();
    isRunningRef.current = false;
    setIsRunning(false);
    syncElapsed();
    releaseWakeLock();
  }, [releaseWakeLock, stopTick, syncElapsed]);

  const toggle = useCallback(() => {
    if (isRunningRef.current) {
      pause();
    } else {
      start();
    }
  }, [pause, start]);

  const reset = useCallback(() => {
    stopTick();
    startTimestampRef.current = null;
    accumulatedMsRef.current = 0;
    isRunningRef.current = false;
    setIsRunning(false);
    setElapsedSeconds(0);
    releaseWakeLock();
  }, [releaseWakeLock, stopTick]);

  const startIfIdle = useCallback(() => {
    if (!isRunningRef.current && accumulatedMsRef.current === 0) {
      start();
    }
  }, [start]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) return;
      syncElapsed();
      if (isRunningRef.current) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [requestWakeLock, syncElapsed]);

  useEffect(() => () => {
    stopTick();
    releaseWakeLock();
  }, [releaseWakeLock, stopTick]);

  return {
    elapsedSeconds,
    isRunning,
    isOver5Min: elapsedSeconds >= ALERT_THRESHOLD_SECONDS,
    start,
    pause,
    toggle,
    reset,
    startIfIdle,
  };
}
