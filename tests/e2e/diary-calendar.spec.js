import { expect, test } from '@playwright/test';
import { mockCounterRoute } from './mock-counter.js';
import { seedDiaryEntries, seedMedications } from './diary-db.js';

const PINNED_NOW = new Date('2026-09-14T12:00:00');

const calendarMedications = [
  {
    id: 'med-cal-1',
    drugId: 'levetiracetam',
    name: 'Levetiracetam (Keppra)',
    photoId: null,
    unit: 'mg',
    scheduleType: 'scheduled',
    frequency: 'TID',
    slots: [
      { slot: 'morning', dose: '500', time: '08:00' },
      { slot: 'noon', dose: '500', time: '13:00' },
      { slot: 'evening', dose: '500', time: '20:00' },
    ],
    prnDose: '',
    startDate: '2026-09-01',
    endDate: null,
    status: 'active',
    changeType: 'initial',
    changeReason: '',
    outcomeNotes: '',
    previousId: null,
    createdAt: '2026-09-01T08:00:00.000Z',
    updatedAt: '2026-09-01T08:00:00.000Z',
  },
];

const calendarEntries = [
  // 2026-09-10: morning taken, noon late, evening missed (derived) + seizure
  {
    id: 'cal-m1',
    type: 'medication',
    time: '2026-09-10T08:00',
    createdAt: '2026-09-10T08:00:00.000Z',
    updatedAt: '2026-09-10T08:00:00.000Z',
    data: { mode: 'scheduled', date: '2026-09-10', slot: 'morning', status: 'taken', items: [{ medicationId: 'med-cal-1', name: 'Levetiracetam (Keppra)', dose: '500', unit: 'mg', status: 'taken' }], notes: '' },
  },
  {
    id: 'cal-m2',
    type: 'medication',
    time: '2026-09-10T14:20',
    createdAt: '2026-09-10T14:20:00.000Z',
    updatedAt: '2026-09-10T14:20:00.000Z',
    data: { mode: 'scheduled', date: '2026-09-10', slot: 'noon', status: 'late', items: [{ medicationId: 'med-cal-1', name: 'Levetiracetam (Keppra)', dose: '500', unit: 'mg', status: 'late' }], notes: '' },
  },
  {
    id: 'cal-s1',
    type: 'seizure',
    time: '2026-09-10T18:30',
    createdAt: '2026-09-10T18:30:00.000Z',
    updatedAt: '2026-09-10T18:30:00.000Z',
    data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: '' },
  },
  // 2026-09-13: custom-only health condition -> grey bar
  {
    id: 'cal-h1',
    type: 'health',
    time: '2026-09-13T11:00',
    createdAt: '2026-09-13T11:00:00.000Z',
    updatedAt: '2026-09-13T11:00:00.000Z',
    data: { selectedTags: [], customItems: ['高強度運動'], notes: '' },
  },
  // 2026-09-14 (today): period -> pink bar
  {
    id: 'cal-h2',
    type: 'health',
    time: '2026-09-14T09:00',
    createdAt: '2026-09-14T09:00:00.000Z',
    updatedAt: '2026-09-14T09:00:00.000Z',
    data: { selectedTags: ['period'], customItems: [], notes: '' },
  },
];

test('daily records calendar renders live indicators, greys out future dates, navigates months, and jumps to date-filtered entries', async ({ page }) => {
  await page.clock.install({ time: PINNED_NOW });
  mockCounterRoute(page, { initialTotal: 100 });
  await page.goto('/');
  await seedMedications(page, calendarMedications);
  await seedDiaryEntries(page, calendarEntries);

  await page.locator('.bottom-nav a[href="/diary"]').click();
  await expect(page).toHaveURL(/\/diary$/);

  // Weekly past7 strip shows live taken/late/missed dots + red event dot on 2026-09-10
  const day10 = page.locator('#cal-past-7 [data-date="2026-09-10"]');
  await expect(day10.locator('.m-dot.taken')).toHaveCount(1);
  await expect(day10.locator('.m-dot.late')).toHaveCount(1);
  await expect(day10.locator('.m-dot.missed')).toHaveCount(1);
  await expect(day10.locator('.event-dot.has-record')).toHaveCount(1);

  // Custom-only health entry on 2026-09-13 shows grey illness bar; period on 2026-09-14 shows pink bar
  await expect(page.locator('#cal-past-7 [data-date="2026-09-13"] .event-line.illness')).toHaveCount(1);
  await expect(page.locator('#cal-past-7 [data-date="2026-09-14"] .event-line.period')).toHaveCount(1);

  // Switch to thisWeek: future days (2026-09-15..19) are greyed out and non-clickable
  await page.locator('#calendarViewSelector').selectOption('thisWeek');
  const futureDay = page.locator('#cal-this-week [data-date="2026-09-15"]');
  await expect(futureDay).toHaveClass(/future/);
  await expect(futureDay).toHaveAttribute('aria-disabled', 'true');
  await futureDay.click();
  await expect(page).toHaveURL(/\/diary$/);

  // Open full calendar modal: current month has next button disabled, prev button loads August 2026
  await page.locator('.month-button').click();
  await expect(page.locator('#monthlyModal h2')).toHaveText('2026年 9月 記錄');
  const nextMonthBtn = page.locator('#monthlyModal .month-nav-btn').last();
  const prevMonthBtn = page.locator('#monthlyModal .month-nav-btn').first();
  await expect(nextMonthBtn).toBeDisabled();

  await prevMonthBtn.click();
  await expect(page.locator('#monthlyModal h2')).toHaveText('2026年 8月 記錄');
  await expect(nextMonthBtn).toBeEnabled();
  await page.locator('#monthlyModal .month-today-btn').click();
  await expect(page.locator('#monthlyModal h2')).toHaveText('2026年 9月 記錄');

  // Tap 2026-09-10 in monthly modal -> jumps to /diary/entries?date=2026-09-10
  await page.locator('#monthlyModal [data-date="2026-09-10"]').click();
  await expect(page).toHaveURL(/\/diary\/entries\?date=2026-09-10$/);
  await expect(page.locator('.entries-date-chip')).toContainText('2026-09-10');
  await expect(page.locator('.recent-entry-card')).toHaveCount(3);

  // Combine with type filter chip (Seizure)
  await page.locator('.entries-filter-bar button').filter({ hasText: '腦癇記錄' }).click();
  await expect(page.locator('.recent-entry-card')).toHaveCount(1);

  // Clear date filter -> shows all seizure entries
  await page.locator('.entries-date-clear').click();
  await expect(page).toHaveURL(/\/diary\/entries$/);
  await expect(page.locator('.entries-date-chip')).toHaveCount(0);

  // Return to /diary and tap an empty past day (2026-09-09) -> shows date-scoped empty state
  await page.getByRole('button', { name: '← 返回' }).click();
  await expect(page).toHaveURL(/\/diary$/);
  await page.locator('#cal-past-7 [data-date="2026-09-09"]').click();
  await expect(page).toHaveURL(/\/diary\/entries\?date=2026-09-09$/);
  await expect(page.locator('.recent-empty')).toHaveText('此日期尚無記錄。');
});

