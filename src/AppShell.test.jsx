import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { AppRoutes } from './App';
import { resolveRouterBasename } from './utils/routerBase';
import { activateLocale, i18n } from './i18n/setup';

function stubCounter(initialTotal = 12544) {
  let total = initialTotal;
  const requests = [];
  const stub = vi.fn(async (input, init = {}) => {
    const url = String(input);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url, method, body });
    if (method === 'POST' && body && body.action === 'click') {
      total += 1;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: 'success', metrics: { total_views: total, unique_views: total } }),
    };
  });
  vi.stubGlobal('fetch', stub);
  return { requests };
}

// Test-only navigation buttons standing in for the future BottomNav tabs.
function NavHarness() {
  const navigate = useNavigate();
  return (
    <div>
      <button onClick={() => navigate('/other')}>go-other</button>
      <button onClick={() => navigate('/')}>go-home</button>
    </div>
  );
}

function renderShell(initialEntries = ['/'], { harness = false } = {}) {
  const counter = stubCounter();
  activateLocale('zh-HK');
  return {
    counter,
    ...render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={initialEntries}>
          {harness && <NavHarness />}
          <AppRoutes />
        </MemoryRouter>
      </I18nProvider>,
    ),
  };
}

// A visit POST is the mount-time analytics POST: log:true without an action.
const visitPosts = (requests) =>
  requests.filter((request) => request.method === 'POST' && request.body && request.body.log && !request.body.action);

test('renders the first-aid page at the / route', async () => {
  renderShell(['/']);

  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
});

test('a legacy /diary/event-log link lands on the event menu', async () => {
  // M18 renamed the menu to /diary/event; links saved from the deployed
  // main build (which served the menu at /diary/event-log) must keep working.
  renderShell(['/diary/event-log']);

  expect(document.getElementById('btn-attack')).toBeInTheDocument();
  expect(document.getElementById('btn-health')).toBeInTheDocument();
});

test('the full entries list hides the app header but keeps the Diary tab active', async () => {
  const { container } = renderShell(['/diary/entries']);

  expect(await screen.findByText('全部記錄')).toBeInTheDocument();
  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.bottom-nav a[href="/diary"]')).toHaveAttribute('aria-current', 'page');
});

test('the entry detail view hides the app header and reports the missing record', async () => {
  const { container } = renderShell(['/diary/entry/unknown-id']);

  // AppShell suites use the real service against the empty fake store: an id
  // that was never stored lands on the localized not-found line.
  expect(await screen.findByText('找不到此記錄。')).toBeInTheDocument();
  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.subview-header')).not.toBeNull();
  expect(container.querySelector('.bottom-nav a[href="/diary"]')).toHaveAttribute('aria-current', 'page');
});

test('the personal medical profile sub-view hides the app header and keeps the Diary tab active', async () => {
  const { container } = renderShell(['/diary/profile']);

  expect(await screen.findByRole('heading', { name: '個人醫療檔案' })).toBeInTheDocument();
  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.subview-header')).not.toBeNull();
  expect(container.querySelector('.bottom-nav a[href="/diary"]')).toHaveAttribute('aria-current', 'page');
});

test('a trailing slash on /diary/ still shows the shared app header', async () => {
  const { container } = renderShell(['/diary/']);

  expect(await screen.findByRole('heading', { name: '腦癇及頭痛追蹤' })).toBeInTheDocument();
  expect(container.querySelector('.app-header')).not.toBeNull();
});

test('logs exactly one visit POST per app load across route changes', async () => {
  const { counter } = renderShell(['/'], { harness: true });

  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
  expect(visitPosts(counter.requests)).toHaveLength(1);

  // Leave and return to the first-aid route (stand-in for tab switches).
  fireEvent.click(screen.getByRole('button', { name: 'go-other' }));
  expect(screen.queryByRole('heading', { name: "Be Aware n' Be Around" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'go-home' }));
  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();

  // The counter is hoisted to the shell: remounting the page must not
  // re-POST the visit (PLAN06 decision 9).
  expect(visitPosts(counter.requests)).toHaveLength(1);
});

test('renders the bottom nav on every route with the active tab marked', async () => {
  renderShell(['/']);

  const firstAidTab = await screen.findByRole('link', { name: '指南' });
  const diaryTab = screen.getByRole('link', { name: '日記' });
  const resourceTab = screen.getByRole('link', { name: '資源' });
  const emergencyTab = screen.getByRole('link', { name: '緊急' });
  expect(firstAidTab).toHaveAttribute('aria-current', 'page');
  expect(diaryTab).not.toHaveAttribute('aria-current');
  expect(resourceTab).not.toHaveAttribute('aria-current');
  expect(emergencyTab).not.toHaveAttribute('aria-current');
  expect(emergencyTab).toHaveAttribute('href', '/emergency');
  expect(firstAidTab.querySelector('svg')).toBeInTheDocument();
  expect(diaryTab.querySelector('svg')).toBeInTheDocument();
  expect(resourceTab.querySelector('svg')).toBeInTheDocument();
  expect(emergencyTab.querySelector('svg')).toBeInTheDocument();
});

