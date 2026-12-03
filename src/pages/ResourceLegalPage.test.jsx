import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { getResourceLinks } from '../data/resourceLinks';
import { activateLocale, i18n } from '../i18n/setup';

function renderLegalRoute(initialEntry, locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );
}

test('renders Application Privacy Policy with core disclosures, EFHK email, Contact Us link, and English prevailing notice', () => {
  renderLegalRoute('/resource/privacy', 'en');

  expect(document.querySelector('.app-header')).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Resource' })).toHaveAttribute('aria-current', 'page');

  expect(screen.getByText(/beaware-diary/i)).toBeVisible();
  expect(screen.getAllByText(/drive\.appdata/i).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Google API Services User Data Policy/i).length).toBeGreaterThan(0);
  expect(screen.getByText(/Do Not Track/i)).toBeVisible();
  expect(screen.getByText(/English version shall prevail/i)).toBeVisible();

  const emailLink = screen.getByRole('link', { name: 'efhksec@epilepsy.org.hk' });
  expect(emailLink).toHaveAttribute('href', 'mailto:efhksec@epilepsy.org.hk');

  const contactLink = screen.getByRole('link', { name: /Contact Us/i });
  expect(contactLink).toHaveAttribute('href', getResourceLinks('en').contact);
  expect(contactLink).toHaveAttribute('target', '_blank');
  expect(contactLink).toHaveAttribute('rel', 'noopener noreferrer');
});

test('renders Application Terms of Service with medical disclaimer, Hong Kong law, EFHK contact info, and English prevailing notice', () => {
  renderLegalRoute('/resource/terms', 'en');

  expect(document.querySelector('.app-header')).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'Application Terms of Service' })).toBeVisible();
  expect(screen.getByText(/not a medical device/i)).toBeVisible();
  expect(screen.getByText(/call 999 \(Hong Kong\)/i)).toBeVisible();
  expect(screen.getByText(/Hong Kong Special Administrative Region/i)).toBeVisible();
  expect(screen.getByText(/English version shall prevail/i)).toBeVisible();

  expect(screen.getByRole('link', { name: 'efhksec@epilepsy.org.hk' })).toHaveAttribute(
    'href',
    'mailto:efhksec@epilepsy.org.hk',
  );
  expect(screen.getByRole('link', { name: /Contact Us/i })).toHaveAttribute(
    'href',
    getResourceLinks('en').contact,
  );
});

test('top-right language switcher switches Privacy Policy between zh-HK, zh-CN, and en and updates localized Contact Us href', () => {
  renderLegalRoute('/resource/privacy', 'zh-HK');

  expect(screen.getByRole('heading', { level: 1, name: '應用程式私隱政策' })).toBeVisible();
  expect(screen.getByRole('link', { name: /聯絡我們/ })).toHaveAttribute('href', getResourceLinks('zh-HK').contact);

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(screen.getByRole('heading', { level: 1, name: '应用程序隐私政策' })).toBeVisible();
  expect(screen.getByRole('link', { name: /联系我们/ })).toHaveAttribute('href', getResourceLinks('zh-CN').contact);

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();
  expect(screen.getByRole('link', { name: /Contact Us/i })).toHaveAttribute('href', getResourceLinks('en').contact);
});

test('honors ?lang=en query parameter when landing directly and allows switching away via LanguageMenu', () => {
  renderLegalRoute('/resource/privacy?lang=en', 'zh-HK');

  expect(screen.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();
  expect(screen.getByRole('link', { name: /Contact Us/i })).toHaveAttribute('href', getResourceLinks('en').contact);

  fireEvent.click(screen.getByRole('button', { name: 'Language' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '繁體' }));
  expect(screen.getByRole('heading', { level: 1, name: '應用程式私隱政策' })).toBeVisible();
});

test('Back button returns to /resource', () => {
  renderLegalRoute('/resource/terms', 'zh-HK');

  fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
  expect(screen.getByRole('heading', { level: 1, name: '香港腦癇基金會 資源中心' })).toBeVisible();
});
