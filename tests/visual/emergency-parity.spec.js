import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { mockCounterRoute } from '../e2e/mock-counter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_URL = 'https://epilepsy.org.hk/wp-content/uploads/elementor/thumbs/EFHK-abb-Logo*';
const logoBody = fs.readFileSync(path.join(__dirname, 'fixtures', 'efhk-logo.png'));

function mockExternalRequests(page) {
  mockCounterRoute(page, { initialTotal: 12544 });
  page.route(LOGO_URL, (route) => {
    route.fulfill({ status: 200, contentType: 'image/png', body: logoBody });
  });
}

test.describe('emergency mode mobile layouts', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test.use({ locale: 'en-US' });

  for (const language of [
    { selector: '繁體', snapshot: 'emergency-zh-hk-375.png' },
    { selector: '简体', snapshot: 'emergency-zh-cn-375.png' },
    { selector: 'EN', snapshot: 'emergency-en-375.png' },
  ]) {
    test(`captures emergency mode in ${language.selector}`, async ({ page }) => {
      mockExternalRequests(page);
      await page.goto('/emergency');
      await page.getByRole('button', { name: '語言' }).click();
      await page.getByRole('menuitem', { name: language.selector, exact: true }).click();

      await expect(page).toHaveScreenshot(language.snapshot, {
        fullPage: true,
        animations: 'disabled',
        maxDiffPixelRatio: 0.01,
      });
    });
  }

  test('captures emergency mode 5-minute alert state', async ({ page }) => {
    mockExternalRequests(page);
    await page.clock.install({ time: new Date('2026-12-02T10:00:00Z') });
    await page.goto('/emergency');

    await page.getByRole('button', { name: /開始發作計時/ }).click();
    await page.clock.runFor(305000);
    await expect(page.locator('.emergency-timer-display')).toHaveText('05:05');

    await expect(page).toHaveScreenshot('emergency-alert-5min-375.png', {
      fullPage: true,
      animations: 'disabled',
      maxDiffPixelRatio: 0.01,
    });
  });
});
