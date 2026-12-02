import { useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from 'react-router-dom';
import { getInstallAction, isIOS } from '../services/install';
import { usePlaylistPlayer } from '../hooks/usePlaylistPlayer';
import { ClickCounter } from '../components/ClickCounter';
import { FirstAidPlaylist } from '../components/FirstAidPlaylist';
import { navigateWithViewTransition } from '../utils/viewTransition';

// The first-aid ("Quick Handle Tip") page: main's playlist-integrated page
// content, moved into a route (PLAN06 M13-001); the shared chrome (AppHeader
// M13-002/M16, BottomNav M13-003) is mounted by the shell, which also owns the
// locale state. Counter state is owned by the shell and passed down so the
// visit POST fires once per app load, not once per tab switch.
export default function FirstAidPage({ counter, language }) {
  const navigate = useNavigate();
  const { count, loading, error, trackClick } = counter;
  const player = usePlaylistPlayer({ locale: language });
  const [installPrompt, setInstallPrompt] = useState(null);
  const labels = {
    slogan: t({ id: 'header.slogan', message: 'C A R E' }),
    subtitle: <Trans id="header.subtitle">Seizure First Aid Guide<br />How to C. A. R. E. during a seizure</Trans>,
    secondarySubtitle: t({ id: 'header.secondarySubtitle', message: 'Tap the 4 buttons below to learn the steps' }),
    clicks: t({ id: 'counter.label', message: 'Clicks' }),
    buttons: [
      t({ id: 'action.stay', message: 'C' }),
      t({ id: 'action.safe', message: 'A' }),
      t({ id: 'action.side', message: 'R' }),
      t({ id: 'action.help', message: 'E' }),
    ],
    buttonSubtitles: [
      t({ id: 'action.stayShort', message: 'Calmly' }),
      t({ id: 'action.safeShort', message: 'Area' }),
      t({ id: 'action.sideShort', message: 'Roll' }),
      t({ id: 'action.helpShort', message: 'Emergency' }),
    ],
    guideTitle: t({ id: 'guide.title', message: 'Seizure First Aid Guide' }),
    loading: t({ id: 'playlist.loading', message: 'Loading…' }),
    setup: t({ id: 'setup.summary', message: '📲 Setup & Guide' }),
    install: t({ id: 'install.button', message: '📥 Install App' }),
    whatIs: t({ id: 'whatIs.summary', message: "💡 What is Be Aware n' Be Around?" }),
    faq: t({ id: 'faq.summary', message: '❓ Frequently Asked Questions (FAQ)' }),
  };

  // The four playlist records reuse the unchanged guide copy; the same
  // translated labels appear on the upper buttons, so both entry points
  // address identical tracks. The English messages bold the step-name
  // prefix via Lingui rich text (<0> renders as <strong>); zh catalogs
  // carry no markup tokens and stay plain.
  const guideSteps = [
    <Trans id="guide.step1"><strong>Calmly Stay</strong>: Keep calm, stay close by, and time the seizure.</Trans>,
    <Trans id="guide.step2"><strong>Area Clear</strong>: Move away dangerous objects and put something soft under their head.</Trans>,
    <Trans id="guide.step3"><strong>Roll to Side</strong>: Gently roll them onto their side. Never put anything in their mouth.</Trans>,
    <Trans id="guide.step4"><strong>Emergency Help</strong>: Seek help and call 999 if it lasts over 5 minutes or if they are injured.</Trans>,
  ];
  const tracks = labels.buttons.map((label, index) => ({ id: index + 1, label, instruction: guideSteps[index] }));

  useEffect(() => {
    const handlePrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt);
  }, []);

  // Playlist row selection: one click event per initiating click, then the
  // shared player starts the requested track (transport controls never count).
  function selectInstruction(id) {
    trackClick(id);
    player.selectTrack(id);
  }

  // Upper 4-button row: clicking the currently playing (or loading) button
  // toggles pause instead of restarting playback (and does not count a click).
  function handleToyButtonClick(id) {
    if ((player.phase === 'playing' || player.phase === 'loading') && player.selectedId === id) {
      player.togglePlayback();
      return;
    }
    selectInstruction(id);
  }

  async function installApp() {
    if (getInstallAction({ isIOS: isIOS(), prompt: installPrompt }) === 'prompt') {
      installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
      return;
    }
    window.alert(t({ id: 'install.fallbackAlert', message: "To install, use your browser's Add to Home Screen option." }));
  }

  // The upper buttons report the player's playback state: pressed only while
  // that same track is the one actually playing, the same condition that drives
  // the playing highlight and the row badge (a paused selection stays
  // unpressed, unlike the row, which reports selection).
  const isPlayingButton = (id) => player.phase === 'playing' && player.selectedId === id;

  return (
    <div className="app-container">
      <section className="header">
        <div className="slogan-chars">{labels.slogan}</div>
        <h1 className="theme-title">{t({ id: 'app.title', message: "Be Aware n' Be Around" })}</h1>
        <div className="subtitle-box">
          <div className="subtitle-primary">{labels.subtitle}</div>
          <div className="subtitle-secondary">{labels.secondarySubtitle}</div>
        </div>
        <ClickCounter
          count={count}
          loading={loading}
          error={error}
          label={labels.clicks}
          className="counter-box"
        />
      </section>

      <section className="grid" aria-label={t({ id: 'actions.ariaLabel', message: 'First aid actions' })}>
        {labels.buttons.map((label, index) => (
          <button
            key={label}
            className={`btn-toy button-${index + 1}${isPlayingButton(index + 1) ? ' playing' : ''}`}
            aria-pressed={isPlayingButton(index + 1)}
            onClick={() => handleToyButtonClick(index + 1)}
          >
            <span className="btn-toy-char">{label}</span>
            {' '}
            <span className="btn-toy-sub">{labels.buttonSubtitles[index]}</span>
          </button>
        ))}
      </section>

      <section className="instruction-box">
        <h2 className="youtube-label">
          <span className="guide-title-text">{labels.guideTitle}</span>
          <span
            className={`guide-title-loading${player.phase === 'loading' ? ' is-loading' : ''}`}
            role="img"
            aria-label={player.phase === 'loading' ? labels.loading : undefined}
            aria-hidden={player.phase !== 'loading'}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="8" />
            </svg>
          </span>
          <span
            className={`guide-title-playing${player.phase === 'playing' ? ' is-playing' : ''}`}
            aria-hidden="true"
          >
            {player.audioLevels.map((level, index) => <span key={index} style={{ '--audio-level': level }} />)}
          </span>
        </h2>
        <FirstAidPlaylist tracks={tracks} player={player} onSelectTrack={selectInstruction} />
      </section>

      <section className="youtube-container">
        <div className="youtube-label">{t({ id: 'video.label', message: '▶️ Acute Seizure Management Animation' })}</div>
        <iframe src="https://www.youtube.com/embed/g9909mQ2dRo?iv_load_policy=3&rel=0&modestbranding=1" title={t({ id: 'video.title', message: 'Acute Seizure Animation' })} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen />
      </section>

      <div className="install-row">
        <button
          type="button"
          className="setup-guide"
          onClick={() => navigateWithViewTransition(navigate, '/guide/setup', 'vt-slide-in-right')}
        >
          {labels.setup}
        </button>
        <button className="install-btn-small" onClick={installApp}>{labels.install}</button>
      </div>

      <button
        type="button"
        className="what-is-guide"
        onClick={() => navigateWithViewTransition(navigate, '/guide/what-is', 'vt-slide-in-right')}
      >
        {labels.whatIs}
      </button>
      <button
        type="button"
        className="faq-guide"
        onClick={() => navigateWithViewTransition(navigate, '/guide/faq', 'vt-slide-in-right')}
      >
        {labels.faq}
      </button>

      <footer className="footer-linktree"><a href="https://linktr.ee/EpilepsyFoundationOfHongKong" target="_blank" rel="noopener noreferrer" className="linktree-btn">{t({ id: 'footer.linkLabel', message: '🔗 Learn more about Epilepsy Foundation HK' })}</a></footer>
    </div>
  );
}
