import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';
import { addEntry, listEntries } from '../services/diaryEntries';
import { addMedication } from '../services/medications';

function Location() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderMedRoute(initialEntry = '/diary/event/medication', locale = 'en') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Location />
        <AppRoutes />
      </MemoryRouter>
    </I18nProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('zero-config state shows ad-hoc form with Profile shortcut and no Missed button', async () => {
  renderMedRoute('/diary/event/medication', 'en');

  await waitFor(() => {
    expect(screen.getByRole('button', { name: /Set up baseline medications/i })).toBeVisible();
  });
  expect(screen.queryByRole('button', { name: /Missed/i })).toBeNull();

  fireEvent.change(screen.getByLabelText(/Medication name/i), { target: { value: 'Keppra' } });
  fireEvent.change(screen.getByLabelText(/^Dose$/i), { target: { value: '500' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(async () => {
    const saved = await listEntries({ limit: 10 });
    expect(saved).toHaveLength(1);
    expect(saved[0].type).toBe('medication');
    expect(saved[0].data.mode).toBe('adhoc');
    expect(saved[0].data.status).toBe('taken');
    expect(saved[0].data.items[0]).toMatchObject({ name: 'Keppra', dose: '500', status: 'taken' });
  });
});

test('scheduled mode derives slots from Profile medications and logs Taken / Taken late with per-drug checkboxes', async () => {
  const today = new Date().toISOString().slice(0, 10);
  await addMedication({
    drugId: 'levetiracetam',
    name: 'Levetiracetam (Keppra)',
    unit: 'mg',
    scheduleType: 'scheduled',
    frequency: 'BID',
    slots: [
      { slot: 'morning', dose: '500', time: '08:00' },
      { slot: 'evening', dose: '1000', time: '20:00' },
    ],
    startDate: '2026-01-01',
  });
  await addMedication({
    drugId: 'lamotrigine',
    name: 'Lamotrigine (Lamictal)',
    unit: 'mg',
    scheduleType: 'scheduled',
    frequency: 'QD',
    slots: [{ slot: 'morning', dose: '50', time: '08:00' }],
    startDate: '2026-01-01',
  });

  renderMedRoute('/diary/event/medication', 'en');

  await waitFor(() => {
    expect(screen.getByRole('button', { name: /Morning/i })).toBeVisible();
  });
  expect(screen.getByRole('button', { name: /Evening/i })).toBeVisible();

  // Select Morning slot, switch to Taken late, uncheck Lamotrigine (partial intake)
  fireEvent.click(screen.getByRole('button', { name: /Morning/i }));
  fireEvent.click(screen.getByRole('button', { name: /Taken late/i }));
  const checkboxes = screen.getAllByRole('checkbox');
  expect(checkboxes).toHaveLength(2);
  fireEvent.click(checkboxes[1]); // uncheck second drug

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(async () => {
    const saved = await listEntries({ limit: 10 });
    expect(saved).toHaveLength(1);
    expect(saved[0].data).toMatchObject({
      mode: 'scheduled',
      date: today,
      slot: 'morning',
      status: 'late',
    });
    expect(saved[0].data.items).toHaveLength(1);
    expect(saved[0].data.items[0].status).toBe('late');
  });
});

test('edit mode (?edit=<id>) pre-fills stored entry, updates in place, and returns to detail view', async () => {
  const existing = await addEntry({
    type: 'medication',
    time: '2026-09-14T08:15',
    data: {
      mode: 'adhoc',
      date: '2026-09-14',
      slot: null,
      status: 'taken',
      items: [{ medicationId: null, photoId: null, name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
      notes: 'initial note',
    },
  });

  renderMedRoute(`/diary/event/medication?edit=${existing.id}`, 'en');

  await waitFor(() => {
    expect(screen.getByLabelText(/Medication name/i)).toHaveValue('Keppra');
  });
  fireEvent.click(screen.getByRole('button', { name: /Taken late/i }));
  fireEvent.change(screen.getByLabelText(/Notes/i), { target: { value: 'updated note' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(screen.getByTestId('location')).toHaveTextContent(`/diary/entry/${existing.id}`);
  });
  const all = await listEntries({ limit: 10 });
  expect(all).toHaveLength(1);
  expect(all[0].data.status).toBe('late');
  expect(all[0].data.notes).toBe('updated note');
});

test('unsaved changes trigger ConfirmDialog on Back', async () => {
  renderMedRoute('/diary/event/medication', 'en');
  await waitFor(() => {
    expect(screen.getByLabelText(/Medication name/i)).toBeVisible();
  });
  fireEvent.change(screen.getByLabelText(/Medication name/i), { target: { value: 'Draft' } });
  fireEvent.click(screen.getByRole('button', { name: '← Back' }));

  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Leave' }));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/event');
});

test('zero-config setup button navigates to /diary/profile with meds expanded and highlighted', async () => {
  const { container } = renderMedRoute('/diary/event/medication', 'en');
  const setupBtn = await screen.findByRole('button', { name: /Set up baseline medications/i });
  fireEvent.click(setupBtn);

  expect(screen.getByTestId('location')).toHaveTextContent('/diary/profile');
  const medsSection = container.querySelector('[data-testid="accordion-meds"]');
  expect(medsSection).toHaveClass('active');
  expect(medsSection).toHaveClass('is-highlighted');
});

test('unsaved changes on MedicationEventPage also block BottomNav navigation', async () => {
  renderMedRoute('/diary/event/medication', 'en');
  const nameInput = await screen.findByLabelText(/Medication name/i);
  fireEvent.change(nameInput, { target: { value: 'Draft med' } });

  fireEvent.click(screen.getByRole('link', { name: 'Resource' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/event/medication');

  fireEvent.click(screen.getByRole('link', { name: 'Resource' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave' }));
  expect(screen.getByTestId('location')).toHaveTextContent('/resource');
});
