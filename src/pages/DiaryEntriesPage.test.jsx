import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';
import { listEntries } from '../services/diaryEntries';

vi.mock('../services/diaryEntries', () => ({
  addEntry: vi.fn(async (input) => ({ id: 'stub-entry', createdAt: '', updatedAt: '', ...input })),
  getEntry: vi.fn(async () => undefined),
  updateEntry: vi.fn(async () => undefined),
  deleteEntry: vi.fn(async () => undefined),
  listEntries: vi.fn(async () => []),
  listEntriesByDateRange: vi.fn(async () => []),
  listRecent: vi.fn(async () => []),
}));

function Location() { const { pathname } = useLocation(); return <div data-testid="location">{pathname}</div>; }
function renderApp(path = '/diary/entries', locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(<I18nProvider i18n={i18n}><MemoryRouter initialEntries={[path]}><Location /><AppRoutes /></MemoryRouter></I18nProvider>);
}

// Stored entries newest-first with strictly descending unique times, so a
// page boundary is always identifiable.
function storedEntry(i) {
  const hour = 23 - Math.floor(i / 60);
  const minute = 59 - (i % 60);
  return {
    id: `e${String(i).padStart(3, '0')}`,
    type: 'seizure',
    time: `2026-10-01T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    createdAt: '',
    updatedAt: '',
    data: { severity: 'minor', pattern: 'single', clusterCount: 2, auras: [], triggers: [], notes: `entry ${i}` },
  };
}
const allEntries = (count) => Array.from({ length: count }, (_, i) => storedEntry(i));

function mockStoredRows(rows) {
  listEntries.mockImplementation(({ before, type, date }) => {
    let matching = type && type !== 'all' ? rows.filter((row) => row.type === type) : rows;
    if (date) {
      matching = matching.filter((row) => (row.type === 'medication' && row.data?.date ? row.data.date : row.time.slice(0, 10)) === date);
    }
    const start = before ? matching.findIndex((row) => row.id === before[1]) + 1 : 0;
    return Promise.resolve(matching.slice(start, start + 25));
  });
}

beforeEach(() => {
  listEntries.mockReset();
});

test('renders the first 25 of 60 entries and pages in the next 25 on sentinel intersection', async () => {
  mockStoredRows(allEntries(60));
  const { container } = renderApp('/diary/entries', 'en');

  await screen.findByText('2026-10-01 23:35'); // 25th card (entry 24)
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(25);
  expect(container.querySelector('.entries-sentinel')).not.toBeNull();
  expect(container.querySelector('.entries-end')).toBeNull();

  await act(async () => {
    window.__triggerIntersection(true);
  });
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(50);
  // The cursor must be the [time, id] of the last rendered card (entry 24).
  expect(listEntries.mock.calls[1][0].before).toEqual([storedEntry(24).time, 'e024']);

  await act(async () => {
    window.__triggerIntersection(true);
  });
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(60);
  expect(listEntries.mock.calls[2][0].before).toEqual([storedEntry(49).time, 'e049']);
  expect(container.querySelector('.entries-sentinel')).toBeNull();
  expect(container.querySelector('.entries-end')).not.toBeNull();
  expect(listEntries).toHaveBeenCalledTimes(3);
});

test('a short page renders everything immediately with the end marker and no sentinel', async () => {
  mockStoredRows(allEntries(10));
  const { container } = renderApp('/diary/entries', 'en');

  await screen.findByText('2026-10-01 23:50'); // 10th card (entry 9)
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(10);
  expect(container.querySelector('.entries-sentinel')).toBeNull();
  expect(container.querySelector('.entries-end')).not.toBeNull();
  expect(listEntries).toHaveBeenCalledTimes(1);
});

test('shows the empty state when nothing is stored', async () => {
  listEntries.mockResolvedValue([]);
  const { container } = renderApp('/diary/entries', 'zh-HK');
  expect(await screen.findByText('尚無記錄。已儲存的記錄會顯示在這裡。')).toBeInTheDocument();
  expect(container.querySelector('.recent-entry-card')).toBeNull();
  expect(container.querySelector('.entries-end')).toBeNull();
});

test('a failed load shows the records-unavailable line, not the empty state', async () => {
  listEntries.mockRejectedValue(new Error('storage unavailable'));
  const { container } = renderApp('/diary/entries', 'zh-HK');
  expect(await screen.findByText('無法讀取記錄 — 此裝置暫時無法開啟日記儲存空間。')).toBeInTheDocument();
  expect(container.querySelector('.recent-empty')).toBeNull();
});

test('intersections while a page is in flight do not fire extra fetches', async () => {
  const rows = allEntries(60);
  let resolveSecond;
  listEntries
    .mockResolvedValueOnce(rows.slice(0, 25))
    .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
  const { container } = renderApp('/diary/entries', 'en');
  await screen.findByText('2026-10-01 23:35');

  await act(async () => {
    window.__triggerIntersection(true);
  });
  window.__triggerIntersection(true);
  await act(async () => {
    await Promise.resolve();
  });
  expect(listEntries).toHaveBeenCalledTimes(2);

  await act(async () => {
    resolveSecond(rows.slice(25, 50));
  });
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(50);
});

test('back button returns to /diary with vt-slide-out-right', async () => {
  mockStoredRows(allEntries(3));
  let finishTransition;
  document.startViewTransition = vi.fn((callback) => {
    callback();
    return { finished: new Promise((resolve) => { finishTransition = resolve; }) };
  });
  try {
    renderApp('/diary/entries', 'zh-HK');
    await screen.findByText('全部記錄');
    fireEvent.click(screen.getByRole('button', { name: '← 返回' }));
    expect(document.startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement).toHaveClass('vt-slide-out-right');
    expect(screen.getByTestId('location')).toHaveTextContent('/diary');
    await act(async () => {
      finishTransition();
    });
    expect(document.documentElement).not.toHaveClass('vt-slide-out-right');
  } finally {
    delete document.startViewTransition;
  }
});

test('tapping a card opens its detail view', async () => {
  mockStoredRows(allEntries(3));
  const { container } = renderApp('/diary/entries', 'en');
  await screen.findByText('2026-10-01 23:59');

  fireEvent.click(container.querySelector('.recent-entry-card'));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/entry/e000');
});

test('shows a delete toast for 2 s only when mounted with { deleted: true } navigation state', async () => {
  mockStoredRows(allEntries(3));
  vi.useFakeTimers();
  try {
    renderApp({ pathname: '/diary/entries', state: { deleted: true } }, 'en');
    expect(screen.getByRole('status')).toHaveTextContent('Entry deleted');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }

  // A normal open has no toast.
  renderApp('/diary/entries', 'en');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('filters entries by type via the filter bar and shows filtered empty state when none match', async () => {
  const mixed = [
    { ...storedEntry(0), type: 'seizure' },
    {
      id: 'm1',
      type: 'medication',
      time: '2026-10-01T20:00',
      createdAt: '',
      updatedAt: '',
      data: { mode: 'scheduled', date: '2026-10-01', slot: 'evening', status: 'taken', items: [{ name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }], notes: '' },
    },
  ];
  mockStoredRows(mixed);
  const { container } = renderApp('/diary/entries', 'en');

  await screen.findByText('2026-10-01 23:59');
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(2);
  const filterBar = screen.getByRole('group', { name: 'Filter entries by type' });
  expect(within(filterBar).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(within(filterBar).getByRole('button', { name: /Medication record/i }));
  await screen.findByText('2026-10-01 20:00');
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(1);
  expect(listEntries).toHaveBeenLastCalledWith({ limit: 25, before: undefined, type: 'medication' });

  fireEvent.click(within(filterBar).getByRole('button', { name: /Headache record/i }));
  expect(await screen.findByText('No matching entries for this filter.')).toBeInTheDocument();
  expect(within(filterBar).getByRole('button', { name: 'All' })).toBeVisible();
});

test('filters entries by ?date=YYYY-MM-DD, combines with type filter, and clears date filter', async () => {
  const rows = [
    { ...storedEntry(0), id: 'd14-s', type: 'seizure', time: '2026-09-14T16:00' },
    { ...storedEntry(1), id: 'd14-h', type: 'headache', time: '2026-09-14T10:00' },
    { ...storedEntry(2), id: 'd13-s', type: 'seizure', time: '2026-09-13T09:00' },
  ];
  mockStoredRows(rows);
  const { container } = renderApp('/diary/entries?date=2026-09-14', 'en');

  await screen.findByText('2026-09-14 16:00');
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(2);
  expect(listEntries).toHaveBeenCalledWith({ limit: 25, before: undefined, type: undefined, date: '2026-09-14' });
  expect(screen.getByText('2026-09-14')).toBeInTheDocument();

  // Combine with type filter
  const filterBar = screen.getByRole('group', { name: 'Filter entries by type' });
  fireEvent.click(within(filterBar).getByRole('button', { name: /Seizure record/i }));
  await act(async () => {
    await Promise.resolve();
  });
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(1);
  expect(listEntries).toHaveBeenLastCalledWith({ limit: 25, before: undefined, type: 'seizure', date: '2026-09-14' });

  // Clear date filter -> reloads all seizures across dates
  fireEvent.click(screen.getByRole('button', { name: 'Clear date filter' }));
  await screen.findByText('2026-09-13 09:00');
  expect(container.querySelectorAll('.recent-entry-card')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Clear date filter' })).not.toBeInTheDocument();
});

test('shows date-scoped empty state when no entries exist on the requested date', async () => {
  mockStoredRows([]);
  renderApp('/diary/entries?date=2026-09-10', 'en');
  expect(await screen.findByText('No entries on this date.')).toBeInTheDocument();
});

test('ignores malformed ?date= query params safely', async () => {
  mockStoredRows(allEntries(2));
  renderApp('/diary/entries?date=not-a-date', 'en');
  await screen.findByText('2026-10-01 23:59');
  expect(listEntries).toHaveBeenCalledWith({ limit: 25, before: undefined, type: undefined });
  expect(screen.queryByRole('button', { name: 'Clear date filter' })).not.toBeInTheDocument();
});
