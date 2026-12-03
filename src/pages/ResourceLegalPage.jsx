import { useEffect, useRef } from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useLingui } from '@lingui/react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import { LanguageMenu } from '../components/LanguageMenu';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { getResourceLinks } from '../data/resourceLinks';
import { APP_LOCALES } from '../i18n/setup';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/resource.css';

const EFHK_CONTACT_EMAIL = 'efhksec@epilepsy.org.hk';

function resolveLocaleParam(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  const match = Object.keys(APP_LOCALES).find((code) => code.toLowerCase() === normalized);
  return match ?? null;
}

export default function ResourceLegalPage({ variant, language, onLanguageChange }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { i18n } = useLingui();
  usePageBodyClass('page-resource');

  const appliedLangParamRef = useRef(null);
  const requestedLang = resolveLocaleParam(searchParams.get('lang'));

  useEffect(() => {
    if (!requestedLang || appliedLangParamRef.current === requestedLang) {
      return;
    }
    appliedLangParamRef.current = requestedLang;
    if (requestedLang !== language && typeof onLanguageChange === 'function') {
      onLanguageChange(requestedLang);
    }
  }, [requestedLang, language, onLanguageChange]);

  const activeLocale = language || i18n.locale;
  const links = getResourceLinks(activeLocale);

  const isPrivacy = variant === 'privacy';
  const title = isPrivacy
    ? t({ id: 'resource.legal.privacy.title', message: 'Application Privacy Policy' })
    : t({ id: 'resource.legal.terms.title', message: 'Application Terms of Service' });

  return (
    <SubViewLayout
      title={title}
      onBack={() => navigateWithViewTransition(navigate, '/resource', 'vt-slide-out-right')}
      action={(
        <LanguageMenu
          language={activeLocale}
          onLanguageChange={onLanguageChange}
          compact
        />
      )}
      containerId={isPrivacy ? 'resourcePrivacyContainer' : 'resourceTermsContainer'}
    >
      <article className="resource-legal-card">
        {isPrivacy ? (
          <>
            <p className="resource-legal-meta">
              {t({
                id: 'resource.legal.privacy.operator',
                message: 'Epilepsy Foundation of Hong Kong (EFHK) · EFHK Epilepsy Toolkit (Be Aware n\' Be Around)',
              })}
            </p>

            <div className="resource-legal-callout">
              <p>
                <Trans id="resource.legal.privacy.callout">
                  <strong>Privacy-First Design:</strong> Your epilepsy diary entries, medications, medication photos, emergency seizure videos, and personal profile records stay on your own device (and optionally in your own Google Drive) and are <strong>never uploaded to EFHK servers</strong>.
                </Trans>
              </p>
            </div>

            <h2>{t({ id: 'resource.legal.privacy.s1Title', message: '1. Scope & Overview' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s1Body',
                message: 'This Privacy Policy explains how the EFHK Epilepsy Toolkit web application and Progressive Web App (PWA), operated by the Epilepsy Foundation of Hong Kong ("EFHK", "we", "us"), handles information when you use its seizure first-aid guide, Emergency Mode, Epilepsy & Headache Diary, local backup, and optional Google Drive sync features.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s2Title', message: '2. Personal Health & Diary Data Stored Locally' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s2Body',
                message: 'All diary records you enter—including seizure logs, headache logs, medication schedules, medication photos, side effects, health states, deletion tombstones, and sync state metadata—are stored exclusively in your browser\'s local IndexedDB storage ("beaware-diary") on your device. This application does not run a backend database for patient health records, and EFHK has no access to your diary data.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s3Title', message: '3. Manual Local Backups & Optional Encryption' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s3Body',
                message: 'You may manually export or import your diary as a local .zip archive or a passphrase-encrypted .beaware.enc file. When you enable optional client-side encryption, your browser encrypts backup archives locally using the Web Crypto API (PBKDF2-SHA256 with 600,000 iterations and AES-256-GCM). Only a non-extractable derived cryptographic key is cached locally in IndexedDB so auto-sync can operate without re-prompting; your raw passphrase is never stored or transmitted anywhere. Because encryption is strictly client-side, EFHK cannot recover a forgotten passphrase.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s4Title', message: '4. Optional Google Drive Sync & Google User Data' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s4Intro',
                message: 'Google Drive sync is entirely optional and disabled unless you explicitly connect your Google Account. When enabled:',
              })}
            </p>
            <ul>
              <li>
                <Trans id="resource.legal.privacy.s4Scope">
                  <strong>Least-Privilege Access (drive.appdata):</strong> The application requests only the non-sensitive <code>https://www.googleapis.com/auth/drive.appdata</code> scope via Google Identity Services (OAuth 2.0). This limits access strictly to a hidden application-data folder reserved for this app inside your own Google Drive. The application cannot view, read, modify, or delete any other files in your Google Drive.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.privacy.s4ClientOnly">
                  <strong>Direct Browser-to-Drive Transfer:</strong> Authentication and file transfers occur directly between your browser and Google's servers with no EFHK intermediary server. OAuth access tokens are held only in temporary browser memory and are not stored in persistent storage or sent to EFHK.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.privacy.s4LimitedUse">
                  <strong>Google API Services User Data Policy:</strong> The application's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. Google user data is used solely to synchronize and restore your own diary snapshots across your devices and is never shared with third parties, sold, or used for advertising or AI/ML training.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.privacy.s4Revoke">
                  <strong>Disconnecting & Deleting Cloud Backups:</strong> You may disconnect Google Drive sync at any time inside the Diary view (with an option to delete stored cloud backup snapshots) or revoke permissions directly in your Google Account security settings.
                </Trans>
              </li>
            </ul>

            <h2>{t({ id: 'resource.legal.privacy.s5Title', message: '5. Emergency Mode Camera, Video & Audio' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s5Body',
                message: 'If you choose to record a seizure video in Emergency Mode to show a doctor, the video is captured via your device camera and stays strictly in temporary browser memory on your device until you explicitly download or share it through your device\'s share sheet. Recorded videos are never uploaded to EFHK or any external server. Built-in first-aid voice guidance audio is cached locally by the PWA service worker for offline playback.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s6Title', message: '6. Anonymous Usage & Click Counter Analytics' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s6Body',
                message: 'To measure the reach of EFHK\'s public seizure first-aid education, opening the application and tapping the First Aid C.A.R.E. guidance buttons send a lightweight request to EFHK\'s counter service (epilepsy.org.hk/counter/). This service records the page URL, button action identifier, a randomly generated anonymous browser installation ID (stored in your browser\'s localStorage), IP address, browser User-Agent, and timestamp. No diary entries, personal health details, or Google account information are ever included. The counter honors browser Do Not Track (DNT) and Global Privacy Control (Sec-GPC) signals to opt out of visit logging.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s7Title', message: '7. Third-Party Embeds & External Links' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s7Body',
                message: 'The First Aid page embeds an educational animation hosted on YouTube (Google), and the Resource view links to external websites including epilepsy.org.hk, Facebook, Instagram, and Linktree. Loading embedded media or following external links is subject to the privacy policies and cookie practices of those third-party providers.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s8Title', message: '8. Data Retention, Control & Your Rights' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s8Body',
                message: 'Because personal diary records are stored locally on your device or in your own Google Drive, you remain in full control and may edit, export, clear your browser site data, or delete Google Drive app data at any time. For inquiries or data access/correction requests under Hong Kong\'s Personal Data (Privacy) Ordinance (Cap. 486), please contact EFHK using the details below.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.privacy.s9Title', message: '9. Policy Updates & Prevailing Language' })}</h2>
            <p>
              {t({
                id: 'resource.legal.privacy.s9Body',
                message: 'EFHK may update this Privacy Policy from time to time to reflect feature updates or legal requirements. This Privacy Policy is provided in Traditional Chinese, Simplified Chinese, and English; in the event of any inconsistency or discrepancy between the English and Chinese versions, the English version shall prevail.',
              })}
            </p>
          </>
        ) : (
          <>
            <p className="resource-legal-meta">
              {t({
                id: 'resource.legal.terms.operator',
                message: 'Epilepsy Foundation of Hong Kong (EFHK) · EFHK Epilepsy Toolkit (Be Aware n\' Be Around)',
              })}
            </p>

            <div className="resource-legal-callout resource-legal-callout--warning">
              <p>
                <Trans id="resource.legal.terms.callout">
                  <strong>Important Medical &amp; Emergency Notice:</strong> This application is for educational and personal record-keeping purposes only. It is <strong>not a medical device</strong> and does not replace professional medical advice or emergency services. In a medical emergency, <strong>call 999 (Hong Kong)</strong> or your local emergency number immediately.
                </Trans>
              </p>
            </div>

            <h2>{t({ id: 'resource.legal.terms.s1Title', message: '1. Acceptance of Terms' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s1Body',
                message: 'By accessing, installing, or using the EFHK Epilepsy Toolkit ("Be Aware n\' Be Around") web application and Progressive Web App (PWA) provided by the Epilepsy Foundation of Hong Kong ("EFHK"), you agree to be bound by these Terms of Service. If you do not agree, please discontinue use of the application.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.terms.s2Title', message: '2. About the Application & Intended Use' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s2Body',
                message: 'EFHK is a non-profit charitable organization in Hong Kong dedicated to supporting people with epilepsy, their caregivers, and public education. This free application provides seizure first-aid education (C.A.R.E.), Emergency Mode tools (seizure timer, offline looping voice reminders, emergency call shortcut, and local seizure video capture), an offline-first Epilepsy & Headache Diary with printable summaries, manual backup, optional Google Drive sync, and EFHK resource links.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.terms.s3Title', message: '3. Medical Disclaimer' })}</h2>
            <ul>
              <li>
                <Trans id="resource.legal.terms.s3NoAdvice">
                  <strong>No Medical Advice:</strong> All text, audio prompts, animations, and report templates in this application are provided for general educational and self-management support only. Nothing in this application constitutes medical advice, diagnosis, or treatment, or creates a doctor–patient relationship.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.terms.s3Consult">
                  <strong>Consult Qualified Professionals:</strong> Always seek the advice of your neurologist, physician, or other qualified healthcare provider regarding diagnosis, medication changes, or seizure action plans.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.terms.s3Emergency">
                  <strong>Emergencies:</strong> Never delay seeking emergency medical help because of this application. Call 999 (in Hong Kong) or your local emergency service immediately if a seizure lasts over 5 minutes, repeats without full recovery, involves injury, occurs in water, involves pregnancy or breathing difficulty, is a first-time seizure, or whenever you are in doubt.
                </Trans>
              </li>
            </ul>

            <h2>{t({ id: 'resource.legal.terms.s4Title', message: '4. User Responsibilities & Data Backups' })}</h2>
            <ul>
              <li>
                <Trans id="resource.legal.terms.s4Records">
                  <strong>Accuracy &amp; Security:</strong> You are solely responsible for the accuracy of records you enter, securing access to your device, and maintaining your own backups via local export or optional Google Drive sync. Clearing browser storage, reinstalling the browser, or losing your device may permanently erase unbacked-up local data.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.terms.s4Passphrase">
                  <strong>Encryption Passphrase:</strong> If you enable optional backup encryption, you are solely responsible for remembering your passphrase. EFHK cannot reset passphrases or decrypt encrypted backups.
                </Trans>
              </li>
              <li>
                <Trans id="resource.legal.terms.s4Video">
                  <strong>Respectful Video Capture:</strong> If you use Emergency Mode to record a seizure video for medical consultation, please respect the dignity, consent, and privacy of the individual and share recordings only with appropriate caregivers or healthcare professionals.
                </Trans>
              </li>
            </ul>

            <h2>{t({ id: 'resource.legal.terms.s5Title', message: '5. Third-Party Services & External Links' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s5Body',
                message: 'Optional Google Drive synchronization is governed by Google\'s own Terms of Service and Privacy Policy. Embedded YouTube videos and external links (including EFHK social media channels and Linktree) are provided for convenience; EFHK does not control and is not responsible for the availability, security, or content of third-party platforms.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.terms.s6Title', message: '6. Intellectual Property & Permitted Use' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s6Body',
                message: 'Unless otherwise stated, the EFHK name, logo, first-aid educational copy, voice recordings, and design materials are owned by or licensed to the Epilepsy Foundation of Hong Kong. You are granted a limited, non-exclusive, revocable right to use the application for personal, caregiving, and non-commercial educational purposes. Unauthorized commercial exploitation, modification for misrepresentation, or redistribution of EFHK branding is prohibited.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.terms.s7Title', message: '7. Disclaimer of Warranties & Limitation of Liability' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s7Body',
                message: 'This application is provided free of charge on an "as is" and "as available" basis without warranties of any kind, whether express or implied, including merchantability, fitness for a particular purpose, uninterrupted operation, or error-free storage. To the fullest extent permitted by applicable law, EFHK, its directors, staff, volunteers, and contributors shall not be liable for any direct, indirect, incidental, special, or consequential damages, data loss, or medical outcomes arising from your use of or inability to use the application.',
              })}
            </p>

            <h2>{t({ id: 'resource.legal.terms.s8Title', message: '8. Modifications, Governing Law & Prevailing Language' })}</h2>
            <p>
              {t({
                id: 'resource.legal.terms.s8Body',
                message: 'EFHK may update these Terms of Service or modify or discontinue features of the application at any time. Continued use after changes take effect constitutes acceptance of the revised Terms. These Terms are governed by and construed in accordance with the laws of the Hong Kong Special Administrative Region. These Terms are provided in Traditional Chinese, Simplified Chinese, and English; in the event of any inconsistency or discrepancy between the English and Chinese versions, the English version shall prevail.',
              })}
            </p>
          </>
        )}

        <h2>{t({ id: 'resource.legal.contactTitle', message: 'Contact Us' })}</h2>
        <p>
          {t({
            id: 'resource.legal.contactIntro',
            message: 'If you have any questions regarding this document or the EFHK Epilepsy Toolkit, please contact the Epilepsy Foundation of Hong Kong:',
          })}
        </p>
        <ul className="resource-legal-contact-list">
          <li>
            <strong>{t({ id: 'resource.legal.emailLabel', message: 'Email:' })}</strong>{' '}
            <a href={`mailto:${EFHK_CONTACT_EMAIL}`}>{EFHK_CONTACT_EMAIL}</a>
          </li>
          <li>
            <strong>{t({ id: 'resource.legal.websiteLabel', message: 'Website:' })}</strong>{' '}
            <a href={links.contact} target="_blank" rel="noopener noreferrer">
              {t({ id: 'resource.legal.contactPageLink', message: 'Epilepsy Foundation of Hong Kong — Contact Us' })}
            </a>
          </li>
        </ul>
      </article>
    </SubViewLayout>
  );
}
