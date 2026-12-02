import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useSeizureTimer } from '../hooks/useSeizureTimer';
import { useEmergencyVoiceLoop } from '../hooks/useEmergencyVoiceLoop';
import EmergencyVideoModal from '../components/EmergencyVideoModal';
import '../styles/emergency.css';

function formatTime(totalSeconds) {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const secs = String(totalSeconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export default function EmergencyPage({ language }) {
  usePageBodyClass('page-emergency');
  const timer = useSeizureTimer();
  const voice = useEmergencyVoiceLoop({ locale: language, isOver5Min: timer.isOver5Min });
  const videoInputRef = useRef(null);
  const videoUrlRef = useRef(null);
  const [capturedVideo, setCapturedVideo] = useState(null);

  useEffect(() => {
    document.body.classList.toggle('is-alert-5min', timer.isOver5Min);
    return () => {
      document.body.classList.remove('is-alert-5min');
    };
  }, [timer.isOver5Min]);

  useEffect(() => () => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
  }, []);

  const steps = [
    {
      id: 1,
      key: t({ id: 'action.stay', message: 'C' }),
      short: t({ id: 'action.stayShort', message: 'Calmly' }),
      title: t({ id: 'emergency.step1Title', message: 'Step 1: C — Calmly Stay' }),
      desc: t({ id: 'emergency.step1Desc', message: 'Stay calm, remain close by, and track the seizure until they are fully recovered.' }),
    },
    {
      id: 2,
      key: t({ id: 'action.safe', message: 'A' }),
      short: t({ id: 'action.safeShort', message: 'Area' }),
      title: t({ id: 'emergency.step2Title', message: 'Step 2: A — Area Clear' }),
      desc: t({ id: 'emergency.step2Desc', message: 'Move sharp or hard objects away and cushion their head with something soft.' }),
    },
    {
      id: 3,
      key: t({ id: 'action.side', message: 'R' }),
      short: t({ id: 'action.sideShort', message: 'Roll' }),
      title: t({ id: 'emergency.step3Title', message: 'Step 3: R — Roll to Side' }),
      desc: t({ id: 'emergency.step3Desc', message: 'Never put anything in their mouth or restrain them. Gently roll onto their side without force as soon as safe.' }),
    },
    {
      id: 4,
      key: t({ id: 'action.help', message: 'E' }),
      short: t({ id: 'action.helpShort', message: 'Emergency' }),
      title: t({ id: 'emergency.step4Title', message: 'Step 4: E — Emergency Help' }),
      desc: t({ id: 'emergency.step4Desc', message: 'Call 999 if over 5 mins, repeated, injured, in water, pregnant, unusual, or whenever in doubt.' }),
    },
  ];

  const activeStep = steps.find((step) => step.id === voice.activeStepId) ?? null;

  const liveStepTitle = timer.isOver5Min
    ? t({ id: 'emergency.alert5MinTitle', message: '🚨 OVER 5 MINUTES — EMERGENCY' })
    : activeStep
      ? activeStep.title
      : t({ id: 'emergency.liveIdleTitle', message: 'Tap any step or Start Timer to loop voice guidance' });

  const liveStepDesc = timer.isOver5Min
    ? t({
      id: 'emergency.alert5MinDesc',
      message: 'The seizure has lasted over 5 minutes. Tap the red CALL 999 button immediately and keep protecting their head and airway.',
    })
    : activeStep
      ? activeStep.desc
      : t({ id: 'emergency.liveIdleDesc', message: 'Stay calm, stay close, and follow the C.A.R.E. steps below.' });

  const timerStatus = timer.isOver5Min
    ? t({ id: 'emergency.timerAlert', message: '⚠️ OVER 5 MINUTES! CALL 999 IMMEDIATELY!' })
    : timer.isRunning
      ? t({ id: 'emergency.timerRunning', message: 'Timing active... Stay calm and keep them safe' })
      : timer.elapsedSeconds > 0
        ? t({ id: 'emergency.timerPaused', message: 'Timer paused' })
        : t({ id: 'emergency.timerReady', message: 'Starting the timer automatically loops calm voice reminders' });

  const primaryTimerLabel = timer.isRunning
    ? t({ id: 'emergency.btnPause', message: '⏸ Pause Timer' })
    : timer.elapsedSeconds > 0
      ? t({ id: 'emergency.btnResume', message: '▶ Resume Timer' })
      : t({ id: 'emergency.btnStart', message: '▶ Start Seizure Timer' });

  function handleToggleTimer() {
    if (timer.isRunning) {
      timer.pause();
      voice.stopLoop();
    } else {
      timer.start();
      if (!voice.isLooping) {
        voice.startLoop(voice.activeStepId ?? 1);
      }
    }
  }

  function handleResetTimer() {
    timer.reset();
    voice.reset();
  }

  function handleRecordVideoClick() {
    timer.startIfIdle();
    voice.suspend();
    const input = videoInputRef.current;
    if (input) {
      input.value = '';
      input.click();
    }
  }

  function handleVideoCaptured(event) {
    const file = event.target.files?.[0];
    if (!file) {
      voice.resumeIfSuspended();
      return;
    }
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    videoUrlRef.current = url;
    setCapturedVideo({ file, url });
  }

  function handleCloseVideoModal() {
    setCapturedVideo(null);
    voice.resumeIfSuspended();
  }

  return (
    <div className="emergency-workspace">
      <section className="emergency-loop-card" aria-label={t({ id: 'emergency.loopAriaLabel', message: 'Looping First-Aid Announcement' })}>
        <div className="emergency-loop-header">
          <span className="emergency-loop-title">
            {t({ id: 'emergency.loopHeaderTitle', message: 'C.A.R.E. Looping Voice Guide' })}
          </span>
          <button
            type="button"
            className={`emergency-loop-toggle${voice.isLooping ? ' active' : ''}`}
            onClick={voice.toggleLoop}
            aria-pressed={voice.isLooping}
          >
            <span aria-hidden="true">{voice.isLooping ? '🔊' : '🔇'}</span>
            <span>
              {voice.isLooping
                ? t({ id: 'emergency.loopOnBtn', message: 'Looping Voice' })
                : t({ id: 'emergency.loopOffBtn', message: 'Start Voice Loop' })}
            </span>
          </button>
        </div>

        <div className="emergency-loop-body">
          <div className="emergency-keypad-frame">
            <div className="emergency-care-row">
              {steps.map((step, index) => {
                const isActive = step.id === voice.activeStepId;
                const isDimmed = voice.activeStepId !== null && !isActive;
                return (
                  <button
                    key={step.id}
                    type="button"
                    className={`emergency-care-tile tile-${index}${isActive ? ' active' : ''}${isDimmed ? ' dimmed' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => voice.playStep(step.id)}
                  >
                    <span className="emergency-care-char">{step.key}</span>
                    {' '}
                    <span className="emergency-care-sub">{step.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="emergency-live-prompt" aria-live="polite">
            <div className="emergency-live-step">
              <span>{liveStepTitle}</span>
              {voice.isLooping && (
                <span className="emergency-live-badge">
                  {t({ id: 'emergency.liveBadgeLooping', message: '🔊 Looping' })}
                </span>
              )}
            </div>
            <div className="emergency-live-desc">{liveStepDesc}</div>
          </div>
        </div>
      </section>

      <section className="emergency-timer-card" aria-label={t({ id: 'emergency.timerAriaLabel', message: 'Seizure Timer' })}>
        <div className="emergency-timer-label">
          {t({ id: 'emergency.timerLabel', message: '⏱️ Seizure Timer (Call 999 if over 5 mins)' })}
        </div>
        <div className="emergency-timer-display">{formatTime(timer.elapsedSeconds)}</div>
        <div className="emergency-timer-substatus">{timerStatus}</div>

        <div className="emergency-timer-btn-row">
          <button
            type="button"
            className={`emergency-btn-timer-primary${timer.isRunning ? ' running' : ''}`}
            onClick={handleToggleTimer}
          >
            {primaryTimerLabel}
          </button>
          <button
            type="button"
            className="emergency-btn-timer-reset"
            onClick={handleResetTimer}
          >
            {t({ id: 'emergency.btnReset', message: 'Reset' })}
          </button>
        </div>
      </section>

      <section className="emergency-actions" aria-label={t({ id: 'emergency.actionsAriaLabel', message: 'Emergency Actions' })}>
        <div className="emergency-donts-strip">
          {t({ id: 'emergency.dontsStrip', message: '⚠️ Nothing in mouth · Do NOT restrain · Gently roll to side' })}
        </div>

        <button
          type="button"
          className="emergency-btn-record"
          onClick={handleRecordVideoClick}
        >
          {t({ id: 'emergency.recordVideoBtn', message: '📹 Record Seizure Video (For Doctor)' })}
        </button>

        <a href="tel:999" className="emergency-btn-call-999">
          {t({ id: 'emergency.call999Btn', message: '🚑 CALL 999 AMBULANCE' })}
        </a>
      </section>

      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        className="emergency-hidden-file-input"
        onChange={handleVideoCaptured}
      />

      {capturedVideo && (
        <EmergencyVideoModal
          file={capturedVideo.file}
          videoUrl={capturedVideo.url}
          onClose={handleCloseVideoModal}
        />
      )}
    </div>
  );
}
