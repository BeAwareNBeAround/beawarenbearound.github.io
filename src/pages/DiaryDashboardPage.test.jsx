import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';
import { listEntriesByDateRange, listRecent } from '../services/diaryEntries';
import { listMedications } from '../services/medications';
import {
  BackupError,
  exportDiaryBackup,
  mergeDiaryBackup,
  parseDiaryBackup,
} from '../services/diaryBackup';
import { useDiarySync } from '../hooks/useDiarySync';

const defaultSyncMock = () => ({
  configured: false,
  initialized: true,
  connected: false,
  status: 'idle',
  lastSyncedAt: null,
  unsyncedCount: 0,
  encryptionEnabled: false,
  pendingConflicts: [],
  remoteChangeSeq: 0,
  errorCode: null,
  errorMessage: '',
  connectAndSync: vi.fn(async () => ({ status: 'synced' })),
  syncNow: vi.fn(async () => ({ status: 'synced' })),
  resolveConflictsAndSync: vi.fn(async () => ({ status: 'synced' })),
  unlockWithPassphrase: vi.fn(async () => ({ status: 'synced' })),
  setupPassphrase: vi.fn(async () => ({ status: 'synced' })),
  disablePassphrase: vi.fn(async () => ({ status: 'synced' })),
  disconnect: vi.fn(async () => {}),
});

vi.mock('../hooks/useDiarySync', () => ({
  useDiarySync: vi.fn(() => defaultSyncMock()),
}));

vi.mock('../services/diaryBackup', async () => {
  const actual = await vi.importActual('../services/diaryBackup');
  return {
    ...actual,
    exportDiaryBackup: vi.fn(),
    parseDiaryBackup: vi.fn(),
    mergeDiaryBackup: vi.fn(),
  };
});

vi.mock('../services/diaryEntries', () => ({
  addEntry: vi.fn(async (input) => ({ id: 'stub-entry', createdAt: '', updatedAt: '', ...input })),
  getEntry: vi.fn(async () => undefined),
  updateEntry: vi.fn(async () => undefined),
  deleteEntry: vi.fn(async () => undefined),
  listEntries: vi.fn(async () => []),
  listEntriesByDateRange: vi.fn(async () => []),
  listRecent: vi.fn(async () => []),
}));

vi.mock('../services/medications', () => ({
  listMedications: vi.fn(async () => []),
  addMedication: vi.fn(async (m) => m),
  getMedication: vi.fn(async () => undefined),
  updateMedication: vi.fn(async () => undefined),
  adjustMedicationDose: vi.fn(async () => undefined),
  stopMedication: vi.fn(async () => undefined),
  deleteMedication: vi.fn(async () => undefined),
}));

function Location() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{`${pathname}${search}`}</div>;
}
function renderApp(path = '/diary', locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(<I18nProvider i18n={i18n}><MemoryRouter initialEntries={[path]}><Location /><AppRoutes /></MemoryRouter></I18nProvider>);
}

// Stored entries as the service returns them: newest first, time as the
// datetime-local wall-clock string.
const fiveEntries = () => [
  { id: 'e1', type: 'seizure', time: '2026-09-15T16:00', createdAt: '', updatedAt: '', data: { severity: 'minor', pattern: 'cluster', clusterCount: 3, auras: ['visual'], triggers: ['stress'], notes: '' } },
  { id: 'e2', type: 'headache', time: '2026-09-14T21:15', createdAt: '', updatedAt: '', data: { severity: 'major', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: '' } },
  { id: 'e3', type: 'sideEffects', time: '2026-09-14T08:00', createdAt: '', updatedAt: '', data: { selected: [{ id: 'drowsiness' }, { id: 'tremor' }], notes: '' } },
  { id: 'e4', type: 'health', time: '2026-09-13T19:30', createdAt: '', updatedAt: '', data: { selectedTags: ['period', 'urti'], customItems: ['高強度訓練'], notes: '' } },
  { id: 'e5', type: 'sideEffects', time: '2026-09-10T11:00', createdAt: '', updatedAt: '', data: { selected: [{ id: 'custom-1', label: '視力模糊' }], notes: '' } },
];

const sampleMedications = () => [
  {
    id: 'med-1',
    name: 'Levetiracetam',
    scheduleType: 'scheduled',
    startDate: '2026-09-01',
    endDate: null,
    slots: [
      { slot: 'morning', dose: '500' },
      { slot: 'noon', dose: '500' },
      { slot: 'evening', dose: '500' },
    ],
  },
];

