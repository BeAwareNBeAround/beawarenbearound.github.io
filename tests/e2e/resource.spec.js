import { expect, test } from '@playwright/test';
import { mockCounterRoute } from './mock-counter.js';

test('Resource view renders locale-specific EFHK links, untargeted Online courses, and Social media sub-view navigation', async ({ page }) => {
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.goto('/resource');

  // zh-HK default links
  await expect(page.getByRole('link', { name: /香港腦癎基金會/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/');
  await expect(page.getByRole('link', { name: /📅 最新活動/ })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/category/%e6%9c%80%e6%96%b0%e6%b6%88%e6%81%af%e5%8f%8a%e6%b4%bb%e5%8b%95/',
  );
  await expect(page.getByRole('link', { name: /ℹ️ 關於我們/ })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/%e4%bd%bf%e5%91%bd%e8%88%87%e9%a1%98%e6%99%af/',
  );
  await expect(page.getByRole('link', { name: /💖 捐款支持/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/donation/');
  await expect(page.getByRole('link', { name: /📞 聯絡我們/ })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/',
  );
  await expect(page.getByRole('button', { name: /📚 網上課程/ })).toBeVisible();

  // Switch to EN and confirm locale-specific URLs update
  await page.getByRole('button', { name: '語言' }).click();
  await page.getByRole('menuitem', { name: 'EN' }).click();
  await expect(page.getByRole('link', { name: /Official Website/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/en/home-2/');
  await expect(page.getByRole('link', { name: /📅 Latest events/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/en/category/whats-new/');
  await expect(page.getByRole('link', { name: /ℹ️ About us/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/en/about-efhk/');
  await expect(page.getByRole('link', { name: /💖 Donate/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/en/donate/');
  await expect(page.getByRole('link', { name: /📞 Contact us/ })).toHaveAttribute('href', 'https://epilepsy.org.hk/en/contact-us/');

  // Navigate to Social media sub-view
  await page.getByRole('button', { name: /🌐 Social media/ }).click();
  await expect(page).toHaveURL(/\/resource\/social$/);
  await expect(page.locator('.app-header')).toHaveCount(0);
  await expect(page.locator('.subview-header')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Social media' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Resource' })).toHaveAttribute('aria-current', 'page');

  const fbLink = page.getByRole('link', { name: /Facebook/ });
  const igLink = page.getByRole('link', { name: /Instagram/ });
  await expect(fbLink).toHaveAttribute('href', 'https://www.facebook.com/EFHK.org');
  await expect(fbLink).toHaveAttribute('target', '_blank');
  await expect(fbLink.locator('svg[data-social-icon="facebook"]')).toBeVisible();
  await expect(igLink).toHaveAttribute('href', 'https://instagram.com/efhkorg');
  await expect(igLink).toHaveAttribute('target', '_blank');
  await expect(igLink.locator('svg[data-social-icon="instagram"]')).toBeVisible();

  // Back button returns to /resource
  await page.getByRole('button', { name: '← Back' }).click();
  await expect(page).toHaveURL(/\/resource$/);
  await expect(page.locator('.app-header')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Epilepsy Foundation of Hong Kong Resource Centre' })).toBeVisible();

  // Navigate to Online courses coming-soon sub-view and return
  await page.getByRole('button', { name: /📚 Online courses/ }).click();
  await expect(page).toHaveURL(/\/resource\/courses$/);
  await expect(page.locator('.app-header')).toHaveCount(0);
  await expect(page.locator('.subview-header')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Online courses' })).toBeVisible();
  await expect(page.getByText('Coming soon')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Resource' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: '← Back' }).click();
  await expect(page).toHaveURL(/\/resource$/);
  await expect(page.locator('.app-header')).toBeVisible();
});

test('Social media sub-view header spans full width on wide viewports with centered 540px inner controls', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.goto('/resource/social');

  const headerBox = await page.locator('.subview-header').boundingBox();
  const innerBox = await page.locator('.subview-header-inner').boundingBox();
  expect(headerBox.y).toBe(0);
  expect(headerBox.width).toBe(1024);
  expect(innerBox.width).toBeLessThanOrEqual(540.5);
  expect(Math.abs((innerBox.x + innerBox.width / 2) - 512)).toBeLessThanOrEqual(1);
});

test('About EFHK Epilepsy Toolkit section opens Privacy Policy, Terms of Service, and Version dialog with copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.goto('/resource');

  // zh-HK default About section
  await expect(page.getByRole('heading', { level: 2, name: '關於「腦癎錦囊」' })).toBeVisible();
  await expect(page.getByRole('button', { name: /🔒 應用程式私隱政策/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /📄 應用程式使用條款/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /🏷️ 版本/ })).toBeVisible();

  // Navigate to Privacy Policy and switch language using the top-right LanguageMenu
  await page.getByRole('button', { name: /🔒 應用程式私隱政策/ }).click();
  await expect(page).toHaveURL(/\/resource\/privacy$/);
  await expect(page.locator('.app-header')).toHaveCount(0);
  await expect(page.locator('.subview-header')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: '應用程式私隱政策' })).toBeVisible();
  await expect(page.getByRole('link', { name: '資源' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'efhksec@epilepsy.org.hk' })).toHaveAttribute('href', 'mailto:efhksec@epilepsy.org.hk');
  await expect(page.getByRole('link', { name: /聯絡我們/ })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/%e8%81%af%e7%b5%a1%e6%88%91%e5%80%91/',
  );

  await page.getByRole('button', { name: '語言' }).click();
  await page.getByRole('menuitem', { name: 'EN' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();
  await expect(page.getByText(/English version shall prevail/i)).toBeVisible();
  await expect(page.getByRole('link', { name: /Contact Us/i })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/en/contact-us/',
  );

  // Return to Resource view (locale stays EN)
  await page.getByRole('button', { name: '← Back' }).click();
  await expect(page).toHaveURL(/\/resource$/);
  await expect(page.getByRole('heading', { level: 2, name: 'About EFHK Epilepsy Toolkit' })).toBeVisible();

  // Navigate to Terms of Service and switch to zh-CN
  await page.getByRole('button', { name: /📄 Application Terms of Service/ }).click();
  await expect(page).toHaveURL(/\/resource\/terms$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Application Terms of Service' })).toBeVisible();
  await expect(page.getByText(/not a medical device/i)).toBeVisible();
  await expect(page.getByRole('link', { name: 'efhksec@epilepsy.org.hk' })).toHaveAttribute('href', 'mailto:efhksec@epilepsy.org.hk');

  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('menuitem', { name: '简体' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '应用程序使用条款' })).toBeVisible();
  await expect(page.getByRole('link', { name: /联系我们/ })).toHaveAttribute(
    'href',
    'https://epilepsy.org.hk/zh-hans/%e8%81%94%e7%bb%9c%e6%88%91%e4%bb%ac/',
  );

  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/resource$/);

  // Open Version dialog, verify git version string + build timestamp, copy, and close
  await page.getByRole('button', { name: /🏷️ 版本/ }).click();
  const dialog = page.locator('#app-version-dialog');
  await expect(dialog).toBeVisible();
  const versionText = (await page.getByTestId('app-version-string').textContent()).trim();
  const builtText = (await page.getByTestId('app-build-timestamp').textContent()).trim();
  expect(versionText).toMatch(/^v\d+\.\d+/);
  expect(builtText).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/);

  await page.getByRole('button', { name: '复制' }).click();
  await expect(dialog.getByRole('status')).toHaveText('已复制版本信息');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('Direct visit to /resource/privacy?lang=en renders English immediately with full-width header and 540px inner controls', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  mockCounterRoute(page, { initialTotal: 12544 });
  await page.goto('/resource/privacy?lang=en');

  await expect(page.getByRole('heading', { level: 1, name: 'Application Privacy Policy' })).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);

  const headerBox = await page.locator('.subview-header').boundingBox();
  const innerBox = await page.locator('.subview-header-inner').boundingBox();
  expect(headerBox.y).toBe(0);
  expect(headerBox.width).toBe(1024);
  expect(innerBox.width).toBeLessThanOrEqual(540.5);
  expect(Math.abs((innerBox.x + innerBox.width / 2) - 512)).toBeLessThanOrEqual(1);

  // Manual switch from LanguageMenu overrides the initial ?lang=en param cleanly
  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('menuitem', { name: '繁體' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '應用程式私隱政策' })).toBeVisible();
});
