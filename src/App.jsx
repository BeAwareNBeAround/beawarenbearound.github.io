import { useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { activateLocale, i18n } from './i18n/setup';
import { getInstallId, getInstallAction, isIOS } from './services/install';
import { useClickCounter } from './hooks/useClickCounter';
import { usePlaylistPlayer } from './hooks/usePlaylistPlayer';
import { AppHeader } from './components/AppHeader';
import { ClickCounter } from './components/ClickCounter';
import { FirstAidPlaylist } from './components/FirstAidPlaylist';
import { InfoPanel } from './components/InfoPanel';

export default function App() {
  const [language, setLanguage] = useState('zh-HK');
  const player = usePlaylistPlayer({ locale: language });
  const [installPrompt, setInstallPrompt] = useState(null);
  const { count, loading, error, trackClick } = useClickCounter({ endpointUrl: import.meta.env.VITE_VISIT_COUNTER_URL, targetUrl: window.location.href, installId: getInstallId() });
  const labels = {
    slogan: t({ id: 'header.slogan', message: 'C A R E' }),
    subtitle: <Trans id="header.subtitle">Seizure First Aid Guide<br />How to C. A. R. E. during a seizure</Trans>,
    secondarySubtitle: t({ id: 'header.secondarySubtitle', message: 'Tap the 4 buttons below to learn the steps' }),
    clicks: t({ id: 'counter.label', message: 'Clicks' }),
    education: t({ id: 'mode.education', message: 'Education Mode' }),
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

  // The status line reports the player's actual phase; loading and error copy
  // reuse the playlist's translated keys so both surfaces agree.
  const statusText = player.phase === 'loading'
    ? labels.loading
    : player.phase === 'playing'
      ? i18n._({ id: 'status.playingEducation', message: 'Playing education step {id}...' }, { id: player.selectedId })
      : player.phase === 'paused'
        ? t({ id: 'status.paused', message: 'Education playback paused.' })
        : player.phase === 'ended'
          ? t({ id: 'status.ended', message: 'Education step finished.' })
          : player.phase === 'error'
            ? t({ id: 'playlist.error', message: 'Playback failed. Press play to try again.' })
            : t({ id: 'status.educationDefault', message: 'Click buttons for instructions.' });

  useEffect(() => {
    const handlePrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt);
  }, []);

  function changeLanguage(nextLanguage) {
    activateLocale(nextLanguage);
    setLanguage(nextLanguage);
  }

  // The single counted selection path shared by the upper buttons and the
  // playlist rows: one click event per initiating click, then the shared
  // player starts the requested track (transport controls never count).
  function selectInstruction(id) {
    trackClick(id);
    player.selectTrack(id);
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
    <>
      <AppHeader language={language} onLanguageChange={changeLanguage} />

      <main>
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
              onClick={() => selectInstruction(index + 1)}
            >
              <span className="btn-toy-char">{label}</span>
              {' '}
              <span className="btn-toy-sub">{labels.buttonSubtitles[index]}</span>
            </button>
          ))}
        </section>

      <p className="status" aria-live="polite">{statusText}</p>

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
        <InfoPanel className="setup-guide" summary={labels.setup}>
          <h3>{t({ id: 'setup.installHeading', message: 'How to Install' })}</h3>
          <ul><li><strong>{t({ id: 'setup.iosLabel', message: 'iPhone (iOS):' })}</strong> {t({ id: 'setup.iosInstructions', message: 'Open in Safari, tap Share, then select Add to Home Screen.' })}</li><li><strong>{t({ id: 'setup.androidLabel', message: 'Android:' })}</strong> {t({ id: 'setup.androidInstructions', message: 'Open in Chrome, use the menu, then select Add to Home screen.' })}</li></ul>
          <h3>{t({ id: 'setup.operateHeading', message: 'How to Operate' })}</h3>
          <ul><li><strong>{labels.education}:</strong> {t({ id: 'setup.educationInstructions', message: 'Tap a button to hear the clinical instruction for that step.' })}</li></ul>
        </InfoPanel>
        <button className="install-btn-small" onClick={installApp}>{labels.install}</button>
      </div>

      <InfoPanel className="what-is-guide" summary={labels.whatIs}>
        <h3>{t({ id: 'whatIs.campaignHeading', message: 'What is the "Be Aware n\' Be Around" Campaign?' })}</h3>
        <p>{t({ id: 'whatIs.campaignBody', message: '"Be Aware n\' Be Around" is a public education initiative by the Epilepsy Foundation of Hong Kong. Rather than just memorizing first-aid steps, this campaign aims to replace public fear with knowledge and compassionate action by helping the community understand what is actually happening in the body.' })}</p>
        <h3>{t({ id: 'whatIs.scienceHeading', message: 'The Science Behind the Seizure' })}</h3>
        <p>{t({ id: 'whatIs.scienceBody', message: 'An acute seizure is a temporary, intense "electrical storm" in the brain. This sudden surge of electrical activity briefly overrides the nervous system, causing the person to lose consciousness and their muscles to contract involuntarily. Understanding this makes every first-aid rule completely logical:' })}</p>
        <h3>{t({ id: 'whatIs.awareHeading', message: '"Be Aware" – The Power of Knowledge' })}</h3>
        <p>{t({ id: 'whatIs.awareIntro', message: 'Historically, seizures have been surrounded by fear and dangerous myths. "Be Aware" empowers bystanders to stay calm and act on medical facts:' })}</p>
        <ul>
          <li>
            <Trans id="whatIs.awareMouth">
              <strong>Why we never put anything in the mouth (The Tongue-Biting Myth):</strong> Many people try to shove a spoon, cloth, or fingers into the person's mouth to stop them from biting or "swallowing" their tongue. In reality, it is physically impossible to swallow your own tongue because it is anchored to the base of the mouth. As for tongue biting, if it happens at all, it occurs in the <em>very first second</em> when the electrical surge makes the jaw snap shut—long before anyone can react. Once clenched, the jaw locks with immense involuntary force. Trying to pry it open or wedge an object inside will not prevent a bite; instead, it breaks teeth, injures the jaw, or blocks the airway and causes choking. A minor tongue bite heals quickly on its own—a blocked airway is life-threatening.
            </Trans>
          </li>
          <li>
            <Trans id="whatIs.awareRestrain">
              <strong>Why we never restrain the limbs:</strong> Holding a person down fights directly against their locked nervous system. It cannot stop the electrical storm in the brain, and the opposing force can cause dislocated joints or torn muscles.
            </Trans>
          </li>
          <li>
            <Trans id="whatIs.awareTime">
              <strong>Why we track the time—and when to call an ambulance:</strong> During a seizure, the brain consumes massive amounts of energy and oxygen. Most seizures stop naturally within 1 to 3 minutes. Call an ambulance immediately if it lasts <strong>longer than 5 minutes</strong>, as the brain may be unable to "switch off" the storm on its own and needs emergency medication. You should also call an ambulance right away in these situations, even if the seizure is shorter than 5 minutes:
            </Trans>
            <ul>
              <li><Trans id="whatIs.ambulanceRepeated"><strong>Repeated seizures:</strong> A second seizure starts before the person fully regains consciousness, leaving the brain no time to recover.</Trans></li>
              <li><Trans id="whatIs.ambulanceFirst"><strong>First-time seizure (or unknown medical history):</strong> Without a known history of epilepsy, a seizure can be a warning sign of another urgent medical emergency, such as a stroke, head trauma, or severe infection.</Trans></li>
              <li><Trans id="whatIs.ambulancePattern"><strong>Unusual seizure pattern (for family/caregivers):</strong> If the seizure behavior, pattern, or semiology is clearly different from the person's usual seizures.</Trans></li>
              <li><Trans id="whatIs.ambulanceInjury"><strong>Physical injury:</strong> The person falls hard, hits their head, or suffers cuts or suspected fractures.</Trans></li>
              <li><Trans id="whatIs.ambulanceWater"><strong>Seizure in water:</strong> Even if the person appears fine afterward, inhaling water during a seizure carries a serious risk of delayed lung complications or drowning.</Trans></li>
              <li><Trans id="whatIs.ambulancePregnancy"><strong>Pregnancy or other serious medical conditions:</strong> During pregnancy, a seizure can reduce oxygen supply to the baby or signal a life-threatening complication like eclampsia. People with conditions like diabetes or heart disease also need prompt medical evaluation.</Trans></li>
              <li><Trans id="whatIs.ambulanceBreathing"><strong>Breathing trouble or slow recovery:</strong> The person struggles to breathe, turns bluish, or fails to wake up normally after the jerking stops.</Trans></li>
              <li><Trans id="whatIs.ambulanceDoubt"><strong>When in doubt:</strong> If you are unsure about the situation, feel uncomfortable, or suspect something is wrong, trust your instincts and call for help.</Trans></li>
            </ul>
          </li>
        </ul>
        <h3>{t({ id: 'whatIs.aroundHeading', message: '"Be Around" – The Power of Presence' })}</h3>
        <p>{t({ id: 'whatIs.aroundIntro', message: 'When a seizure happens in public, bystanders often panic or walk away. "Be Around" is a call for human connection and physical protection during the body\'s vulnerable recovery phase:' })}</p>
        <ul>
          <li>
            <Trans id="whatIs.aroundSide">
              <strong>Why we roll them onto their side:</strong> During a seizure, the brain temporarily loses control of automatic reflexes like swallowing, allowing saliva or fluids to pool in the mouth. Gently rolling the person onto their side (the recovery position) <strong>as soon as it is safe to do so—without forcing their body during heavy jerking, or as soon as the convulsion eases—</strong> uses gravity to let fluids drain out and keeps their airway clear so they can breathe safely.
            </Trans>
          </li>
          <li>
            <Trans id="whatIs.aroundStay">
              <strong>Why we stay by their side:</strong> When the electrical storm passes, the brain is exhausted and acts like a computer rebooting after a system crash. During this "post-ictal" phase, the person may feel confused, drowsy, or disoriented. Staying calmly by their side protects their dignity and gives them a reassuring anchor until their brain is fully back online.
            </Trans>
          </li>
        </ul>
      </InfoPanel>
      <InfoPanel className="faq-guide" summary={labels.faq}>
        <h3>{t({ id: 'faq.question1', message: 'Q1: Why is there no sound in Education Mode?' })}</h3>
        <p>{t({ id: 'faq.answer1', message: 'Action buttons play recorded audio. Check the media volume, disable silent mode, and refresh the page if the audio fails to load.' })}</p>
        <h3>{t({ id: 'faq.question3', message: 'Q2: Can I use the app offline?' })}</h3>
        <p>{t({ id: 'faq.answer3', message: 'Install this PWA or add it to your home screen after a successful first load.' })}</p>
        <h3>{t({ id: 'faq.question4', message: 'Q3: How does the counter work?' })}</h3>
        <p>{t({ id: 'faq.answer4', message: "The counter shows the total number of times the app's action buttons have been clicked, across all users." })}</p>
      </InfoPanel>

        <footer className="footer-linktree"><a href="https://linktr.ee/EpilepsyFoundationOfHongKong" target="_blank" rel="noopener noreferrer" className="linktree-btn">{t({ id: 'footer.linkLabel', message: '🔗 Learn more about Epilepsy Foundation HK' })}</a></footer>
      </main>
    </>
  );
}