test('switches to the diary dashboard and back via the bottom nav without re-counting the visit', async () => {
  const { counter } = renderShell(['/']);

  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
  expect(visitPosts(counter.requests)).toHaveLength(1);

  fireEvent.click(screen.getByRole('link', { name: '日記' }));
  expect(await screen.findByRole('heading', { name: '腦癇及頭痛追蹤' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '日記' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: '指南' })).not.toHaveAttribute('aria-current');

  fireEvent.click(screen.getByRole('link', { name: '指南' }));
  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
  expect(visitPosts(counter.requests)).toHaveLength(1);
});

test('renders the shared app header on the diary route too and navigates Home when clicking the brand link', async () => {
  renderShell(['/diary']);

  expect(await screen.findByRole('heading', { name: '腦癇及頭痛追蹤' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '語言' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('link', { name: /腦癎錦囊/ }));
  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
});

test('localizes the bottom tab labels when the app language changes', async () => {
  renderShell(['/']);

  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '简体' }));
  expect(screen.getByRole('link', { name: '指南' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '日记' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '资源' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '紧急' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '语言' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'EN' }));
  expect(screen.getByRole('link', { name: 'First Aid' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Diary' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Resource' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Emergency' })).toBeInTheDocument();
});

test('auto-hides the header and bottom nav on downward scroll, closes any open language menu, and reveals them after scrolling up at least 5vh', async () => {
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true, writable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  renderShell(['/']);

  const header = await screen.findByRole('banner');
  const bottomNav = screen.getByRole('navigation', { name: '指南及日記' });
  expect(header).not.toHaveClass('is-hidden');
  expect(bottomNav).not.toHaveClass('is-hidden');

  // Open the language menu, then scroll down.
  fireEvent.click(screen.getByRole('button', { name: '語言' }));
  expect(screen.getByRole('menuitem', { name: 'EN' })).toBeInTheDocument();

  window.scrollY = 150;
  fireEvent.scroll(window);

  expect(header).toHaveClass('is-hidden');
  expect(bottomNav).toHaveClass('is-hidden');
  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();

  // Scroll up by 20px (< 5vh = 40px): still hidden.
  window.scrollY = 130;
  fireEvent.scroll(window);
  expect(header).toHaveClass('is-hidden');
  expect(bottomNav).toHaveClass('is-hidden');

  // Scroll up to 110 (total 40px >= 5vh): both reappear, and the menu stays closed.
  window.scrollY = 110;
  fireEvent.scroll(window);
  expect(header).not.toHaveClass('is-hidden');
  expect(bottomNav).not.toHaveClass('is-hidden');
  expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
});

test('emergency mode hides the bottom nav, keeps the header pinned, and confirms before quitting via Back', async () => {
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true, writable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true, writable: true });
  const { container, counter } = renderShell(['/']);

  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: '緊急' }));

  expect(container.querySelector('.bottom-nav')).toBeNull();
  const header = screen.getByRole('banner');
  expect(screen.getByText('緊急模式')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument();

  // Scrolling down must not hide the top bar in emergency mode.
  window.scrollY = 200;
  fireEvent.scroll(window);
  expect(header).not.toHaveClass('is-hidden');

  // Clicking Back opens a native confirmation dialog with Cancel focused.
  fireEvent.click(screen.getByRole('button', { name: '返回' }));
  const dialog = screen.getByRole('dialog', { name: '退出緊急模式？' });
  expect(dialog).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus();

  // Cancelling keeps the user in emergency mode.
  fireEvent.click(screen.getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('緊急模式')).toBeInTheDocument();

  // Confirming quits emergency mode and returns to the previous route without extra visit POST.
  fireEvent.click(screen.getByRole('button', { name: '返回' }));
  fireEvent.click(screen.getByRole('button', { name: '退出' }));
  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
  expect(container.querySelector('.bottom-nav')).not.toBeNull();
  expect(visitPosts(counter.requests)).toHaveLength(1);
});

test('quitting emergency mode when opened directly falls back to /', async () => {
  renderShell(['/emergency']);

  fireEvent.click(await screen.findByRole('button', { name: '返回' }));
  fireEvent.click(screen.getByRole('button', { name: '退出' }));
  expect(await screen.findByRole('heading', { name: "Be Aware n' Be Around" })).toBeInTheDocument();
});

test('resolveRouterBasename defaults to "/" and normalizes subfolder base paths', () => {
  expect(resolveRouterBasename(undefined)).toBe('/');
  expect(resolveRouterBasename('')).toBe('/');
  expect(resolveRouterBasename('/')).toBe('/');
  expect(resolveRouterBasename('./')).toBe('/');
  expect(resolveRouterBasename('/BeAwareNBeAround/')).toBe('/BeAwareNBeAround');
  expect(resolveRouterBasename('BeAwareNBeAround/')).toBe('/BeAwareNBeAround');
  expect(resolveRouterBasename('/BeAwareNBeAround')).toBe('/BeAwareNBeAround');
});
