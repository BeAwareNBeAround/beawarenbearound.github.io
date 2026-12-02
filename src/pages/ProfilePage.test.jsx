import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../App';
import { activateLocale, i18n } from '../i18n/setup';
import { addEntry } from '../services/diaryEntries';
import { addMedication } from '../services/medications';
import { contactHrefs } from '../utils/contactLinks';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Location() { return <div data-testid="location">{useLocation().pathname}</div>; }
function renderApp(locale = 'zh-HK') {
  activateLocale(locale);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
  return render(<I18nProvider i18n={i18n}><MemoryRouter initialEntries={['/diary/profile']}><Location /><AppRoutes /></MemoryRouter></I18nProvider>);
}
function open(container, id) { const section = container.querySelector(`[data-testid="accordion-${id}"]`); fireEvent.click(within(section).getByRole('button')); return section; }

test.each([
  ['zh-HK', '← 返回', '個人醫療檔案', '儲存'],
  ['zh-CN', '← 返回', '个人医疗档案', '保存'],
  ['en', '← Back', 'Medical Profile', 'Save'],
])('localized profile and shared shell in %s', (locale, back, title, save) => {
  const { container } = renderApp(locale);
  const header = container.querySelector('.subview-header.diary-subheader');
  expect(container.querySelector('.app-header')).toBeNull();
  expect(container.querySelector('.app-container')).not.toContainElement(header);
  expect(within(header).getByRole('button', { name: back })).toHaveAttribute('type', 'button');
  expect(within(header).getByText(title)).toBeVisible();
  expect(within(header).getByRole('button', { name: save })).toBeVisible();
  expect(container.querySelectorAll('header')).toHaveLength(1);
  expect(container.querySelector('.bottom-nav a[href="/diary"]')).toHaveAttribute('aria-current', 'page');
  fireEvent.click(within(header).getByRole('button', { name: back }));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary');
  expect(document.body).not.toHaveClass('page-profile');
});

