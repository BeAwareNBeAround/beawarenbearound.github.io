import { useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { useNavigate } from 'react-router-dom';
import AppVersionDialog from '../components/AppVersionDialog';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { hubKeys } from '../data/mockDashboard';
import { getResourceLinks } from '../data/resourceLinks';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/resource.css';

export default function ResourcePage() {
  const navigate = useNavigate();
  usePageBodyClass('page-resource');
  const { i18n } = useLingui();
  const links = getResourceLinks(i18n.locale);
  const [versionOpen, setVersionOpen] = useState(false);

  const hubButtons = {
    social: t({ id: 'diary.hub.social', message: '🌐 Social media' }),
    events: t({ id: 'diary.hub.events', message: '📅 Latest events' }),
    about: t({ id: 'diary.hub.about', message: 'ℹ️ About us' }),
    courses: t({ id: 'diary.hub.courses', message: '📚 Online courses' }),
    donate: t({ id: 'diary.hub.donate', message: '💖 Donate' }),
    contact: t({ id: 'diary.hub.contact', message: '📞 Contact us' }),
  };

  return (
    <div className="app-container" id="resourceContainer">
      <h1 className="resource-title">
        {t({ id: 'diary.hub', message: 'Epilepsy Foundation of Hong Kong Resource Centre' })}
      </h1>
      <div className="resource-list">
        <a
          href={links.website}
          target="_blank"
          rel="noopener noreferrer"
          className="resource-item resource-item-primary"
        >
          <span>{t({ id: 'resource.website', message: '🏠 Epilepsy Foundation of Hong Kong (Official Website)' })}</span>
          <span aria-hidden="true">➔</span>
        </a>
        {hubKeys.map((key) => {
          const href = links[key];
          if (href) {
            return (
              <a
                key={key}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="resource-item"
              >
                <span>{hubButtons[key]}</span>
                <span aria-hidden="true">➔</span>
              </a>
            );
          }
          if (key === 'social' || key === 'courses') {
            return (
              <button
                key={key}
                type="button"
                className="resource-item"
                onClick={() => navigateWithViewTransition(navigate, `/resource/${key}`, 'vt-slide-in-right')}
              >
                <span>{hubButtons[key]}</span>
                <span aria-hidden="true">➔</span>
              </button>
            );
          }
          return (
            <button key={key} type="button" className="resource-item">
              <span>{hubButtons[key]}</span>
              <span aria-hidden="true">➔</span>
            </button>
          );
        })}
        <a
          href={links.moreLinks}
          target="_blank"
          rel="noopener noreferrer"
          className="resource-item resource-item-linktree"
        >
          <span>{t({ id: 'resource.moreLinks', message: '🔗 More Links' })}</span>
          <span aria-hidden="true">➔</span>
        </a>
      </div>

      <section className="resource-section" aria-labelledby="resource-about-heading">
        <h2 id="resource-about-heading" className="resource-section-title">
          {t({ id: 'resource.aboutToolkit.title', message: 'About EFHK Epilepsy Toolkit' })}
        </h2>
        <div className="resource-list">
          <button
            type="button"
            className="resource-item"
            onClick={() => navigateWithViewTransition(navigate, '/resource/privacy', 'vt-slide-in-right')}
          >
            <span>{t({ id: 'resource.aboutToolkit.privacy', message: '🔒 Application Privacy Policy' })}</span>
            <span aria-hidden="true">➔</span>
          </button>
          <button
            type="button"
            className="resource-item"
            onClick={() => navigateWithViewTransition(navigate, '/resource/terms', 'vt-slide-in-right')}
          >
            <span>{t({ id: 'resource.aboutToolkit.terms', message: '📄 Application Terms of Service' })}</span>
            <span aria-hidden="true">➔</span>
          </button>
          <button
            type="button"
            className="resource-item"
            onClick={() => setVersionOpen(true)}
          >
            <span>{t({ id: 'resource.aboutToolkit.version', message: '🏷️ Version' })}</span>
            <span aria-hidden="true">➔</span>
          </button>
        </div>
      </section>

      {versionOpen && (
        <AppVersionDialog onClose={() => setVersionOpen(false)} />
      )}
    </div>
  );
}
