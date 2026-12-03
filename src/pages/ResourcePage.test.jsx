import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { getResourceLinks } from '../data/resourceLinks';
import { activateLocale, i18n } from '../i18n/setup';

function renderResource(locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/resource']}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );
}

test('renders EFHK Resource Centre links and the About EFHK Epilepsy Toolkit section', () => {
  const { container } = renderResource('zh-HK');
  const expected = getResourceLinks('zh-HK');

  expect(screen.getByRole('link', { name: '資源' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('heading', { name: '香港腦癇基金會 資源中心' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 2, name: '關於「腦癎錦囊」' })).toBeVisible();

  const linkExpectations = [
    [/香港腦癎基金會/, expected.website],
    [/📅 最新活動/, expected.events],
    [/ℹ️ 關於我們/, expected.about],
    [/💖 捐款支持/, expected.donate],
    [/📞 聯絡我們/, expected.contact],
    [/更多連結/, expected.moreLinks],
  ];

  for (const [name, href] of linkExpectations) {
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }

  expect(screen.getByRole('button', { name: /🌐 社交媒體/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /📚 網上課程/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /🔒 應用程式私隱政策/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /📄 應用程式使用條款/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /🏷️ 版本/ })).toBeVisible();
  expect(container.querySelectorAll('.resource-list .resource-item')).toHaveLength(11);
});

test.each([
  [
    'zh-CN',
    '资源',
    {
      aboutSection: '关于「癫痫锦囊」',
      website: /香港脑痫基金会 \(官方网站\)/,
      events: /📅 最新活动/,
      about: /ℹ️ 关于我们/,
      donate: /💖 捐款支持/,
      contact: /📞 联系我们/,
      moreLinks: /更多链接/,
      social: /🌐 社交媒体/,
      courses: /📚 网上课程/,
      privacy: /🔒 应用程序隐私政策/,
      terms: /📄 应用程序使用条款/,
      version: /🏷️ 版本/,
    },
  ],
  [
    'en',
    'Resource',
    {
      aboutSection: 'About EFHK Epilepsy Toolkit',
      website: /Epilepsy Foundation of Hong Kong \(Official Website\)/,
      events: /📅 Latest events/,
      about: /ℹ️ About us/,
      donate: /💖 Donate/,
      contact: /📞 Contact us/,
      moreLinks: /More Links/,
      social: /🌐 Social media/,
      courses: /📚 Online courses/,
      privacy: /🔒 Application Privacy Policy/,
      terms: /📄 Application Terms of Service/,
      version: /🏷️ Version/,
    },
  ],
])('localizes Resource view labels, About section, and EFHK URLs in %s', (locale, tabName, labels) => {
  renderResource(locale);
  const expected = getResourceLinks(locale);

  expect(screen.getByRole('link', { name: tabName })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('heading', { level: 2, name: labels.aboutSection })).toBeVisible();
  expect(screen.getByRole('link', { name: labels.website })).toHaveAttribute('href', expected.website);
  expect(screen.getByRole('link', { name: labels.events })).toHaveAttribute('href', expected.events);
  expect(screen.getByRole('link', { name: labels.about })).toHaveAttribute('href', expected.about);
  expect(screen.getByRole('link', { name: labels.donate })).toHaveAttribute('href', expected.donate);
  expect(screen.getByRole('link', { name: labels.contact })).toHaveAttribute('href', expected.contact);
  expect(screen.getByRole('link', { name: labels.moreLinks })).toHaveAttribute('href', expected.moreLinks);
  expect(screen.getByRole('button', { name: labels.social })).toBeVisible();
  expect(screen.getByRole('button', { name: labels.courses })).toBeVisible();
  expect(screen.getByRole('button', { name: labels.privacy })).toBeVisible();
  expect(screen.getByRole('button', { name: labels.terms })).toBeVisible();
  expect(screen.getByRole('button', { name: labels.version })).toBeVisible();
});

test('updates EFHK link hrefs immediately when switching locale in AppHeader', () => {
  renderResource('zh-HK');
  expect(screen.getByRole('link', { name: /ℹ️ 關於我們/ })).toHaveAttribute('href', getResourceLinks('zh-HK').about);

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(screen.getByRole('link', { name: /ℹ️ About us/ })).toHaveAttribute('href', getResourceLinks('en').about);
  expect(screen.getByRole('link', { name: /Epilepsy Foundation of Hong Kong \(Official Website\)/ })).toHaveAttribute(
    'href',
    getResourceLinks('en').website,
  );
  expect(screen.getByRole('heading', { level: 2, name: 'About EFHK Epilepsy Toolkit' })).toBeVisible();
});

test('navigates to the Social media sub-view when clicking Social media', () => {
  renderResource('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: /🌐 社交媒體/ }));
  expect(screen.getByRole('heading', { level: 1, name: '社交媒體' })).toBeVisible();
  expect(screen.getByRole('link', { name: /Facebook/ })).toHaveAttribute('href', 'https://www.facebook.com/EFHK.org');
  expect(screen.getByRole('link', { name: /Instagram/ })).toHaveAttribute('href', 'https://instagram.com/efhkorg');
});

test('navigates to the Online courses coming-soon sub-view when clicking Online courses', () => {
  renderResource('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: /📚 網上課程/ }));
  expect(screen.getByRole('heading', { level: 1, name: '網上課程' })).toBeVisible();
  expect(screen.getByText('即將推出')).toBeVisible();
});

test('navigates to Application Privacy Policy and Terms of Service sub-views', () => {
  renderResource('en');

  fireEvent.click(screen.getByRole('button', { name: /🔒 Application Privacy Policy/ }));
  expect(screen.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '← Back' }));
  expect(screen.getByRole('heading', { level: 2, name: 'About EFHK Epilepsy Toolkit' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: /📄 Application Terms of Service/ }));
  expect(screen.getByRole('heading', { level: 1, name: 'Application Terms of Service' })).toBeVisible();
});

test('opens the Version dialog with version string, build timestamp, and copy button', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  renderResource('en');

  fireEvent.click(screen.getByRole('button', { name: /🏷️ Version/ }));
  expect(screen.getByRole('heading', { level: 2, name: 'Application Version' })).toBeVisible();
  expect(screen.getByTestId('app-version-string').textContent.trim().length).toBeGreaterThan(0);
  expect(screen.getByTestId('app-build-timestamp').textContent.trim().length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(document.getElementById('app-version-dialog')).toBeNull();
});
