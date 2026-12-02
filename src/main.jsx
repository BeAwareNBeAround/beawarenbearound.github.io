import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '@lingui/react';
import App from './App';
import { i18n } from './i18n/setup';
import { initPwaUpdates } from './services/pwa';
import './styles.css';

initPwaUpdates();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <I18nProvider i18n={i18n}>
      <App />
    </I18nProvider>
  </StrictMode>,
);
