import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';

function renderCourses(locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/resource/courses']}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );
}

test('renders the Online courses coming-soon sub-view with SubViewHeader, Back button, and hides AppHeader', () => {
  const { container } = renderCourses('zh-HK');

  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.subview-header')).not.toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: '網上課程' })).toBeVisible();
  expect(screen.getByRole('button', { name: '← 返回' })).toBeVisible();
  expect(screen.getByText('即將推出')).toBeVisible();
  expect(screen.getByRole('link', { name: '資源' })).toHaveAttribute('aria-current', 'page');
});

test('navigates back to /resource when clicking the Back button', () => {
  renderCourses('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
  expect(screen.getByRole('heading', { name: '香港腦癇基金會 資源中心' })).toBeVisible();
});

test.each([
  ['zh-CN', '网上课程', '← 返回', '即将推出'],
  ['en', 'Online courses', '← Back', 'Coming soon'],
])('localizes the Online courses sub-view in %s', (locale, title, backLabel, comingSoon) => {
  renderCourses(locale);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
  expect(screen.getByRole('button', { name: backLabel })).toBeVisible();
  expect(screen.getByText(comingSoon)).toBeVisible();
});