const sampleCalendarEntries = () => [
  { id: 'c-m1', type: 'medication', time: '2026-09-10T08:00', updatedAt: '2026-09-10T08:00:00Z', data: { mode: 'scheduled', date: '2026-09-10', slot: 'morning', status: 'taken', items: [{ medicationId: 'med-1', status: 'taken' }] } },
  { id: 'c-m2', type: 'medication', time: '2026-09-10T14:00', updatedAt: '2026-09-10T14:00:00Z', data: { mode: 'scheduled', date: '2026-09-10', slot: 'noon', status: 'late', items: [{ medicationId: 'med-1', status: 'late' }] } },
  { id: 'c-s1', type: 'seizure', time: '2026-09-11T15:00', data: { severity: 'major', pattern: 'single' } },
  { id: 'c-h1', type: 'health', time: '2026-09-13T10:00', data: { selectedTags: [], customItems: ['高強度訓練'], notes: '' } },
  { id: 'c-m3', type: 'medication', time: '2026-09-14T08:00', updatedAt: '2026-09-14T08:00:00Z', data: { mode: 'scheduled', date: '2026-09-14', slot: 'morning', status: 'taken', items: [{ medicationId: 'med-1', status: 'taken' }] } },
  { id: 'c-h2', type: 'health', time: '2026-09-14T09:00', data: { selectedTags: ['period', 'urti'], customItems: [], notes: '' } },
];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 8, 14, 12, 0, 0));
  listRecent.mockReset();
  listRecent.mockResolvedValue([]);
  listEntriesByDateRange.mockReset();
  listEntriesByDateRange.mockResolvedValue([]);
  listMedications.mockReset();
  listMedications.mockResolvedValue([]);
  exportDiaryBackup.mockReset();
  parseDiaryBackup.mockReset();
  mergeDiaryBackup.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

test('renders the five newest stored entries newest-first, with icons, titles, times and generated summaries', async () => {
  listRecent.mockResolvedValueOnce(fiveEntries());
  const { container } = renderApp();

  expect(screen.getByRole('link', { name: /腦癎錦囊/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '日記' })).toHaveAttribute('aria-current', 'page');
  expect(container.querySelector('.official-banner, #appMode, .first-aid-banner, .action-layout, #stateModal')).toBeNull();
  expect(screen.getByText('近期記錄')).toBeInTheDocument();

  await screen.findByText('2026-09-15 16:00');
  const cards = container.querySelectorAll('.recent-entries-list .recent-entry-card');
  expect(cards).toHaveLength(5);
  expect(cards[0]).toHaveTextContent('⚡');
  expect(cards[0]).toHaveTextContent('腦癇記錄');
  expect(cards[0]).toHaveTextContent('小發作 · 叢集 / 連續多次 ×3');
  expect(cards[1]).toHaveTextContent('2026-09-14 21:15');
  expect(cards[1]).toHaveTextContent('頭痛記錄');
  expect(cards[1]).toHaveTextContent('劇烈頭痛 · 單次頭痛');
  expect(cards[2]).toHaveTextContent('2026-09-14 08:00');
  expect(cards[2]).toHaveTextContent('副作用');
  expect(cards[2]).toHaveTextContent('嗜睡/疲倦 · 手部震顫');
  expect(cards[3]).toHaveTextContent('2026-09-13 19:30');
  expect(cards[3]).toHaveTextContent('生理及健康');
  expect(cards[3]).toHaveTextContent('女性生理期 · 傷風感冒 (URTI) (+1 項)');
  expect(cards[4]).toHaveTextContent('2026-09-10 11:00');
  expect(cards[4]).toHaveTextContent('視力模糊');
  expect(screen.getByText('發作/頭痛')).toBeInTheDocument();
  expect(screen.getByText('(選填) 建議填寫綜合診斷資料、發作類型、腦電圖等數據，有助於為您的主診醫生生成更精準完整的 PDF 報告。')).toBeInTheDocument();
});

test.each([
  ['zh-CN', '发作/头痛', '近期记录', '小发作 · 丛集 / 连续多次 ×3', '嗜睡/疲倦 · 手部震颤'],
  ['en', 'Seizure/Headache', 'Recent entries', 'Minor seizure · Cluster / repeated seizures ×3', 'Drowsiness/fatigue · Hand tremor'],
])('localizes the legend and generated summaries in %s', async (locale, legend, recentHeading, firstSummary, thirdSummary) => {
  listRecent.mockResolvedValueOnce(fiveEntries());
  renderApp('/diary', locale);
  expect(screen.getByText(legend)).toBeInTheDocument();
  expect(screen.getByText(recentHeading)).toBeInTheDocument();
  expect(await screen.findByText(firstSummary)).toBeInTheDocument();
  expect(screen.getByText(thirdSummary)).toBeInTheDocument();
});