test('weekly calendar cards fill CSS grid with 2px gap and monthly modal title opens Year/Month dial', async ({ page }) => {
  await page.clock.install({ time: PINNED_NOW });
  mockCounterRoute(page, { initialTotal: 100 });
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/diary');

  // 1. Weekly calendar uses CSS Grid with 2px gap and fills full inner width (540 - 32 = 508px).
  const gridMetrics = await page.evaluate(() => {
    const strip = document.querySelector('#cal-past-7');
    const style = getComputedStyle(strip);
    const cards = [...strip.querySelectorAll('.calendar-day')].map((el) => el.getBoundingClientRect());
    const gaps = [];
    for (let i = 1; i < cards.length; i += 1) {
      gaps.push(Math.round((cards[i].left - cards[i - 1].right) * 10) / 10);
    }
    const totalSpan = Math.round(cards[cards.length - 1].right - cards[0].left);
    const innerWidth = Math.round(strip.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    return { display: style.display, gap: style.gap, gaps, totalSpan, innerWidth };
  });
  expect(gridMetrics.display).toBe('grid');
  expect(gridMetrics.gap).toBe('2px');
  expect(gridMetrics.gaps).toEqual([2, 2, 2, 2, 2, 2]);
  expect(Math.abs(gridMetrics.totalSpan - gridMetrics.innerWidth)).toBeLessThanOrEqual(2);

  // 2. Open monthly modal and click title to open Year/Month dial (past 50 years).
  await page.locator('.month-button').click();
  await expect(page.locator('#monthlyModal h2')).toHaveText('2026年 9月 記錄');
  await page.locator('#monthlyModal .modal-title-btn').click();
  await expect(page.getByTestId('year-month-dial')).toBeVisible();

  // Future month (10月) disabled in 2026; selecting 2020 enables 12月.
  await expect(page.getByRole('button', { name: '10月' })).toBeDisabled();
  await page.getByRole('button', { name: '2020年' }).click();
  await expect(page.getByRole('button', { name: '12月' })).toBeEnabled();
  await page.getByRole('button', { name: '12月' }).click();

  // Cancel discards changes and returns to 2026年 9月.
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('year-month-dial')).toHaveCount(0);
  await expect(page.locator('#monthlyModal h2')).toHaveText('2026年 9月 記錄');

  // Re-open dial, pick 1985年 3月, and Confirm -> calendar jumps directly to 1985年 3月.
  await page.locator('#monthlyModal .modal-title-btn').click();
  await page.getByRole('button', { name: '1985年' }).click();
  await page.getByRole('button', { name: '3月' }).click();
  await page.getByRole('button', { name: '確定' }).click();
  await expect(page.getByTestId('year-month-dial')).toHaveCount(0);
  await expect(page.locator('#monthlyModal h2')).toHaveText('1985年 3月 記錄');
});

test('RecordTimePicker selects date via calendar and time via dial and persists chosen timestamp', async ({ page }) => {
  await page.clock.install({ time: PINNED_NOW });
  mockCounterRoute(page, { initialTotal: 100 });
  await page.goto('/diary/event/seizure');

  // Open custom RecordTimePicker modal (no native datetime-local input).
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
  await page.locator('#event-time').click();
  const modal = page.locator('#recordTimeModal');
  await expect(modal).toBeVisible();

  // Select 2026-09-10 on calendar grid, then switch to Time tab and select 08:25.
  await modal.locator('[data-date="2026-09-10"]').click();
  await modal.getByRole('tab', { name: /12:00/ }).click();
  await modal.getByRole('group', { name: '選擇小時' }).getByRole('button', { name: '08' }).click();
  await modal.getByRole('group', { name: '選擇分鐘' }).getByRole('button', { name: '25' }).click();
  await modal.getByRole('button', { name: '確定' }).click();

  await expect(page.locator('#event-time')).toHaveAttribute('data-value', '2026-09-10T08:25');
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page).toHaveURL(/\/diary$/);
  await expect(page.locator('.recent-entries-list .recent-entry-card').first()).toContainText('2026-09-10 08:25');
});
