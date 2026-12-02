import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/guide-subview.css';

export default function GuideSubViewPage({ variant }) {
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-guide-subview');

  const educationLabel = t({ id: 'mode.education', message: 'Education Mode' });

  const title = variant === 'setup'
    ? t({ id: 'setup.summary', message: '📲 Setup & Guide' })
    : variant === 'what-is'
      ? t({ id: 'whatIs.summary', message: "💡 What is Be Aware n' Be Around?" })
      : t({ id: 'faq.summary', message: '❓ Frequently Asked Questions (FAQ)' });

  function goBack() {
    if (location.key !== 'default') {
      navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
      return;
    }
    navigateWithViewTransition(navigate, '/', 'vt-slide-out-right');
  }

  return (
    <SubViewLayout title={title} onBack={goBack}>
      <article className="guide-subview-card">
        {variant === 'setup' && (
          <>
            <h2>{t({ id: 'setup.installHeading', message: 'How to Install' })}</h2>
            <ul>
              <li><strong>{t({ id: 'setup.iosLabel', message: 'iPhone (iOS):' })}</strong> {t({ id: 'setup.iosInstructions', message: 'Open in Safari, tap Share, then select Add to Home Screen.' })}</li>
              <li><strong>{t({ id: 'setup.androidLabel', message: 'Android:' })}</strong> {t({ id: 'setup.androidInstructions', message: 'Open in Chrome, use the menu, then select Add to Home screen.' })}</li>
            </ul>
            <h2>{t({ id: 'setup.operateHeading', message: 'How to Operate' })}</h2>
            <ul>
              <li><strong>{educationLabel}:</strong> {t({ id: 'setup.educationInstructions', message: 'Tap a button to hear the clinical instruction for that step.' })}</li>
            </ul>
          </>
        )}

        {variant === 'what-is' && (
          <>
            <h2>{t({ id: 'whatIs.campaignHeading', message: 'What is the "Be Aware n\' Be Around" Campaign?' })}</h2>
            <p>{t({ id: 'whatIs.campaignBody', message: '"Be Aware n\' Be Around" is a public education initiative by the Epilepsy Foundation of Hong Kong. Rather than just memorizing first-aid steps, this campaign aims to replace public fear with knowledge and compassionate action by helping the community understand what is actually happening in the body.' })}</p>
            <h2>{t({ id: 'whatIs.scienceHeading', message: 'The Science Behind the Seizure' })}</h2>
            <p>{t({ id: 'whatIs.scienceBody', message: 'An acute seizure is a temporary, intense "electrical storm" in the brain. This sudden surge of electrical activity briefly overrides the nervous system, causing the person to lose consciousness and their muscles to contract involuntarily. Understanding this makes every first-aid rule completely logical:' })}</p>
            <h2>{t({ id: 'whatIs.awareHeading', message: '"Be Aware" – The Power of Knowledge' })}</h2>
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
            <h2>{t({ id: 'whatIs.aroundHeading', message: '"Be Around" – The Power of Presence' })}</h2>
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
          </>
        )}

        {variant === 'faq' && (
          <>
            <h2>{t({ id: 'faq.question1', message: 'Q1: Why is there no sound in Education Mode?' })}</h2>
            <p>{t({ id: 'faq.answer1', message: 'Action buttons play recorded audio. Check the media volume, disable silent mode, and refresh the page if the audio fails to load.' })}</p>
            <h2>{t({ id: 'faq.question3', message: 'Q2: Can I use the app offline?' })}</h2>
            <p>{t({ id: 'faq.answer3', message: 'Install this PWA or add it to your home screen after a successful first load.' })}</p>
            <h2>{t({ id: 'faq.question4', message: 'Q3: How does the counter work?' })}</h2>
            <p>{t({ id: 'faq.answer4', message: "The counter shows the total number of times the app's action buttons have been clicked, across all users." })}</p>
          </>
        )}
      </article>
    </SubViewLayout>
  );
}