test('renders neither cards nor the empty state while the load is pending', () => {
  listRecent.mockReturnValueOnce(new Promise(() => {}));
  const { container } = renderApp();
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(0);
  expect(container.querySelector('.recent-entries-list')).toBeNull();
  expect(container.querySelector('.recent-empty')).toBeNull();
  expect(container.querySelector('.recent-records-unavailable')).toBeNull();
  expect(container.querySelector('.see-all-btn')).toBeNull();
});

test('shows the empty state with the full-list control when nothing is stored', async () => {
  const { container } = renderApp();
  expect(await screen.findByText('尚無記錄 — 點擊右下角 ✏️ 按鈕開始記錄。')).toBeInTheDocument();
  expect(container.querySelector('.recent-entries-list')).toBeNull();
  fireEvent.click(container.querySelector('.see-all-btn'));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entries');
});

test('renders the full-list control below a stored list and navigates to /diary/entries', async () => {
  listRecent.mockResolvedValueOnce(fiveEntries());
  const { container } = renderApp();
  await screen.findByText('2026-09-15 16:00');
  expect(container.querySelector('.recent-entries-list .see-all-btn')).toBeNull();
  fireEvent.click(container.querySelector('.see-all-btn'));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entries');
});

test('tapping a recent card opens its detail view', async () => {
  listRecent.mockResolvedValueOnce(fiveEntries());
  const { container } = renderApp();
  await screen.findByText('2026-09-15 16:00');

  const cards = container.querySelectorAll('.recent-entry-card');
  // Card semantics are buttons, so keyboard users can Tab to them and press Enter.
  expect(cards[0].tagName).toBe('BUTTON');
  fireEvent.click(cards[0]);
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entry/e1');
});

test('a failed load shows the records-unavailable line, not the empty state', async () => {
  listRecent.mockRejectedValueOnce(new Error('storage unavailable'));
  const { container } = renderApp('/diary', 'en');
  expect(await screen.findByText('Records unavailable — this device could not open its diary storage.')).toBeInTheDocument();
  expect(container.querySelector('.recent-empty')).toBeNull();
  expect(container.querySelector('.recent-entries-list')).toBeNull();
});

test('switches calendar views and closes monthly modal with Escape', () => {
  const { container } = renderApp();
  expect(container.querySelector('#cal-past-7')).toBeVisible();
  expect(container.querySelector('#cal-this-week')).not.toBeVisible();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'thisWeek' } });
  expect(container.querySelector('#cal-this-week')).toBeVisible();
  expect(container.querySelector('#cal-past-7')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /完整月曆/ }));
  expect(screen.getByRole('heading', { name: '2026年 9月 記錄' })).toBeVisible();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('heading', { name: '2026年 9月 記錄' })).not.toBeInTheDocument();
});

test.each([
  ['#fabRecord', '/diary/event'],
  ['.profile-card', '/diary/profile'],
  ['[data-report="level-a"]', '/diary/report/level-a'],
  ['[data-report="level-b"]', '/diary/report/level-b'],
])('%s navigates to %s', (selector, destination) => {
  const { container } = renderApp();
  fireEvent.click(container.querySelector(selector));
  expect(screen.getByTestId('location')).toHaveTextContent(destination);
});

