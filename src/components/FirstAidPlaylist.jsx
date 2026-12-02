import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { i18n } from '../i18n/setup';
import { isIOS } from '../services/install';
import './FirstAidPlaylist.css';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

// Formats seconds as m:ss; unknown or invalid positions fall back to 0:00 so
// NaN/Infinity from the media element can never reach the UI.
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const wholeSeconds = Math.floor(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, '0')}`;
}

// The playlist card for the four first-aid recordings. Rows call only the
// counted onSelectTrack callback; transport and settings controls call the
// player commands directly and never count clicks. The component creates no
// Audio, touches no storage, and resolves no source paths itself.
//
// volumeSupported gates the in-app volume controls. Some devices restrict
// browser-controlled media volume — iOS Safari silently ignores
// HTMLMediaElement volume/muted assignment — and on those a slider would
// falsely appear to adjust sound. There is no DOM capability query for this,
// so the default gate keys on that known restricted platform; the gate is
// injectable so real-device verification (or a future capability signal from
// the player) can override the heuristic without hard-coding OS identity.
export function FirstAidPlaylist({ tracks, player, onSelectTrack, volumeSupported = !isIOS() }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [errorDismissed, setErrorDismissed] = useState(false);
  const settingsRef = useRef(null);
  const settingsButtonRef = useRef(null);
  const volumeRef = useRef(null);
  const volumeButtonRef = useRef(null);
  const errorCloseButtonRef = useRef(null);
  const previousPhaseRef = useRef(player.phase);

  const hasDuration = Number.isFinite(player.duration) && player.duration > 0;
  const clampedTime = hasDuration ? Math.min(Math.max(player.currentTime, 0), player.duration) : 0;
  const progressPercent = hasDuration ? (clampedTime / player.duration) * 100 : 0;
  // While a track is loading or playing, the play button offers pause.
  const isBusy = player.phase === 'playing' || player.phase === 'loading';
  const effectiveVolume = player.muted ? 0 : player.volume;
  const isEffectivelyMuted = player.muted || player.volume === 0;

  // Escape and outside pointer-down close the settings panel; Escape also
  // returns focus to the toggle (same pattern as the app language menu).
  useEffect(() => {
    if (!settingsOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        settingsButtonRef.current?.focus();
      }
    };
    const handlePointerDown = (event) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target)) setSettingsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [settingsOpen]);

  // Escape and outside pointer-down close the volume popover.
  useEffect(() => {
    if (!volumeOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setVolumeOpen(false);
        volumeButtonRef.current?.focus();
      }
    };
    const handlePointerDown = (event) => {
      if (volumeRef.current && !volumeRef.current.contains(event.target)) setVolumeOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [volumeOpen]);

  const seekLabel = t({ id: 'playlist.seek', message: 'Playback position' });
  const errorText = player.phase === 'error'
    ? t({ id: 'playlist.error', message: 'Playback failed. Press play to try again.' })
    : null;
  const errorVisible = Boolean(errorText) && !errorDismissed;

  // A dismissal only applies to the current error occurrence. Leaving error
  // and entering it again (for example, after a failed retry) restores the
  // overlay without mutating the shared player's playback state.
  useEffect(() => {
    if (player.phase === 'error' && previousPhaseRef.current !== 'error') setErrorDismissed(false);
    previousPhaseRef.current = player.phase;
  }, [player.phase]);

  useEffect(() => {
    if (!errorVisible) return undefined;
    errorCloseButtonRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setErrorDismissed(true);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [errorVisible]);

  function handleVolumeToggle() {
    setVolumeOpen((open) => {
      const next = !open;
      if (next) setSettingsOpen(false);
      return next;
    });
  }

  function handleSettingsToggle() {
    setSettingsOpen((open) => {
      const next = !open;
      if (next) setVolumeOpen(false);
      return next;
    });
  }

  function handleVolumeChange(nextValue) {
    if (nextValue > 0 && player.muted) {
      player.setMuted(false);
    }
    player.setVolume(nextValue);
  }

  return (
    <section className="playlist-card" aria-label={t({ id: 'playlist.cardLabel', message: 'First aid audio guide' })}>
      <ul className="playlist-rows" inert={errorVisible}>
        {tracks.map((track, index) => {
          const isSelected = track.id === player.selectedId;
          return (
            <li key={track.id}>
              <button
                type="button"
                className={`playlist-row playlist-row-${index + 1}${isSelected ? ' selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onSelectTrack(track.id)}
              >
                <span className="playlist-tile">{track.label}</span>
                {' '}
                <span className="playlist-instruction">{track.instruction}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="playlist-controls" inert={errorVisible}>
        <div className="playlist-transport">
          <button
            type="button"
            className="playlist-btn playlist-btn-play"
            aria-label={isBusy ? t({ id: 'playlist.pause', message: 'Pause' }) : t({ id: 'playlist.play', message: 'Play' })}
            onClick={() => player.togglePlayback()}
          >
            {isBusy ? (
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="currentColor">
                <rect x="6" y="4.5" width="4.5" height="15" rx="1.4" />
                <rect x="13.5" y="4.5" width="4.5" height="15" rx="1.4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="currentColor">
                <path d="M7 5.2v13.6c0 .8.9 1.3 1.6.9l10.8-6.8c.6-.4.6-1.4 0-1.8L8.6 4.3C7.9 3.9 7 4.4 7 5.2Z" />
              </svg>
            )}
          </button>
        </div>

        <div className="playlist-seek">
          <input
            type="range"
            className="playlist-seek-range"
            min={0}
            max={hasDuration ? player.duration : 0}
            step="any"
            value={clampedTime}
            disabled={!hasDuration}
            style={{ '--progress': `${progressPercent}%` }}
            aria-label={seekLabel}
            aria-valuetext={hasDuration ? `${formatTime(player.currentTime)} / ${formatTime(player.duration)}` : undefined}
            onChange={(event) => player.seek(Number(event.target.value))}
          />
        </div>

        {volumeSupported && (
          <div className="playlist-volume" ref={volumeRef}>
            {volumeOpen && (
              <div
                id="playlist-volume-panel"
                role="group"
                aria-label={t({ id: 'playlist.volume', message: 'Volume' })}
                className="playlist-volume-panel"
              >
                <div className="playlist-volume-vertical-wrap">
                  <input
                    type="range"
                    className="playlist-volume-range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={effectiveVolume}
                    style={{ '--vol': `${effectiveVolume * 100}%` }}
                    aria-label={t({ id: 'playlist.volume', message: 'Volume' })}
                    onChange={(event) => handleVolumeChange(Number(event.target.value))}
                  />
                </div>
                <button
                  type="button"
                  className="playlist-volume-mute-btn"
                  aria-label={player.muted
                    ? t({ id: 'playlist.unmute', message: 'Unmute' })
                    : t({ id: 'playlist.mute', message: 'Mute' })}
                  aria-pressed={player.muted}
                  onClick={() => player.setMuted(!player.muted)}
                >
                  {`${Math.round(effectiveVolume * 100)}%`}
                </button>
              </div>
            )}
            <button
              type="button"
              ref={volumeButtonRef}
              className={`playlist-btn playlist-btn-volume${volumeOpen ? ' is-open' : ''}`}
              aria-label={t({ id: 'playlist.volume', message: 'Volume' })}
              aria-expanded={volumeOpen}
              aria-controls="playlist-volume-panel"
              onClick={handleVolumeToggle}
            >
              {isEffectivelyMuted ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
                  <line x1="22" y1="9" x2="16" y2="15" />
                  <line x1="16" y1="9" x2="22" y2="15" />
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>
          </div>
        )}

        <div className="playlist-settings" ref={settingsRef}>
          <button
            type="button"
            ref={settingsButtonRef}
            className={`playlist-btn playlist-btn-settings${settingsOpen ? ' is-open' : ''}`}
            aria-label={t({ id: 'playlist.settings', message: 'Settings' })}
            aria-expanded={settingsOpen}
            aria-controls="playlist-settings-panel"
            onClick={handleSettingsToggle}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
          </button>
          {settingsOpen && (
            <div id="playlist-settings-panel" role="group" aria-label={t({ id: 'playlist.settings', message: 'Settings' })} className="playlist-settings-panel">
              <div className="playlist-setting" role="group" aria-label={t({ id: 'playlist.speed', message: 'Speed' })}>
                <div className="playlist-setting-name">{t({ id: 'playlist.speed', message: 'Speed' })}</div>
                <div className="playlist-choices">
                  {PLAYBACK_RATES.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className="playlist-choice"
                      aria-pressed={player.playbackRate === rate}
                      aria-label={i18n._({ id: 'playlist.speedOption', message: 'Speed {rate}×' }, { rate })}
                      onClick={() => player.setPlaybackRate(rate)}
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
              </div>
              <div className="playlist-setting" role="group" aria-label={t({ id: 'playlist.repeat', message: 'Repeat' })}>
                <div className="playlist-setting-name">{t({ id: 'playlist.repeat', message: 'Repeat' })}</div>
                <div className="playlist-choices playlist-repeat-choices">
                  {[
                    ['off', t({ id: 'playlist.repeatOff', message: 'Repeat off' })],
                    ['once', t({ id: 'playlist.repeatOnce', message: 'Play all once' })],
                    ['all', t({ id: 'playlist.repeatAll', message: 'Repeat all' })],
                    ['one', t({ id: 'playlist.repeatOne', message: 'Repeat one' })],
                  ].map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className="playlist-choice"
                      aria-pressed={player.repeatMode === mode}
                      onClick={() => player.setRepeatMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {!volumeSupported && (
        <p className="playlist-device-volume" inert={errorVisible}>
          {t({ id: 'playlist.deviceVolume', message: "Use your device's volume buttons to adjust the volume." })}
        </p>
      )}

      {/* The page-level status remains the sole live announcement path. */}
      {errorVisible && (
        <div className="playlist-error-overlay">
          <button
            type="button"
            ref={errorCloseButtonRef}
            className="playlist-error-close"
            aria-label={t({ id: 'dialog.close', message: 'Close' })}
            onClick={() => setErrorDismissed(true)}
          >
            <span aria-hidden="true">×</span>
          </button>
          <p className="playlist-error-message">{errorText}</p>
        </div>
      )}
    </section>
  );
}
