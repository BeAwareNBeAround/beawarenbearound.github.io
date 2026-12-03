import { expect, test } from '@playwright/test';

const RECORDING_NAMES = ['track1', 'track2', 'track3', 'track4'];
const RECORDING_LOCALES = ['zh-HK', 'zh-CN', 'en'];

test('serves the generated manifest and service worker', async ({ page, request }) => {
  await page.goto('/');

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();

  const manifest = await request.get(manifestHref);
  expect(manifest.ok()).toBeTruthy();
  expect(await manifest.json()).toMatchObject({
    name: "香港腦癇基金會 - 守望相助 (EFHK Be Aware n' Be Around)",
    display: 'standalone',
  });

  const serviceWorker = await request.get('/sw.js');
  expect(serviceWorker.ok()).toBeTruthy();
});

test('precaches every locale recording under a relative asset path', async ({ request }) => {
  const response = await request.get('/sw.js');
  expect(response.ok()).toBeTruthy();
  const swSource = await response.text();

  // The build keeps the app's relative base ('./'), so recordings must be
  // precached relative to the service-worker scope, never as absolute paths.
  for (const name of RECORDING_NAMES) {
    for (const locale of RECORDING_LOCALES) {
      expect(swSource).toContain(`"resources/${name}-${locale}.mp3"`);
    }
  }
  expect(swSource).not.toContain('"/resources/');
  expect(swSource).toContain('icon-192.png');
  expect(swSource).toContain('icon-512.png');
  expect(swSource).toContain('skipWaiting');
  expect(swSource).toContain('clientsClaim');
  expect(swSource).toContain('cleanupOutdatedCaches');
  expect(swSource).toContain('sw-range-requests.js');

  const rangeScript = await request.get('/sw-range-requests.js');
  expect(rangeScript.ok()).toBeTruthy();

  const urls = [...swSource.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(urls).size).toBe(urls.length);
});

test('serves 206 Partial Content with Content-Range for precached audio and supports offline seeking and SW-bypass fallback', async ({ page, context }) => {
  await page.goto('/');

  const expectedPaths = RECORDING_NAMES.flatMap((name) => RECORDING_LOCALES.map((locale) => `/resources/${name}-${locale}.mp3`));
  await expect
    .poll(async () => page.evaluate(async (paths) => {
      const registration = await navigator.serviceWorker.ready;
      if (!registration.active || !navigator.serviceWorker.controller) return 0;
      const cached = new Set();
      for (const cacheName of await caches.keys()) {
        const cache = await caches.open(cacheName);
        for (const request of await cache.keys()) cached.add(new URL(request.url).pathname);
      }
      return paths.filter((path) => cached.has(path)).length;
    }, expectedPaths), { timeout: 20000 })
    .toBe(expectedPaths.length);

  // Go offline WITHOUT reloading (matching real user flow after initial load).
  await context.setOffline(true);
  await page.route('**/resources/*.mp3', (route) => route.abort());

  // 1. Verify Safari/WebKit Range probe (bytes=0-1) returns 206 Partial Content.
  const probe = await page.evaluate(async () => {
    const res = await fetch('/resources/track1-zh-HK.mp3', { headers: { Range: 'bytes=0-1' } });
    const buf = await res.arrayBuffer();
    return {
      status: res.status,
      contentRange: res.headers.get('content-range'),
      acceptRanges: res.headers.get('accept-ranges'),
      contentLength: res.headers.get('content-length'),
      byteLength: buf.byteLength,
    };
  });
  expect(probe.status).toBe(206);
  expect(probe.contentRange).toMatch(/^bytes 0-1\/\d+$/);
  expect(probe.acceptRanges).toBe('bytes');
  expect(probe.contentLength).toBe('2');
  expect(probe.byteLength).toBe(2);

  // 2. Verify playback & seeking work offline without reloading.
  await page.locator('.playlist-row-1').click();
  await expect(page.locator('.button-1')).toHaveClass(/playing/, { timeout: 20000 });
  await page.locator('.playlist-seek-range').fill('10');
  await page.locator('.playlist-seek-range').dispatchEvent('change');
  await expect
    .poll(async () => {
      const text = await page.getAttribute('.playlist-seek-range', 'aria-valuetext');
      const match = /^(\d+):(\d{2})\s*\//.exec(text || '');
      return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
    }, { timeout: 10000 })
    .toBeGreaterThanOrEqual(9);

  // 3. Simulate Hard Reload / SW bypass while offline: audio must still play
  // by falling back to Cache Storage via a memoized blob: URL.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setBypassServiceWorker', { bypass: true });
  await page.locator('.button-2').click();
  await expect(page.locator('.button-2')).toHaveClass(/playing/, { timeout: 20000 });
  const max2 = Number(await page.getAttribute('.playlist-seek-range', 'max'));
  expect(Number.isFinite(max2)).toBe(true);
  expect(max2).toBeGreaterThan(0);
  await cdp.send('Network.setBypassServiceWorker', { bypass: false });
});

test('plays a cached recording after the service worker activates offline', async ({ page, context }) => {
  await page.goto('/');

  // Activation evidence: the SW is active and every locale recording has been
  // precached (workbox keys carry a revision query, so compare pathnames).
  const expectedPaths = RECORDING_NAMES.flatMap((name) => RECORDING_LOCALES.map((locale) => `/resources/${name}-${locale}.mp3`));
  await expect
    .poll(async () => page.evaluate(async (paths) => {
      const registration = await navigator.serviceWorker.ready;
      if (!registration.active) return 0;
      const cached = new Set();
      for (const cacheName of await caches.keys()) {
        const cache = await caches.open(cacheName);
        for (const request of await cache.keys()) cached.add(new URL(request.url).pathname);
      }
      return paths.filter((path) => cached.has(path)).length;
    }, expectedPaths), { timeout: 20000 })
    .toBe(expectedPaths.length);

  await context.setOffline(true);
  // A recording request that reached the network would be aborted here, so a
  // successful playback proves the service-worker precache answered it.
  await page.route('**/resources/*.mp3', (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('heading', { name: "Be Aware n' Be Around" })).toBeVisible();

  // Playback runs entirely from the precached recording: the browser reports a
  // real playing event and a finite duration with the network switched off.
  await page.locator('.playlist-row-1').click();
  await expect(page.locator('.button-1')).toHaveClass(/playing/, { timeout: 20000 });
  const max = Number(await page.getAttribute('.playlist-seek-range', 'max'));
  expect(Number.isFinite(max)).toBe(true);
  expect(max).toBeGreaterThan(0);
  await expect(page.locator('.playlist-seek-range')).toHaveAttribute('aria-valuetext', /\/ [1-9]|\d+:[0-5]\d$/);

  // Also verify offline audio playback on /emergency/ (trailing slash): route-safe
  // /resources/... URLs must hit the precache rather than resolving to /emergency/resources/.
  await page.goto('/emergency/');
  await expect(page.getByRole('button', { name: /錄影發作過程（可供醫生參考）/ })).toBeVisible();
  await page.getByRole('button', { name: /守 守候計時/ }).click();
  await expect
    .poll(async () => Number(await page.getAttribute('.emergency-pb-slider', 'max')), { timeout: 20000 })
    .toBeGreaterThan(0);
});
