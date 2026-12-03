import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { APP_LOCALES } from '../i18n/setup';
import './LanguageMenu.css';

export function LanguageMenu({
  language,
  onLanguageChange,
  hidden = false,
  compact = false,
}) {
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef(null);

  if (hidden && langMenuOpen) {
    setLangMenuOpen(false);
  }

  useEffect(() => {
    if (!langMenuOpen) {
      return;
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setLangMenuOpen(false);
      }
    };
    const handlePointerDown = (event) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [langMenuOpen]);

  return (
    <div className={`lang-menu${compact ? ' lang-menu--compact' : ''}`} ref={langMenuRef}>
      <button
        type="button"
        className="lang-menu-toggle"
        aria-label={t({ id: 'language.selectorLabel', message: 'Language' })}
        aria-haspopup="menu"
        aria-expanded={langMenuOpen}
        onClick={() => setLangMenuOpen(!langMenuOpen)}
      >
        <svg
          aria-hidden="true"
          width={compact ? '18' : '20'}
          height={compact ? '18' : '20'}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </svg>
      </button>
      {langMenuOpen && (
        <div
          className="lang-menu-dropdown"
          role="menu"
          aria-label={t({ id: 'language.selectorLabel', message: 'Language' })}
        >
          {Object.entries(APP_LOCALES).map(([code, { selectorLabel }]) => (
            <button
              key={code}
              type="button"
              role="menuitem"
              className={`lang-menu-item ${language === code ? 'active' : ''}`}
              aria-current={language === code ? 'true' : undefined}
              onClick={() => {
                onLanguageChange(code);
                setLangMenuOpen(false);
              }}
            >
              {selectorLabel}
              {language === code && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
