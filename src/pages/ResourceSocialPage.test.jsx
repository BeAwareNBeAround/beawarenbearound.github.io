import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';

function renderSocial(locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/resource/social']}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );
}

test('renders the Social Media sub-view with SubViewHeader, Back button, Facebook and Instagram links, and hides AppHeader', () => {
  const { container } = renderSocial('zh-HK');

  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.subview-header')).not.toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: '社交媒體' })).toBeVisible();
  expect(screen.getByRole('button', { name: '← 返回' })).toBeVisible();
  expect(screen.getByRole('link', { name: '資源' })).toHaveAttribute('aria-current', 'page');

  const fbLink = screen.getByRole('link', { name: /Facebook/ });
  expect(fbLink).toHaveAttribute('href', 'https://www.facebook.com/EFHK.org');
  expect(fbLink).toHaveAttribute('target', '_blank');
  expect(fbLink).toHaveAttribute('rel', 'noopener noreferrer');
  expect(fbLink.querySelector('svg[data-social-icon="facebook"]')).not.toBeNull();

  const igLink = screen.getByRole('link', { name: /Instagram/ });
  expect(igLink).toHaveAttribute('href', 'https://instagram.com/efhkorg');
  expect(igLink).toHaveAttribute('target', '_blank');
  expect(igLink).toHaveAttribute('rel', 'noopener noreferrer');
  expect(igLink.querySelector('svg[data-social-icon="instagram"]')).not.toBeNull();

  expect(container.querySelectorAll('.resource-list .resource-item')).toHaveLength(2);
});

test('navigates back to /resource when clicking the Back button', () => {
  renderSocial('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
  expect(screen.getByRole('heading', { name: '香港腦癇基金會 資源中心' })).toBeVisible();
});

test.each([
  ['zh-CN', '社交媒体', '← 返回'],
  ['en', 'Social media', '← Back'],
])('localizes the Social Media sub-view header in %s', (locale, title, backLabel) => {
  renderSocial(locale);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
  expect(screen.getByRole('button', { name: backLabel })).toBeVisible();
});