test('back button returns to /diary with vt-slide-out-right', async () => {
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
    renderApp('zh-HK');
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

test('accordion buttons operate independently and content clicks do not close them', () => {
  const { container } = renderApp();
  const ids = ['basics', 'meds', 'contacts', 'auras', 'triggers', 'investigations'];
  for (const id of ids) {
    const section = open(container, id);
    expect(section).toHaveClass('active');
    expect(within(section).getByRole('button', { expanded: true })).toBeVisible();
    fireEvent.click(section.querySelector('.accordion-content'));
    expect(section).toHaveClass('active');
  }
  fireEvent.click(within(container.querySelector('[data-testid="accordion-basics"]')).getByRole('button', { expanded: true }));
  expect(container.querySelector('[data-testid="accordion-basics"]')).not.toHaveClass('active');
  for (const id of ids.slice(1)) expect(container.querySelector(`[data-testid="accordion-${id}"]`)).toHaveClass('active');
});

test('contact links update and added contacts can be removed', () => {
  const { container } = renderApp();
  const section = open(container, 'contacts');
  const first = section.querySelector('.contact-card');
  expect(first.querySelector('.remove-btn')).toBeNull();
  fireEvent.change(first.querySelector('.phone-input'), { target: { value: '+852 9876-5432' } });
  expect(first.querySelector('.call-link')).toHaveAttribute('href', 'tel:+85298765432');
  expect(first.querySelector('.sms-link').getAttribute('href')).toMatch(/^sms:\+85298765432\?body=/);
  expect(first.querySelector('.wa-link').getAttribute('href')).toMatch(/^https:\/\/wa\.me\/85298765432\?text=/);
  fireEvent.click(within(section).getByRole('button', { name: '+ 新增聯絡人' }));
  expect(section.querySelectorAll('.contact-card')).toHaveLength(2);
  fireEvent.click(section.querySelector('.contact-card .remove-btn'));
  expect(section.querySelectorAll('.contact-card')).toHaveLength(1);
});

test.each(['', '+', '   ', '()-'])('digitless phone %j has no emergency links', (phone) => {
  expect(contactHrefs(phone, 'Emergency')).toEqual({ call: '#', sms: '#', wa: '#' });
});

test.each([
  ['zh-HK', '緊急通知：我目前可能正在經歷腦癇發作，請協助我。'],
  ['zh-CN', '紧急通知：我目前可能正在经历脑痫发作，请协助我。'],
  ['en', 'Emergency notice: I may currently be experiencing a seizure, please assist me.'],
])('emergency contact links use the %s message', (locale, message) => {
  const { container } = renderApp(locale);
  const section = open(container, 'contacts');
  fireEvent.change(section.querySelector('.phone-input'), { target: { value: '+852 9876-5432' } });
  expect(section.querySelector('.sms-link')).toHaveAttribute('href', `sms:+85298765432?body=${encodeURIComponent(message)}`);
  expect(section.querySelector('.wa-link')).toHaveAttribute('href', `https://wa.me/85298765432?text=${encodeURIComponent(message)}`);
});

test('tag selections survive locale change and custom items can be added and removed', () => {
  const { container } = renderApp();
  const auras = open(container, 'auras');
  const triggers = open(container, 'triggers');
  const contacts = open(container, 'contacts');
  const investigations = open(container, 'investigations');
  for (const id of ['a1', 'a8', 't1', 't7', 'l1', 'l8']) fireEvent.click(container.querySelector(`label[for="${id}"]`));
  const phone = contacts.querySelector('.phone-input');
  fireEvent.change(phone, { target: { value: '+852 9876-5432' } });
  const auraList = auras.querySelector('#custom-aura-list');
  fireEvent.click(auraList.nextElementSibling);
  fireEvent.change(auraList.querySelector('input'), { target: { value: 'Rising sensation' } });
  fireEvent.click(within(investigations).getByRole('button', { name: '+ 新增檢查紀錄' }));
  const type = investigations.querySelectorAll('.investigation-card')[1].querySelector('select');
  fireEvent.change(type, { target: { value: 'MRI' } });
  act(() => {
    activateLocale('en');
  });
  for (const id of ['a1', 'a8', 't1', 't7', 'l1', 'l8']) expect(container.querySelector(`#${id}`)).toBeChecked();
  expect(contacts.querySelector('.phone-input')).toHaveValue('+852 9876-5432');
  expect(auraList.querySelector('input')).toHaveValue('Rising sensation');
  expect(investigations.querySelectorAll('.investigation-card')[1].querySelector('select')).toHaveValue('MRI');
  const message = 'Emergency notice: I may currently be experiencing a seizure, please assist me.';
  expect(contacts.querySelector('.sms-link')).toHaveAttribute('href', `sms:+85298765432?body=${encodeURIComponent(message)}`);
  expect(contacts.querySelector('.wa-link')).toHaveAttribute('href', `https://wa.me/85298765432?text=${encodeURIComponent(message)}`);
  fireEvent.click(within(auraList).getByRole('button'));
  expect(auraList.querySelectorAll('input')).toHaveLength(0);
  const triggerList = triggers.querySelector('#custom-trigger-list');
  fireEvent.click(triggerList.nextElementSibling);
  expect(triggerList.querySelectorAll('input')).toHaveLength(1);
  fireEvent.click(within(triggerList).getByRole('button'));
  expect(triggerList.querySelectorAll('input')).toHaveLength(0);
});

test('investigations keep the initial card and remove additional cards', () => {
  const { container } = renderApp();
  const section = open(container, 'investigations');
  expect(section.querySelector('.investigation-card .remove-btn')).toBeNull();
  fireEvent.click(within(section).getByRole('button', { name: '+ 新增檢查紀錄' }));
  expect(section.querySelectorAll('.investigation-card')).toHaveLength(2);
  fireEvent.click(section.querySelector('.investigation-card .remove-btn'));
  expect(section.querySelectorAll('.investigation-card')).toHaveLength(1);
});

test.each([['zh-HK', '儲存', '檔案已儲存'], ['zh-CN', '保存', '档案已保存'], ['en', 'Save', 'Profile saved']])('save toast dismisses in %s', (locale, save, message) => {
  renderApp(locale); vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: save }));
  expect(screen.getByRole('status')).toHaveTextContent(message);
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  vi.useRealTimers();
});

