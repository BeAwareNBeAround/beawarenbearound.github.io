import { expect, test } from '@playwright/test';
import { mockCounterRoute } from './mock-counter.js';

test('4-tab bottom nav fits cleanly at 320px and 375px and navigates to /emergency', async ({ page }) => {
  mockCounterRoute(page, { initialTotal: 12544 });

  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');

    const geometry = await page.evaluate(() => {
      const nav = document.querySelector('.bottom-nav');
      const tabs = [...nav.querySelectorAll('.bottom-nav-tab')];
      const navRect = nav.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        navRight: navRect.right,
        tabs: tabs.map((tab) => {
          const r = tab.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, href: tab.getAttribute('href') };
        }),
      };
    });

    expect(geometry.scrollWidth).toBeLessThanOrEqual(width);
    expect(geometry.tabs).toHaveLength(4);
    expect(geometry.tabs[3].href).toBe('/emergency');
    for (const tab of geometry.tabs) {
      expect(tab.left).toBeGreaterThanOrEqual(0);
      expect(tab.right).toBeLessThanOrEqual(geometry.navRight + 1);
      expect(Math.abs(tab.top - geometry.tabs[0].top)).toBeLessThanOrEqual(1);
    }
  }

  await page.getByRole('link', { name: '緊急' }).click();
  await expect(page).toHaveURL(/\/emergency$/);
  await expect(page.locator('.bottom-nav')).toHaveCount(0);
});

test('direct /emergency load hides bottom nav and guards exit with Back confirmation dialog', async ({ page }) => {
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.setViewportSize({ width: 375, height: 812 });

  const response = await page.goto('/emergency');
  expect(response.status()).toBe(200);
  await expect(page.locator('.bottom-nav')).toHaveCount(0);
  await expect(page.getByText('緊急模式')).toBeVisible();

  await page.getByRole('button', { name: '返回' }).click();
  const dialog = page.getByRole('dialog', { name: '退出緊急模式？' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused();

  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/emergency$/);

  await page.getByRole('button', { name: '返回' }).click();
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page.getByRole('heading', { name: "Be Aware n' Be Around" })).toBeVisible();
  await expect(page.locator('.bottom-nav')).toBeVisible();
});

test('timer, tiles, 5-minute alert, video preview modal, tel:999, and English 375px header layout work', async ({ page }) => {
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.clock.install({ time: new Date('2026-12-02T10:00:00Z') });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/emergency');

  // Switch to English and verify single-row bottom playback bar fits at 375px with no top red header.
  await page.getByRole('button', { name: '語言' }).click();
  await page.getByRole('menuitem', { name: 'EN', exact: true }).click();
  await expect(page.locator('.emergency-loop-header')).toHaveCount(0);
  await expect(page.locator('.emergency-playback-bar')).toBeVisible();

  const barBounds = await page.evaluate(() => {
    const bar = document.querySelector('.emergency-playback-bar').getBoundingClientRect();
    const children = [...document.querySelectorAll('.emergency-playback-bar > *')].map((el) => el.getBoundingClientRect());
    return {
      barRight: bar.right,
      scrollWidth: document.documentElement.scrollWidth,
      allInside: children.every((r) => r.left >= bar.left - 1 && r.right <= bar.right + 1),
    };
  });
  expect(barBounds.scrollWidth).toBeLessThanOrEqual(375);
  expect(barBounds.allInside).toBe(true);

  // Start timer: always enables loop (dot visible) and advances past 5 minutes.
  await page.getByRole('button', { name: /Start Seizure Timer/ }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(page.locator('.emergency-pb-loop-dot')).toBeVisible();
  await page.clock.runFor(305000);
  await expect(page.locator('.emergency-timer-display')).toHaveText('05:05');
  await expect(page.locator('body')).toHaveClass(/is-alert-5min/);
  await expect(page.getByText('🚨 OVER 5 MINUTES — EMERGENCY')).toBeVisible();

  // Verify tel:999 link.
  await expect(page.getByRole('link', { name: /CALL 999 AMBULANCE/ })).toHaveAttribute('href', 'tel:999');

  // Capture a fixture video and verify native preview modal.
  await page.locator('input[type="file"]').setInputFiles({
    name: 'seizure.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('mock-mp4'),
  });
  const videoDialog = page.getByRole('dialog', { name: '📹 Seizure Video Recorded' });
  await expect(videoDialog).toBeVisible();
  await expect(videoDialog.getByRole('link', { name: 'Save Video' })).toHaveAttribute('download', /^EFHK-seizure-\d{8}-\d{4}\.mp4$/);
  await videoDialog.getByRole('button', { name: 'Back' }).click();
  await expect(videoDialog).toHaveCount(0);
});