test('opening event menu via FAB uses document.startViewTransition with vt-slide-in-right', async () => {
  let finishTransition;
  document.startViewTransition = vi.fn((callback) => {
    callback();
    return {
      finished: new Promise((resolve) => {
        finishTransition = resolve;
      }),
    };
  });
  try {
    const { container } = renderApp();
    fireEvent.click(container.querySelector('#fabRecord'));
    expect(document.startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass('vt-slide-in-right');
    expect(screen.getByTestId('location')).toHaveTextContent('/diary/event');
    await act(async () => {
      finishTransition();
    });
    expect(document.documentElement).not.toHaveClass('vt-slide-in-right');
  } finally {
    delete document.startViewTransition;
  }
});

test('opening personal medical profile uses document.startViewTransition with vt-slide-in-right', async () => {
  let finishTransition;
  document.startViewTransition = vi.fn((callback) => {
    callback();
    return {
      finished: new Promise((resolve) => {
        finishTransition = resolve;
      }),
    };
  });
  try {
    const { container } = renderApp();
    fireEvent.click(container.querySelector('.profile-card'));
    expect(document.startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass('vt-slide-in-right');
    expect(screen.getByTestId('location')).toHaveTextContent('/diary/profile');
    await act(async () => {
      finishTransition();
    });
    expect(document.documentElement).not.toHaveClass('vt-slide-in-right');
  } finally {
    delete document.startViewTransition;
  }
});

test('FAB exists only on the diary dashboard and uses a pen icon', () => {
  const { container: diaryContainer } = renderApp('/diary');
  expect(diaryContainer.querySelector('#fabRecord svg')).not.toBeNull();
  expect(diaryContainer.querySelector('#fabRecord')).not.toHaveTextContent('🔴');
  const { container } = renderApp('/');
  expect(container.querySelector('#fabRecord')).toBeNull();
});

test('close button dismisses monthly dialog and the dashboard body class is removed on exit', () => {
  const { unmount } = renderApp();
  expect(document.body).toHaveClass('page-dashboard');
  fireEvent.click(screen.getByRole('button', { name: /完整月曆/ }));
  fireEvent.click(screen.getByRole('button', { name: '關閉' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  unmount();
  expect(document.body).not.toHaveClass('page-dashboard');
});

test.each([
  ['zh-CN', '(选填) 建议填写综合诊断资料、发作类型、脑电图等数据，有助于为您的主诊医生生成更精准完整的 PDF 报告。'],
  ['en', '(Optional) Add comprehensive diagnostic information, seizure types, EEG and other data to help generate a more accurate and complete PDF report for your doctor.'],
])('localizes the unified profile description in %s', (locale, description) => {
  renderApp('/diary', locale);
  expect(screen.getByText(description)).toBeInTheDocument();
});

test('keeps focus in monthly modal and restores the trigger', () => {
  renderApp();
  const trigger = screen.getByRole('button', { name: /完整月曆/ });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole('dialog', { name: '2026年 9月 記錄' });
  const close = screen.getByRole('button', { name: '關閉' });
  const titleBtn = screen.getByRole('button', { name: '2026年 9月 記錄' });
  expect(close).toHaveFocus();
  // Shift+Tab from the first focusable control (title button) wraps to the last focusable control inside dialog.
  titleBtn.focus();
  const reverseTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  titleBtn.dispatchEvent(reverseTab);
  expect(reverseTab.defaultPrevented).toBe(true);
  expect(dialog).toContainElement(document.activeElement);
  // Tab from the last focusable control wraps back to the first focusable control.
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.activeElement.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(true);
  expect(titleBtn).toHaveFocus();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(trigger).toHaveFocus();
});

test('monthly modal shows live indicators, supports prev/next/today navigation, greys out future days, and navigates on day click', async () => {
  listMedications.mockResolvedValue(sampleMedications());
  listEntriesByDateRange.mockResolvedValue(sampleCalendarEntries());
  const { container } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.click(screen.getByRole('button', { name: /Full calendar/ }));
  await act(async () => {
    await Promise.resolve();
  });

  expect(screen.getByRole('heading', { name: 'September 2026 records' })).toBeVisible();
  expect(screen.getByText('Multiple medications (green/orange/yellow)')).toBeInTheDocument();

  const nextBtn = screen.getByRole('button', { name: 'Next month' });
  const prevBtn = screen.getByRole('button', { name: 'Previous month' });
  expect(nextBtn).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();

  const days = container.querySelectorAll('#monthlyModal .month-day:not(.empty)');
  expect(days).toHaveLength(30);
  // Day 10 has taken/late/missed dots; Day 14 is today; Day 15 is future & disabled.
  expect(days[9]).toHaveAccessibleName('10, Taken: 1, Late: 1, Missed: 1');
  expect(days[9].tagName).toBe('BUTTON');
  expect(days[13]).toHaveClass('today');
  expect(days[14].tagName).toBe('DIV');
  expect(days[14]).toHaveClass('future');
  expect(days[14]).toHaveAttribute('aria-disabled', 'true');

  // Navigate to previous month (August 2026)
  fireEvent.click(prevBtn);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole('heading', { name: 'August 2026 records' })).toBeVisible();
  expect(nextBtn).not.toBeDisabled();
  expect(screen.getByRole('button', { name: 'Today' })).toBeVisible();

  // Jump back to current month with Today
  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByRole('heading', { name: 'September 2026 records' })).toBeVisible();
  expect(nextBtn).toBeDisabled();

  // Clicking a future day does nothing; clicking a past day jumps to /diary/entries?date=2026-09-10
  fireEvent.click(container.querySelectorAll('#monthlyModal .month-day:not(.empty)')[14]);
  expect(screen.getByTestId('location')).toHaveTextContent('/diary');

  fireEvent.click(container.querySelectorAll('#monthlyModal .month-day:not(.empty)')[9]);
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entries?date=2026-09-10');
});

test('announces live medication (including late), event and health indicators for weekly days', async () => {
  listMedications.mockResolvedValue(sampleMedications());
  listEntriesByDateRange.mockResolvedValue(sampleCalendarEntries());
  const { container } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  const weeklyDays = container.querySelectorAll('#cal-past-7 .calendar-day');
  expect(weeklyDays[2]).toHaveAccessibleName('Thu 10, Taken: 1, Late: 1, Missed: 1');
  expect(weeklyDays[2].querySelector('.m-dot.late')).not.toBeNull();
  expect(weeklyDays[3]).toHaveAccessibleName('Fri 11, Not recorded: 3, Seizure/Headache');
  expect(weeklyDays[5]).toHaveAccessibleName('Sun 13, Not recorded: 3, Illness/Stress');
  expect(weeklyDays[6]).toHaveAccessibleName('Mon 14, Taken: 1, Not recorded: 2, Period, Illness/Stress');
  expect(screen.getByText('Medication (green=taken/orange=late/yellow=missed)')).toBeInTheDocument();
});

test('greys out future dates in thisWeek and navigates on clicking today or past dates (even empty)', async () => {
  const { container } = renderApp('/diary', 'zh-HK');
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'thisWeek' } });
  const weekDays = container.querySelectorAll('#cal-this-week .calendar-day');
  // 2026-09-13 (Sun) and 2026-09-14 (Mon, today) are clickable buttons; 15..19 are future divs.
  expect(weekDays[0].tagName).toBe('BUTTON');
  expect(weekDays[1].tagName).toBe('BUTTON');
  expect(weekDays[1]).toHaveClass('today');
  expect(weekDays[2].tagName).toBe('DIV');
  expect(weekDays[2]).toHaveClass('future');
  expect(weekDays[2]).toHaveAttribute('aria-disabled', 'true');

  // Clicking a future day does not navigate.
  fireEvent.click(weekDays[2]);
  expect(screen.getByTestId('location')).toHaveTextContent('/diary');

  // Clicking an empty past day navigates to /diary/entries?date=2026-09-13.
  fireEvent.click(weekDays[0]);
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entries?date=2026-09-13');
});

