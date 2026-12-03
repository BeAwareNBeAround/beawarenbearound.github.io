import { t } from '@lingui/core/macro';
import { LanguageMenu } from './LanguageMenu';
import './AppHeader.css';

const logoUrl = 'https://epilepsy.org.hk/wp-content/uploads/elementor/thumbs/EFHK-abb-Logo-Ver-%E5%9C%93%E5%BA%95-rsi4tzw9b949vi84j6y5gkdzbj2s5xn3mit7czgz2g.png';

export function AppHeader({
  language,
  onLanguageChange,
  onNavigateHome,
  hidden = false,
  emergencyMode = false,
  onBack,
}) {
  function handleHomeClick(event) {
    if (
      event.button !== 0
      || event.metaKey
      || event.ctrlKey
      || event.shiftKey
      || event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (emergencyMode && onBack) {
      onBack();
      return;
    }
    if (onNavigateHome) {
      onNavigateHome();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  return (
    <header className={`app-header${hidden ? ' is-hidden' : ''}`}>
      <div className="app-header-inner">
        {emergencyMode && (
          <button
            type="button"
            className="app-header-back-btn"
            aria-label={t({ id: 'emergency.back', message: 'Back' })}
            onClick={onBack}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </button>
        )}
        <a href="./" className="app-header-home-link" onClick={handleHomeClick}>
          <img
            src={logoUrl}
            alt={t({ id: 'organization.logoAlt', message: 'Epilepsy Foundation of Hong Kong' })}
            className="app-header-logo"
          />
          <span className="app-header-title">
            {t({ id: 'header.brandTitle', message: 'EFHK Epilepsy Toolkit' })}
          </span>
          {emergencyMode && (
            <span className="app-header-emergency-pill">
              {t({ id: 'emergency.badge', message: 'EMERGENCY' })}
            </span>
          )}
        </a>

        <LanguageMenu
          language={language}
          onLanguageChange={onLanguageChange}
          hidden={hidden}
        />
      </div>
    </header>
  );
}
