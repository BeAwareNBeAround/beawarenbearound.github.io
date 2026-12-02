import { useCallback, useEffect, useRef, useState } from 'react';
import { getActionAudioSource } from '../services/audio';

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

  const audioRef = useRef(null);
  const listenersRef = useRef([]);
  const expectedSrcRef = useRef(null);
  const isLoopingRef = useRef(false);
  const activeStepIdRef = useRef(null);
  const nextStepIdRef = useRef(1);
  const gapTimerRef = useRef(null);
  const suspendedLoopRef = useRef(false);
  const localeRef = useRef(locale);
  const isOver5MinRef = useRef(isOver5Min);
  const gapMsRef = useRef(gapMs);
  const alertGapMsRef = useRef(alertGapMs);
  const playNextInLoopRef = useRef(null);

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
      ['ended', () => {
        if (!isCurrentSource()) return;
        if (!isLoopingRef.current) {
          setPhase('idle');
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
        setPhase('idle');
      }],
    ];
    for (const [eventType, handler] of listeners) audio.addEventListener(eventType, handler);
    listenersRef.current = listeners;
    audioRef.current = audio;
    return audio;
  }, [clearGapTimer]);

  const playTrack = useCallback((stepId) => {
    const source = getActionAudioSource(stepId, localeRef.current);
    if (!source) return;
    clearGapTimer();
    const audio = getAudio();
    audio.pause();
    expectedSrcRef.current = source;
    activeStepIdRef.current = stepId;
    setActiveStepId(stepId);
    setPhase('playing');
    audio.currentTime = 0;
    audio.src = source;
    audio.play().catch(() => {});
  }, [clearGapTimer, getAudio]);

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
    setPhase('idle');
  }, [clearGapTimer]);

  const toggleLoop = useCallback(() => {
    if (isLoopingRef.current) {
      stopLoop();
    } else {
      startLoop();
    }
  }, [startLoop, stopLoop]);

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
    setPhase('paused');
  }, [clearGapTimer]);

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
  }, [stopLoop]);

  useEffect(() => {
    const prevLocale = localeRef.current;
    localeRef.current = locale;
    if (prevLocale === locale) return;
    clearGapTimer();
    if (audioRef.current) audioRef.current.pause();
    if (isLoopingRef.current && !suspendedLoopRef.current) {
      const targetStep = isOver5MinRef.current ? 4 : (activeStepIdRef.current ?? 1);
      nextStepIdRef.current = (targetStep % TRACK_IDS.length) + 1;
      playTrack(targetStep);
    }
  }, [clearGapTimer, locale, playTrack]);

  useEffect(() => () => {
    clearGapTimer();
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
    startLoop,
    stopLoop,
    toggleLoop,
    playStep,
    suspend,
    resumeIfSuspended,
    reset,
  };
}
