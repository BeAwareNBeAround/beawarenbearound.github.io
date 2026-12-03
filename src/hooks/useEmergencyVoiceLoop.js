import { useCallback, useEffect, useRef, useState } from 'react';
import {
  canLookupCachedAudio,
  getActionAudioSource,
  getCachedAudioBlobUrl,
  isRecoverableMediaError,
} from '../services/audio';

const TRACK_IDS = [1, 2, 3, 4];
const DEFAULT_GAP_MS = 3800;
const DEFAULT_ALERT_GAP_MS = 4000;

const resolveSource = (source) => new URL(source, document.baseURI).href;

export function useEmergencyVoiceLoop({
  locale,
  isOver5Min = false,
  gapMs = DEFAULT_GAP_MS,
  alertGapMs = DEFAULT_ALERT_GAP_MS,
}) {
  const [isLooping, setIsLooping] = useState(false);
  const [activeStepId, setActiveStepId] = useState(null);
  const [phase, setPhase] = useState('idle');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(NaN);

  const audioRef = useRef(null);
  const listenersRef = useRef([]);
  const loadTokenRef = useRef(0);
  const fallbackTokenRef = useRef(-1);
  const expectedSrcRef = useRef(null);
  const isLoopingRef = useRef(false);
  const phaseRef = useRef('idle');
  const activeStepIdRef = useRef(null);
  const nextStepIdRef = useRef(1);
  const gapTimerRef = useRef(null);
  const suspendedLoopRef = useRef(false);
  const localeRef = useRef(locale);
  const isOver5MinRef = useRef(isOver5Min);
  const gapMsRef = useRef(gapMs);
  const alertGapMsRef = useRef(alertGapMs);
  const playNextInLoopRef = useRef(null);

  const applyPhase = useCallback((nextPhase) => {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }, []);

  const clearGapTimer = useCallback(() => {
    if (gapTimerRef.current !== null) {
      clearTimeout(gapTimerRef.current);
      gapTimerRef.current = null;
    }
  }, []);

  const getAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const audio = new window.Audio();
    const isCurrentSource = () => {
      const expected = expectedSrcRef.current;
      return Boolean(expected) && resolveSource(audio.src) === resolveSource(expected);
    };
    const listeners = [
      ['timeupdate', () => {
        if (!isCurrentSource()) return;
        setCurrentTime(audio.currentTime);
      }],
      ['durationchange', () => {
        if (!isCurrentSource()) return;
        const mediaDuration = audio.duration;
        setDuration(Number.isFinite(mediaDuration) && mediaDuration > 0 ? mediaDuration : NaN);
      }],
      ['ended', () => {
        if (!isCurrentSource()) return;
        if (!isLoopingRef.current) {
          applyPhase('idle');
          return;
        }
        clearGapTimer();
        const delay = isOver5MinRef.current ? alertGapMsRef.current : gapMsRef.current;
        gapTimerRef.current = setTimeout(() => {
          gapTimerRef.current = null;
          playNextInLoopRef.current?.();
        }, delay);
      }],
      ['error', () => {
        if (!isCurrentSource()) return;
        const token = loadTokenRef.current;
        const failedSource = expectedSrcRef.current;
        if (
          failedSource
          && !failedSource.startsWith('blob:')
          && fallbackTokenRef.current !== token
          && canLookupCachedAudio()
          && isRecoverableMediaError(audio)
        ) {
          fallbackTokenRef.current = token;
          getCachedAudioBlobUrl(failedSource).then((blobUrl) => {
            if (loadTokenRef.current !== token) return;
            if (!blobUrl) {
              applyPhase('idle');
              return;
            }
            expectedSrcRef.current = blobUrl;
            audio.currentTime = 0;
            audio.src = blobUrl;
            audio.play().catch(() => {});
          });
          return;
        }
        applyPhase('idle');
      }],
    ];
    for (const [eventType, handler] of listeners) audio.addEventListener(eventType, handler);
    listenersRef.current = listeners;
    audioRef.current = audio;
    return audio;
  }, [applyPhase, clearGapTimer]);

  const playTrack = useCallback((stepId) => {
    const source = getActionAudioSource(stepId, localeRef.current);
    if (!source) return;
    clearGapTimer();
    const audio = getAudio();
    loadTokenRef.current += 1;
    audio.pause();
    expectedSrcRef.current = source;
    activeStepIdRef.current = stepId;
    setActiveStepId(stepId);
    setCurrentTime(0);
    setDuration(NaN);
    applyPhase('playing');
    audio.currentTime = 0;
    audio.src = source;
    audio.play().catch(() => {});
  }, [applyPhase, clearGapTimer, getAudio]);

  const playNextInLoop = useCallback(() => {
    clearGapTimer();
    if (!isLoopingRef.current) return;
    if (isOver5MinRef.current) {
      nextStepIdRef.current = 4;
      playTrack(4);
      return;
    }
    const stepId = TRACK_IDS.includes(nextStepIdRef.current) ? nextStepIdRef.current : 1;
    nextStepIdRef.current = (stepId % TRACK_IDS.length) + 1;
    playTrack(stepId);
  }, [clearGapTimer, playTrack]);

  useEffect(() => {
    playNextInLoopRef.current = playNextInLoop;
    isOver5MinRef.current = isOver5Min;
    gapMsRef.current = gapMs;
    alertGapMsRef.current = alertGapMs;
  });

  const startLoop = useCallback((fromStepId = null) => {
    isLoopingRef.current = true;
    suspendedLoopRef.current = false;
    setIsLooping(true);
    if (TRACK_IDS.includes(fromStepId)) {
      nextStepIdRef.current = fromStepId;
    } else if (TRACK_IDS.includes(activeStepIdRef.current)) {
      nextStepIdRef.current = activeStepIdRef.current;
    } else {
      nextStepIdRef.current = 1;
    }
    playNextInLoop();
  }, [playNextInLoop]);

  const stopLoop = useCallback(() => {
    isLoopingRef.current = false;
    suspendedLoopRef.current = false;
    setIsLooping(false);
    clearGapTimer();
    if (audioRef.current) audioRef.current.pause();
    applyPhase('idle');
  }, [applyPhase, clearGapTimer]);

  const toggleLoop = useCallback(() => {
    const next = !isLoopingRef.current;
    isLoopingRef.current = next;
    setIsLooping(next);
    if (next) {
      const currentStep = activeStepIdRef.current ?? 1;
      nextStepIdRef.current = (currentStep % TRACK_IDS.length) + 1;
    } else if (gapTimerRef.current !== null) {
      clearGapTimer();
      applyPhase('idle');
    }
  }, [applyPhase, clearGapTimer]);

  const togglePlayPause = useCallback(() => {
    if (phaseRef.current === 'playing') {
      clearGapTimer();
      if (audioRef.current) audioRef.current.pause();
      applyPhase('paused');
      return;
    }
    if (phaseRef.current === 'paused' && audioRef.current && expectedSrcRef.current) {
      applyPhase('playing');
      audioRef.current.play().catch(() => {});
      return;
    }
    const targetStep = isOver5MinRef.current ? 4 : (activeStepIdRef.current ?? 1);
    nextStepIdRef.current = (targetStep % TRACK_IDS.length) + 1;
    playTrack(targetStep);
  }, [applyPhase, clearGapTimer, playTrack]);

  const seek = useCallback((seconds) => {
    if (!Number.isFinite(seconds)) return;
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const target = Math.min(Math.max(seconds, 0), audio.duration);
    audio.currentTime = target;
    setCurrentTime(target);
  }, []);

  const playStep = useCallback((stepId) => {
    if (!TRACK_IDS.includes(stepId)) return;
    clearGapTimer();
    if (isLoopingRef.current) {
      nextStepIdRef.current = (stepId % TRACK_IDS.length) + 1;
    }
    playTrack(stepId);
  }, [clearGapTimer, playTrack]);

  const suspend = useCallback(() => {
    suspendedLoopRef.current = isLoopingRef.current;
    clearGapTimer();
    if (audioRef.current) audioRef.current.pause();
    applyPhase('paused');
  }, [applyPhase, clearGapTimer]);

  const resumeIfSuspended = useCallback(() => {
    if (suspendedLoopRef.current && isLoopingRef.current) {
      suspendedLoopRef.current = false;
      playNextInLoop();
    }
  }, [playNextInLoop]);

  const reset = useCallback(() => {
    stopLoop();
    activeStepIdRef.current = null;
    nextStepIdRef.current = 1;
    setActiveStepId(null);
    setCurrentTime(0);
    setDuration(NaN);
  }, [stopLoop]);

  useEffect(() => {
    const prevLocale = localeRef.current;
    localeRef.current = locale;
    if (prevLocale === locale) return;
    clearGapTimer();
    if (audioRef.current) audioRef.current.pause();
    if (phaseRef.current === 'playing' && !suspendedLoopRef.current) {
      const targetStep = isOver5MinRef.current ? 4 : (activeStepIdRef.current ?? 1);
      nextStepIdRef.current = (targetStep % TRACK_IDS.length) + 1;
      playTrack(targetStep);
    } else {
      expectedSrcRef.current = null;
      setCurrentTime(0);
      setDuration(NaN);
      applyPhase('idle');
    }
  }, [applyPhase, clearGapTimer, locale, playTrack]);

  useEffect(() => () => {
    clearGapTimer();
    loadTokenRef.current += 1;
    const audio = audioRef.current;
    if (!audio) return;
    expectedSrcRef.current = null;
    for (const [eventType, handler] of listenersRef.current) audio.removeEventListener(eventType, handler);
    listenersRef.current = [];
    audio.pause();
    audioRef.current = null;
  }, [clearGapTimer]);

  return {
    isLooping,
    activeStepId,
    phase,
    currentTime,
    duration,
    startLoop,
    stopLoop,
    toggleLoop,
    togglePlayPause,
    seek,
    playStep,
    suspend,
    resumeIfSuspended,
    reset,
  };
}
