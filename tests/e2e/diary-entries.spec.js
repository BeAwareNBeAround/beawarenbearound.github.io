import { expect, test } from '@playwright/test';
import { journeySeedEntries, seedDiaryEntries } from './diary-db.js';
import { expectConfirmShell } from './confirm-dialog.js';

// Full M19 journey against real Chromium IndexedDB: create → dashboard card
// → full list → detail → edit (pre-filled) → save-in-place (no duplicate) →
// delete with confirmation → gone after reload. zh-HK is the default locale.
// A health entry is the subject because its custom item text is visible in
// card summaries, which makes the no-duplicate check observable in the list.
const marker = 'journey marker';
const editedMarker = 'journey marker edited';

test('diary entries journey creates, reviews, edits, and deletes a stored entry', async ({ page }) => {
  // Fresh Playwright context: IndexedDB starts empty; seeding writes through
  // the app's own store/schema, so the run is hermetic and order-independent.
  await page.goto('/');
  await seedDiaryEntries(page, journeySeedEntries);

  await page.getByRole('link', { name: '日記', exact: true }).click();
  await expect(page.locator('.recent-entries-list .recent-entry-card')).toHaveCount(5);

  // 1. Create via FAB → event menu → health form.
  await page.locator('#fabRecord').click();
  await page.locator('#btn-health').click();
  await page.getByRole('button', { name: '女性生理期' }).click();
  await page.getByRole('button', { name: '+ 新增自訂狀況' }).click();
  await page.getByLabel('輸入自訂狀況...').fill(marker);
  await page.getByLabel('健康狀況備註').fill('journey notes');
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page).toHaveURL(/\/diary$/);
  await expect(page.getByRole('status')).toContainText('生理及健康已儲存');
  await expect(page.getByRole('status').getByRole('button', { name: '編輯' })).toBeVisible();

  // 2. The dashboard shows five cards (capped) with the new entry first: its
  //    record time is "now", newer than the pinned 2026-09 seeds.
  const cards = page.locator('.recent-entries-list .recent-entry-card');
  await expect(cards).toHaveCount(5);
  await expect(cards.first()).toContainText(marker);
  await cards.first().click();
  await expect(page).toHaveURL(/\/diary\/entry\/[0-9a-f-]{36}$/);
  const entryPath = new URL(page.url()).pathname;

  // 3. Detail view renders the recorded values read-only.
  //    (Also a phone-width guard: neither M19 page may overflow 375px.)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(page.getByText('記錄時間')).toBeVisible();
  await expect(page.getByText('女性生理期')).toBeVisible();
  await expect(page.getByText(marker)).toBeVisible();
  await expect(page.getByText('journey notes')).toBeVisible();

  // 4. Edit reopens the health form pre-filled.
  await page.locator('header').getByRole('button', { name: '編輯' }).click();
  await expect(page).toHaveURL(new RegExp(`/diary/event/health\\?edit=${entryPath.split('/').pop()}$`));
  await expect(page.getByRole('button', { name: '女性生理期' })).toHaveAttribute('aria-pressed', 'true');
  // The seeded custom item is the only custom input on the form.
  await expect(page.getByLabel('輸入自訂狀況...')).toHaveValue(marker);
  await expect(page.getByLabel('健康狀況備註')).toHaveValue('journey notes');

  // 5. Saving the edit updates the same entry and lands back on the detail.
  await page.getByLabel('輸入自訂狀況...').fill(editedMarker);
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${entryPath}$`));
  await expect(page.getByRole('status')).toContainText('生理及健康已儲存');
  await expect(page.getByText(editedMarker)).toBeVisible();

  // 6. Full list carries every entry exactly once (5 seeds + 1 created).
  await page.getByRole('link', { name: '日記', exact: true }).click();
  await page.locator('.see-all-btn').click();
  await expect(page).toHaveURL(/\/diary\/entries$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(page.locator('.recent-entry-card')).toHaveCount(6);
  await expect(page.getByText(editedMarker)).toHaveCount(1);

  // 7. Delete: the confirmation is a modal <dialog> (M19-008) — scrim, shadow,
  //    and the two choices as its only controls. Cancel, a scrim click and
  //    Escape all keep the entry; only 刪除 deletes.
  await page.locator('.recent-entry-card').first().click();
  await expect(page).toHaveURL(new RegExp(`${entryPath}$`));
  await page.getByRole('button', { name: '刪除記錄' }).click();
  await expectConfirmShell(page, { title: '刪除記錄？', cancelLabel: '取消', confirmLabel: '刪除' });

  // The dark area is the scrim: clicking it cancels without deleting.
  await page.mouse.click(10, 300);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '刪除記錄' })).toBeVisible();

  await page.getByRole('button', { name: '刪除記錄' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: '刪除記錄' }).click();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '刪除記錄' })).toBeVisible();

  await page.getByRole('button', { name: '刪除記錄' }).click();
  await page.getByRole('button', { name: '刪除', exact: true }).click();
  await expect(page).toHaveURL(/\/diary\/entries$/);
  await expect(page.getByRole('status')).toHaveText('記錄已刪除');
  await expect(page.locator('.recent-entry-card')).toHaveCount(5);
  await expect(page.getByText(editedMarker)).toHaveCount(0);

  // 8. The deletion is persisted: a reload (static /diary/entries page)
  //    still shows the shrunken store.
  await page.reload();
  await expect(page.locator('.recent-entry-card')).toHaveCount(5);
  await expect(page.getByText(editedMarker)).toHaveCount(0);
});

test('all diary sub-views align full-width top bar with centered inner container at top-most position', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');
  await seedDiaryEntries(page, journeySeedEntries);

  await page.getByRole('link', { name: '日記', exact: true }).click();
  const appHeaderBox = await page.locator('.app-header').boundingBox();
  const appHeaderInnerBox = await page.locator('.app-header-inner').boundingBox();
  expect(appHeaderBox.x).toBe(0);
  expect(appHeaderBox.y).toBe(0);
  expect(appHeaderBox.width).toBe(1024);
  expect(appHeaderInnerBox.width).toBeLessThanOrEqual(540);

  async function expectStandardSubViewHeader() {
    await expect(page.locator('.app-header')).toHaveCount(0);
    const header = page.locator('.subview-header');
    const inner = page.locator('.subview-header-inner');
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    const innerBox = await inner.boundingBox();
    expect(headerBox.x).toBe(0);
    expect(headerBox.y).toBe(0);
    expect(headerBox.width).toBe(appHeaderBox.width);
    expect(innerBox.width).toBe(appHeaderInnerBox.width);
    expect(Math.abs(innerBox.x - appHeaderInnerBox.x)).toBeLessThanOrEqual(1);
  }

  // 1. Entry detail sub-view (from Recent Entries)
  await page.locator('.recent-entries-list .recent-entry-card').first().click();
  await expect(page).toHaveURL(/\/diary\/entry\//);
  await expectStandardSubViewHeader();
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 2. Personal Medical Profile sub-view (sticky after scroll)
  await page.locator('.profile-card').click();
  await expect(page).toHaveURL(/\/diary\/profile$/);
  await expectStandardSubViewHeader();
  // Expand sections so the page scrolls and verify top bar remains sticky at y=0.
  await page.locator('[data-testid="accordion-basics"] .accordion-header').click();
  await page.locator('[data-testid="accordion-triggers"] .accordion-header').click();
  await page.evaluate(() => window.scrollTo(0, 250));
  const stickyBox = await page.locator('.subview-header').boundingBox();
  expect(stickyBox.y).toBe(0);
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 3. All Entries sub-view
  await page.locator('.see-all-btn').click();
  await expect(page).toHaveURL(/\/diary\/entries$/);
  await expectStandardSubViewHeader();
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 4. Event Menu & Event Form sub-views
  await page.locator('#fabRecord').click();
  await expect(page).toHaveURL(/\/diary\/event$/);
  await expectStandardSubViewHeader();
  await page.locator('#btn-health').click();
  await expect(page).toHaveURL(/\/diary\/event\/health$/);
  await expectStandardSubViewHeader();
});

test('diary sub-views apply directional view transitions and fit 320px viewports', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.addInitScript(() => {
    window.__vtDirections = [];
    document.startViewTransition = (cb) => {
      const cls = [...document.documentElement.classList].find((c) => c.startsWith('vt-'));
      window.__vtDirections.push(cls || null);
      cb();
      return { finished: Promise.resolve() };
    };
  });

  await page.goto('/');
  await seedDiaryEntries(page, journeySeedEntries);
  await page.getByRole('link', { name: '日記', exact: true }).click();

  // Navigate to and from Personal Medical Profile
  await page.locator('.profile-card').click();
  await expect(page).toHaveURL(/\/diary\/profile$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // Navigate to and from Entry Detail
  await page.locator('.recent-entries-list .recent-entry-card').first().click();
  await expect(page).toHaveURL(/\/diary\/entry\//);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  expect(await page.evaluate(() => window.__vtDirections)).toEqual([
    'vt-slide-in-right',
    'vt-slide-out-right',
    'vt-slide-in-right',
    'vt-slide-out-right',
  ]);
});

test('back navigation after opening or saving record editor returns to Diary without looping (M29)', async ({ page }) => {
  const medEntry = {
    id: 'med-back-nav-1',
    type: 'medication',
    time: '2026-09-20T09:00',
    createdAt: '2026-09-20T09:00:00.000Z',
    updatedAt: '2026-09-20T09:00:00.000Z',
    data: {
      mode: 'adhoc',
      date: '2026-09-20',
      slot: null,
      status: 'taken',
      items: [{ medicationId: null, photoId: null, icon: 'capsule', iconColor: 'blue', name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
      notes: 'initial med note',
    },
  };

  await page.goto('/');
  await seedDiaryEntries(page, [medEntry, ...journeySeedEntries]);
  await page.getByRole('link', { name: '日記', exact: true }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 1. Exact bug report: Diary → single record → Edit → Back (without saving) → Back → Diary.
  await page.locator('.recent-entries-list .recent-entry-card').first().click();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await page.getByRole('button', { name: '編輯' }).click();
  await expect(page).toHaveURL(/\/diary\/event\/medication\?edit=med-back-nav-1$/);
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 2. Edit → Save → toast visible on detail → Back → Diary.
  await page.locator('.recent-entries-list .recent-entry-card').first().click();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await page.getByRole('button', { name: '編輯' }).click();
  await expect(page).toHaveURL(/\/diary\/event\/medication\?edit=med-back-nav-1$/);
  await page.locator('#med-notes').fill('updated med note');
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await expect(page.getByRole('status')).toContainText('服藥記錄已儲存');
  await expect(page.getByRole('status').getByRole('button', { name: '編輯' })).toBeVisible();
  await expect(page.getByText('updated med note')).toBeVisible();
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);

  // 3. Browser Back from editor returns naturally to single record view, then to Diary.
  await page.locator('.recent-entries-list .recent-entry-card').first().click();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await page.locator('header').getByRole('button', { name: '編輯' }).click();
  await expect(page).toHaveURL(/\/diary\/event\/medication\?edit=med-back-nav-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/diary\/entry\/med-back-nav-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/diary$/);
});

test('all main views and diary/resource sub-views share the same 540px max-width on wide viewports', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/');
  await seedDiaryEntries(page, journeySeedEntries);

  const firstAidWidth = (await page.locator('.app-container').boundingBox()).width;
  expect(firstAidWidth).toBe(540);

  for (const [route, selector] of [
    ['/diary', '.app-container'],
    ['/diary/entries', '.app-container'],
    ['/diary/profile', '.app-container'],
    ['/diary/event', '.app-container'],
    ['/diary/event/medication', '.app-container'],
    ['/resource', '.app-container'],
    ['/resource/social', '.app-container'],
    ['/emergency', '.emergency-workspace'],
  ]) {
    await page.goto(route);
    const box = await page.locator(selector).boundingBox();
    expect(box.width, `Expected ${route} (${selector}) to match 540px`).toBe(firstAidWidth);
  }
});