test('localizes day indicator descriptions in Chinese', async () => {
  listMedications.mockResolvedValue(sampleMedications());
  listEntriesByDateRange.mockResolvedValue(sampleCalendarEntries());
  const { container } = renderApp();
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.querySelectorAll('#cal-past-7 .calendar-day')[2]).toHaveAccessibleName('四 10, 已服: 1, 遲服: 1, 漏服: 1');
});

test('localizes day indicator descriptions in simplified Chinese', async () => {
  listMedications.mockResolvedValue(sampleMedications());
  listEntriesByDateRange.mockResolvedValue(sampleCalendarEntries());
  const { container } = renderApp('/diary', 'zh-CN');
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.querySelectorAll('#cal-past-7 .calendar-day')[6]).toHaveAccessibleName('一 14, 已服: 1, 未记录: 2, 生理期, 疾病/压力');
});

test.each([
  ['zh-HK', '資料紀錄', '📥 匯入資料', '📤 匯出資料'],
  ['zh-CN', '数据记录', '📥 导入数据', '📤 导出数据'],
  ['en', 'Data records', '📥 Import data', '📤 Export data'],
])('renders the unified cloud sync card above 2-column local import/export buttons in %s', async (locale, heading, importLabel, exportLabel) => {
  const { container } = renderApp('/diary', locale);
  await act(async () => {
    await Promise.resolve();
  });

  expect(screen.getByText(heading)).toBeInTheDocument();
  const card = container.querySelector('.data-records-card');
  expect(card).not.toBeNull();
  const syncCard = card.querySelector('.cloud-sync-card');
  const localActions = card.querySelector('.local-backup-actions');
  expect(syncCard).not.toBeNull();
  expect(localActions).not.toBeNull();
  expect(syncCard.compareDocumentPosition(localActions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  expect(syncCard.querySelector('.cloud-sync-connect-btn')).not.toBeNull();
  const localButtons = localActions.querySelectorAll('button');
  expect(localButtons).toHaveLength(2);
  expect(localButtons[0]).toHaveTextContent(importLabel);
  expect(localButtons[1]).toHaveTextContent(exportLabel);

  // Section appears between .report-card and .privacy-note
  const reportCard = container.querySelector('.report-card');
  const privacyNote = container.querySelector('.privacy-note');
  expect(reportCard.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(card.compareDocumentPosition(privacyNote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('exports diary data as a standard zip download via export dialog and displays a status toast', async () => {
  const fakeBlob = new Blob(['zip-bytes'], { type: 'application/zip' });
  exportDiaryBackup.mockResolvedValueOnce({
    blob: fakeBlob,
    filename: 'beaware-diary-20260914-120000.zip',
    exportedAt: '2026-09-14T04:00:00.000Z',
    version: 'v0.2',
    encrypted: false,
    summary: { entries: 2, medications: 1, photos: 0 },
  });

  const createObjectURL = vi.fn(() => 'blob:mock-export-url');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { ...window.URL, createObjectURL, revokeObjectURL });
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  renderApp('/diary', 'zh-HK');
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.click(screen.getByRole('button', { name: '📤 匯出資料' }));
  const exportDialog = screen.getByRole('dialog');
  expect(exportDialog).toBeVisible();
  fireEvent.click(within(exportDialog).getByRole('button', { name: '匯出 (.zip)' }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(exportDiaryBackup).toHaveBeenCalledTimes(1);
  expect(createObjectURL).toHaveBeenCalledWith(fakeBlob);
  expect(clickSpy).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status')).toHaveTextContent('beaware-diary-20260914-120000.zip');

  await act(async () => {
    vi.advanceTimersByTime(1500);
  });
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-export-url');
});

test('supports optional passphrase-encrypted export with clear why/when/no-recovery guidance', async () => {
  const fakeBlob = new Blob(['enc-bytes'], { type: 'application/octet-stream' });
  exportDiaryBackup.mockResolvedValueOnce({
    blob: fakeBlob,
    filename: 'beaware-diary-20260914-120000.beaware.enc',
    exportedAt: '2026-09-14T04:00:00.000Z',
    version: 'v0.2',
    encrypted: true,
    summary: { entries: 1, medications: 0, photos: 0 },
  });

  const createObjectURL = vi.fn(() => 'blob:mock-enc-url');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { ...window.URL, createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.click(screen.getByRole('button', { name: '📤 Export data' }));
  const dialog = screen.getByRole('dialog');

  fireEvent.click(within(dialog).getByLabelText(/Encrypt backup with a passphrase/i));
  expect(within(dialog).getByText(/Why set a passphrase/i)).toBeInTheDocument();
  expect(within(dialog).getByText(/When you will need it/i)).toBeInTheDocument();
  expect(within(dialog).getByText(/Neither the Foundation nor Google stores your passphrase/i)).toBeInTheDocument();

  const submitBtn = within(dialog).getByRole('button', { name: /Encrypt & export/i });
  expect(submitBtn).toBeDisabled();

  fireEvent.change(within(dialog).getByLabelText(/^Passphrase$/i), { target: { value: 'my-secret-pass' } });
  fireEvent.change(within(dialog).getByLabelText(/Confirm passphrase/i), { target: { value: 'mismatch' } });
  expect(within(dialog).getByText(/do not match/i)).toBeInTheDocument();
  expect(submitBtn).toBeDisabled();

  fireEvent.change(within(dialog).getByLabelText(/Confirm passphrase/i), { target: { value: 'my-secret-pass' } });
  expect(submitBtn).toBeDisabled();

  fireEvent.click(within(dialog).getByLabelText(/I understand forgotten passphrases cannot be recovered/i));
  expect(submitBtn).not.toBeDisabled();

  fireEvent.click(submitBtn);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(exportDiaryBackup).toHaveBeenCalledWith(undefined, { passphrase: 'my-secret-pass' });
  expect(screen.getByRole('status')).toHaveTextContent('beaware-diary-20260914-120000.beaware.enc');
});

test('prompts for passphrase on encrypted backup import, retries on wrong passphrase, and merges on success', async () => {
  const parsed = {
    app: 'beaware-diary',
    version: 'v0.2',
    encrypted: true,
    exportedAt: '2026-09-14T04:00:00.000Z',
    stores: { entries: [], medications: [], medicationPhotos: [], tombstones: [] },
    summary: { entries: 2, medications: 1, photos: 0 },
  };
  parseDiaryBackup
    .mockRejectedValueOnce(new BackupError('PASSPHRASE_REQUIRED', 'Encrypted'))
    .mockRejectedValueOnce(new BackupError('INVALID_PASSPHRASE', 'Wrong'))
    .mockResolvedValueOnce(parsed);
  mergeDiaryBackup.mockResolvedValueOnce({
    entries: { added: 2, updated: 0, skipped: 0 },
    medications: { added: 1, updated: 0, skipped: 0 },
    photos: { added: 0, updated: 0, skipped: 0 },
  });

  const { container } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  const input = container.querySelector('input[type="file"]');
  const file = new File(['enc'], 'backup.beaware.enc', { type: 'application/octet-stream' });

  fireEvent.change(input, { target: { files: [file] } });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  const unlockDialog = screen.getByRole('dialog');
  expect(within(unlockDialog).getByRole('heading', { name: /Enter backup passphrase/i })).toBeInTheDocument();

  // Wrong passphrase keeps dialog open with inline error
  fireEvent.change(within(unlockDialog).getByLabelText(/^Passphrase$/i), { target: { value: 'wrong-pass' } });
  fireEvent.click(within(unlockDialog).getByRole('button', { name: /Unlock & continue/i }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(parseDiaryBackup).toHaveBeenNthCalledWith(2, file, { passphrase: 'wrong-pass' });
  expect(within(unlockDialog).getByRole('alert')).toHaveTextContent(/Incorrect passphrase/i);

  // Correct passphrase proceeds to merge ConfirmDialog
  fireEvent.change(within(unlockDialog).getByLabelText(/^Passphrase$/i), { target: { value: 'right-pass' } });
  fireEvent.click(within(unlockDialog).getByRole('button', { name: /Unlock & continue/i }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(parseDiaryBackup).toHaveBeenNthCalledWith(3, file, { passphrase: 'right-pass' });
  expect(screen.getByRole('heading', { name: 'Import and merge data?' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Merge & import' }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mergeDiaryBackup).toHaveBeenCalledWith(parsed);
});

test('validates selected backup file, confirms merge, refreshes dashboard hooks, and shows summary toast', async () => {
  const parsed = {
    app: 'beaware-diary',
    version: 'v0.1',
    exportedAt: '2026-09-14T04:00:00.000Z',
    stores: { entries: [], medications: [], medicationPhotos: [] },
    summary: { entries: 4, medications: 2, photos: 1 },
  };
  parseDiaryBackup.mockResolvedValue(parsed);
  mergeDiaryBackup.mockResolvedValueOnce({
    entries: { added: 3, updated: 1, skipped: 0 },
    medications: { added: 1, updated: 0, skipped: 1 },
    photos: { added: 1, updated: 0, skipped: 0 },
  });

  const { container } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });
  const initialListRecentCalls = listRecent.mock.calls.length;
  const initialCalendarCalls = listEntriesByDateRange.mock.calls.length;

  const input = container.querySelector('input[type="file"]');
  expect(input).not.toBeNull();
  const file = new File(['mock'], 'backup.zip', { type: 'application/zip' });

  // Cancel flow first: opens confirm dialog, cancel does not merge
  fireEvent.change(input, { target: { files: [file] } });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(parseDiaryBackup).toHaveBeenCalledWith(file);
  expect(screen.getByRole('heading', { name: 'Import and merge data?' })).toBeInTheDocument();
  expect(screen.getByText(/v0\.1/)).toBeInTheDocument();
  expect(screen.getByText(/4 diary entries/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(mergeDiaryBackup).not.toHaveBeenCalled();

  // Confirm flow: merges and refreshes dashboard data
  fireEvent.change(input, { target: { files: [file] } });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Merge & import' }));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(mergeDiaryBackup).toHaveBeenCalledWith(parsed);
  expect(listRecent.mock.calls.length).toBeGreaterThan(initialListRecentCalls);
  expect(listEntriesByDateRange.mock.calls.length).toBeGreaterThan(initialCalendarCalls);
  expect(screen.getByRole('status')).toHaveTextContent('4 added, 1 updated, 1 skipped');
});

test('shows localized error message for unsupported version or invalid backup file without opening confirm dialog', async () => {
  parseDiaryBackup.mockRejectedValueOnce(new BackupError('UNSUPPORTED_VERSION', 'Unsupported', { version: 'v2.0' }));

  const { container } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  const input = container.querySelector('input[type="file"]');
  const file = new File(['mock'], 'future.zip', { type: 'application/zip' });
  fireEvent.change(input, { target: { files: [file] } });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(screen.queryByRole('heading', { name: 'Import and merge data?' })).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(/v2\.0/);

  parseDiaryBackup.mockRejectedValueOnce(new BackupError('INVALID_ARCHIVE', 'Corrupt'));
  fireEvent.change(input, { target: { files: [file] } });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(screen.getByRole('alert')).toHaveTextContent(/valid backup/i);
});

test('renders unified Google Drive sync card with status pill, collapsible settings drawer, conflict, passphrase, and disconnect flows', async () => {
  const mockSync = {
    ...defaultSyncMock(),
    configured: true,
    connected: false,
  };
  useDiarySync.mockImplementation(() => mockSync);

  const { container, rerender } = renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  const connectBtn = screen.getByRole('button', { name: /Connect Google Drive sync/i });
  expect(connectBtn).toBeInTheDocument();
  expect(screen.getByText('Google Drive sync')).toBeInTheDocument();
  fireEvent.click(connectBtn);
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockSync.connectAndSync).toHaveBeenCalledTimes(1);

  // Switch to connected synced state: drawer is collapsed by default
  mockSync.connected = true;
  mockSync.status = 'synced';
  mockSync.lastSyncedAt = '2026-09-14T04:15:00.000Z';
  mockSync.encryptionEnabled = false;

  rerender(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/diary']}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );

  expect(container.querySelector('.cloud-sync-status-pill')).toHaveTextContent('Synced');
  expect(container.querySelector('.cloud-sync-status-text')).toHaveTextContent(/Last synced:/i);
  expect(container.querySelector('.cloud-sync-encryption-badge')).toHaveTextContent(/Not encrypted/i);
  expect(screen.getByRole('button', { name: /Sync now/i })).toBeInTheDocument();

  const settingsToggle = screen.getByRole('button', { name: /Settings/i });
  expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: /Disconnect Google Drive/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Set backup passphrase/i })).not.toBeInTheDocument();

  // Expand settings drawer -> passphrase and disconnect controls become visible
  fireEvent.click(settingsToggle);
  expect(settingsToggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: /Set backup passphrase/i })).toBeVisible();
  expect(screen.getByRole('button', { name: /Disconnect Google Drive/i })).toBeVisible();

  // Collapse settings drawer again
  fireEvent.click(settingsToggle);
  expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: /Disconnect Google Drive/i })).not.toBeInTheDocument();

  // Switch to connected state with conflict + unsynced count + encryption enabled
  mockSync.status = 'conflict';
  mockSync.unsyncedCount = 2;
  mockSync.encryptionEnabled = true;
  mockSync.pendingConflicts = [
    {
      key: 'entries:c1',
      store: 'entries',
      id: 'c1',
      kind: 'edit-edit',
      localRecord: { id: 'c1', type: 'seizure', time: '2026-09-14T10:00', updatedAt: '2026-09-14T10:05:00.000Z', data: { notes: 'Local' } },
      remoteRecord: { id: 'c1', type: 'seizure', time: '2026-09-14T10:00', updatedAt: '2026-09-14T10:06:00.000Z', data: { notes: 'Drive' } },
      localDeletedAt: null,
      remoteDeletedAt: null,
    },
  ];

  rerender(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/diary']}>
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );

  expect(container.querySelector('.cloud-sync-card')).toHaveClass('is-conflict');
  expect(container.querySelector('.cloud-sync-status-pill')).toHaveTextContent('Action needed');
  expect(container.querySelector('.cloud-sync-encryption-badge')).toHaveClass('is-encrypted');
  expect(screen.getByRole('button', { name: /Sync now \(2\)/i })).toHaveClass('cloud-sync-btn-primary');
  expect(screen.getByText(/1 conflict\(s\) need your decision/i)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Resolve sync conflicts \(1\)/i }));
  const conflictDialog = screen.getByRole('dialog');
  fireEvent.click(within(conflictDialog).getByRole('radio', { name: 'Keep both' }));
  fireEvent.click(within(conflictDialog).getByRole('button', { name: 'Apply & sync' }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockSync.resolveConflictsAndSync).toHaveBeenCalledWith({ 'entries:c1': 'keep-both' });

  // Open settings drawer to disconnect
  fireEvent.click(screen.getByRole('button', { name: /Settings/i }));
  fireEvent.click(screen.getByRole('button', { name: /Disconnect Google Drive/i }));
  const discDialog = screen.getByRole('dialog');
  fireEvent.click(within(discDialog).getByRole('button', { name: 'Disconnect' }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockSync.disconnect).toHaveBeenCalledTimes(1);

  // Restore default unconfigured mock
  useDiarySync.mockImplementation(() => defaultSyncMock());
});

test('opens a localized administrator notice dialog when Google Drive sync is not configured properly', async () => {
  const unconfiguredSync = {
    ...defaultSyncMock(),
    configured: false,
    connected: false,
  };
  useDiarySync.mockImplementation(() => unconfiguredSync);

  renderApp('/diary', 'en');
  await act(async () => {
    await Promise.resolve();
  });

  fireEvent.click(screen.getByRole('button', { name: /Connect Google Drive sync/i }));
  expect(unconfiguredSync.connectAndSync).not.toHaveBeenCalled();

  const dialog = screen.getByRole('dialog', { name: 'Google Drive sync not configured' });
  expect(dialog).toBeVisible();
  expect(dialog).toHaveTextContent(/contact the website administrator/i);

  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
  expect(screen.queryByRole('dialog', { name: 'Google Drive sync not configured' })).not.toBeInTheDocument();

  useDiarySync.mockImplementation(() => defaultSyncMock());
});