test('medications accordion persists added, adjusted, stopped, and deleted medications in IndexedDB', async () => {
  const { container, unmount } = renderApp('en');
  const medsSection = open(container, 'meds');

  // Add a medication via the dialog
  fireEvent.click(within(medsSection).getByRole('button', { name: '+ Add medication' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Medication name/i), { target: { value: 'Keppra' } });
  fireEvent.click(within(dialog).getByRole('button', { name: /Levetiracetam \(Keppra\)/i }));

  // Set asymmetric doses (500 morning, 1000 evening)
  const doseInputs = within(dialog).getAllByLabelText(/Dose/i);
  fireEvent.change(doseInputs[0], { target: { value: '500' } });
  fireEvent.change(doseInputs[1], { target: { value: '1000' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save medication' }));

  await waitFor(() => {
    expect(within(medsSection).getByText(/Levetiracetam \(Keppra\)/i)).toBeVisible();
  });
  expect(within(medsSection).getByText(/Morning 500 mg/i)).toBeVisible();
  expect(within(medsSection).getByText(/Evening 1000 mg/i)).toBeVisible();

  // Re-mount ProfilePage and verify persistence from IndexedDB
  unmount();
  const second = renderApp('en');
  const medsSection2 = open(second.container, 'meds');
  await waitFor(() => {
    expect(within(medsSection2).getByText(/Levetiracetam \(Keppra\)/i)).toBeVisible();
  });

  // Adjust dose -> old record moves to Past/Discontinued
  fireEvent.click(within(medsSection2).getByRole('button', { name: 'Adjust dose' }));
  const adjustDialog = screen.getByRole('dialog');
  const adjustDoses = within(adjustDialog).getAllByLabelText(/Dose/i);
  fireEvent.change(adjustDoses[0], { target: { value: '750' } });
  fireEvent.click(within(adjustDialog).getByRole('button', { name: 'Save medication' }));

  await waitFor(() => {
    expect(within(medsSection2).getByText(/Morning 750 mg/i)).toBeVisible();
  });
  expect(within(medsSection2).getByRole('button', { name: /Past \/ Discontinued \(1\)/i })).toBeVisible();

  // Delete active medication via ConfirmDialog
  fireEvent.click(within(medsSection2).getByRole('button', { name: 'Delete' }));
  const confirmDialog = await screen.findByRole('dialog');
  fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }));
  await waitFor(() => {
    expect(within(medsSection2).queryByText(/Morning 750 mg/i)).not.toBeInTheDocument();
  });
});

test('medication dialog supports icon + color picker, default dosage autofill, and localized units', async () => {
  const { container } = renderApp('zh-HK');
  const medsSection = open(container, 'meds');

  fireEvent.click(within(medsSection).getByRole('button', { name: /\+ 新增藥物/ }));
  const dialog = screen.getByRole('dialog');

  // Select oval pill icon and yellow color
  fireEvent.click(within(dialog).getByRole('button', { name: '橢圓形藥丸' }));
  fireEvent.click(within(dialog).getByRole('button', { name: '黃色' }));
  expect(dialog.querySelector('svg[data-med-icon="oval-pill"]')).toHaveAttribute('data-med-color', 'yellow');

  // Enter medication name and switch unit to tablet (粒)
  fireEvent.change(within(dialog).getByLabelText(/藥物名稱/), { target: { value: 'Lamictal' } });
  fireEvent.change(within(dialog).getByLabelText(/單位/), { target: { value: 'tablet' } });

  // Tap unit-aware suggestion "半" for default dosage amount -> autofills both morning & evening slots
  fireEvent.click(within(dialog).getByRole('button', { name: '半' }));
  const amountInput = within(dialog).getByLabelText('預設份量');
  expect(amountInput).toHaveValue('半');
  const slotDoses = within(dialog).getAllByLabelText(/劑量/);
  expect(slotDoses[0]).toHaveValue('半');
  expect(slotDoses[1]).toHaveValue('半');

  // Override evening slot manually, then change default amount -> only uncustomized morning slot updates
  fireEvent.change(slotDoses[1], { target: { value: '1' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '2' }));
  expect(slotDoses[0]).toHaveValue('2');
  expect(slotDoses[1]).toHaveValue('1');

  fireEvent.click(within(dialog).getByRole('button', { name: '儲存藥物' }));

  await waitFor(() => {
    expect(within(medsSection).getByText('Lamictal')).toBeVisible();
  });
  expect(medsSection.querySelector('svg[data-med-icon="oval-pill"]')).toHaveAttribute('data-med-color', 'yellow');
  expect(within(medsSection).getByText('早上 2 粒')).toBeVisible();
  expect(within(medsSection).getByText('晚上 1 粒')).toBeVisible();
});

test('deleting a medication already used in diary entries shows a warning recommending Adjust dose or Stop', async () => {
  const med = await addMedication({
    name: 'Keppra',
    unit: 'mg',
    scheduleType: 'scheduled',
    frequency: 'QD',
    slots: [{ slot: 'morning', dose: '500', time: '08:00' }],
    startDate: '2026-06-01',
  });
  await addEntry({
    type: 'medication',
    time: '2026-06-15T08:00',
    data: {
      mode: 'scheduled',
      date: '2026-06-15',
      slot: 'morning',
      status: 'taken',
      items: [{ medicationId: med.id, name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
      notes: '',
    },
  });

  const { container } = renderApp('en');
  const medsSection = open(container, 'meds');
  await waitFor(() => {
    expect(within(medsSection).getByText('Keppra')).toBeVisible();
  });

  fireEvent.click(within(medsSection).getByRole('button', { name: 'Delete' }));
  const confirmDialog = await screen.findByRole('dialog');
  expect(within(confirmDialog).getByText(/missed-dose/i)).toBeVisible();
  expect(within(confirmDialog).getByText(/Adjust dose/i)).toBeVisible();
  expect(within(confirmDialog).getByText(/Stop/i)).toBeVisible();
});

test('opening /diary/profile with openSection & highlightSection state auto-expands meds and fades highlight', () => {
  activateLocale('en');
  vi.useFakeTimers();
  try {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success', metrics: {} }) })));
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <MemoryRouter initialEntries={[{ pathname: '/diary/profile', state: { openSection: 'meds', highlightSection: 'meds' } }]}>
          <Location />
          <AppRoutes />
        </MemoryRouter>
      </I18nProvider>,
    );
    const medsSection = container.querySelector('[data-testid="accordion-meds"]');
    expect(medsSection).toHaveClass('active');
    expect(medsSection).toHaveClass('is-highlighted');
    act(() => vi.advanceTimersByTime(2000));
    expect(medsSection).not.toHaveClass('is-highlighted');
  } finally {
    vi.useRealTimers();
  }
});

test('unsaved edits on ProfilePage block both Back and BottomNav navigation with ConfirmDialog until saved', () => {
  const { container } = renderApp('en');
  const basics = open(container, 'basics');
  fireEvent.change(within(basics).getByLabelText('Doctor name'), { target: { value: 'Dr Lee' } });

  // Clicking Back opens ConfirmDialog; Stay keeps user on /diary/profile
  fireEvent.click(screen.getByRole('button', { name: '← Back' }));
  const backDialog = screen.getByRole('dialog');
  expect(within(backDialog).getByText('Unsaved changes')).toBeVisible();
  fireEvent.click(within(backDialog).getByRole('button', { name: 'Stay' }));
  expect(screen.getByTestId('location')).toHaveTextContent('/diary/profile');

  // Clicking a BottomNav tab also opens ConfirmDialog; Leave navigates to /
  fireEvent.click(screen.getByRole('link', { name: 'First Aid' }));
  const navDialog = screen.getByRole('dialog');
  expect(within(navDialog).getByText('Unsaved changes')).toBeVisible();
  fireEvent.click(within(navDialog).getByRole('button', { name: 'Leave' }));
  expect(screen.getByTestId('location')).toHaveTextContent('/');
});

test('saving ProfilePage clears the unsaved-changes guard so Back navigates immediately', () => {
  const { container } = renderApp('en');
  const basics = open(container, 'basics');
  fireEvent.change(within(basics).getByLabelText('Doctor name'), { target: { value: 'Dr Lee' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: '← Back' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('location')).toHaveTextContent('/diary');
});
