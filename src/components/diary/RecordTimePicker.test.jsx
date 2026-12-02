import { fireEvent, render, screen, within } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { afterEach, expect, test, vi } from 'vitest';
import { activateLocale, i18n } from '../../i18n/setup';
import RecordTimePicker from './RecordTimePicker';

afterEach(() => {
  vi.useRealTimers();
});

function renderPicker(props = {}, locale = 'en') {
  activateLocale(locale);
  return render(
    <I18nProvider i18n={i18n}>
      <label htmlFor="event-time">Record time</label>
      <RecordTimePicker
        id="event-time"
        value="2026-09-17T17:30"
        onChange={vi.fn()}
        {...props}
      />
    </I18nProvider>,
  );
}

test('displays formatted date and time and supports one-tap Now button', () => {
  vi.useFakeTimers({ now: new Date(2026, 8, 17, 18, 45) });
  const onChange = vi.fn();
  renderPicker({ onChange });

  const trigger = screen.getByLabelText('Record time');
  expect(trigger).toHaveAttribute('data-value', '2026-09-17T17:30');
  expect(trigger).toHaveTextContent('2026-09-17');
  expect(trigger).toHaveTextContent('17:30');

  fireEvent.click(screen.getByRole('button', { name: 'Now' }));
  expect(onChange).toHaveBeenCalledWith('2026-09-17T18:45');
});

test('opens modal to pick calendar date, switch year/month via dial, pick time on dial, and confirm', () => {
  vi.useFakeTimers({ now: new Date(2026, 8, 17, 18, 45) });
  const onChange = vi.fn();
  renderPicker({ onChange });

  fireEvent.click(screen.getByLabelText('Record time'));
  const dialog = screen.getByRole('dialog');

  // Future day (Sep 18) is disabled; past day (Sep 10) is selectable.
  expect(dialog.querySelector('[data-date="2026-09-18"]')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(dialog.querySelector('[data-date="2026-09-10"]'));

  // Switch to Time tab and select 09:15 on the Hour & Minute dials.
  fireEvent.click(within(dialog).getByRole('tab', { name: /17:30/ }));
  const hourWheel = within(dialog).getByRole('group', { name: 'Select hour' });
  const minuteWheel = within(dialog).getByRole('group', { name: 'Select minute' });
  fireEvent.click(within(hourWheel).getByRole('button', { name: '09' }));
  fireEvent.click(within(minuteWheel).getByRole('button', { name: '15' }));

  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
  expect(onChange).toHaveBeenCalledWith('2026-09-10T09:15');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('quick presets (15m ago, 30m ago, 1h ago) update draft time and Cancel discards changes', () => {
  vi.useFakeTimers({ now: new Date(2026, 8, 17, 10, 10) });
  const onChange = vi.fn();
  renderPicker({ onChange });

  fireEvent.click(screen.getByLabelText('Record time'));
  const dialog = screen.getByRole('dialog');

  fireEvent.click(within(dialog).getByRole('button', { name: '30m ago' }));
  expect(within(dialog).getByRole('tab', { name: /09:40/ })).toBeInTheDocument();

  // Cancel discards
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  // Reopen, pick 1h ago and Confirm
  fireEvent.click(screen.getByLabelText('Record time'));
  const dialog2 = screen.getByRole('dialog');
  fireEvent.click(within(dialog2).getByRole('button', { name: '1h ago' }));
  fireEvent.click(within(dialog2).getByRole('button', { name: 'Confirm' }));
  expect(onChange).toHaveBeenCalledWith('2026-09-17T09:10');
});

test('clicking month title inside picker opens YearMonthDial to jump to a past year/month', () => {
  vi.useFakeTimers({ now: new Date(2026, 8, 17, 18, 45) });
  const onChange = vi.fn();
  renderPicker({ onChange }, 'zh-HK');

  fireEvent.click(screen.getByLabelText('Record time'));
  const dialog = screen.getByRole('dialog');

  fireEvent.click(within(dialog).getByRole('button', { name: '2026年 9月' }));
  const dial = within(dialog).getByTestId('year-month-dial');
  fireEvent.click(within(dial).getByRole('button', { name: '2024年' }));
  fireEvent.click(within(dial).getByRole('button', { name: '5月' }));
  fireEvent.click(within(dial).getByRole('button', { name: '確定' }));

  fireEvent.click(dialog.querySelector('[data-date="2024-05-03"]'));
  fireEvent.click(within(dialog).getByRole('button', { name: '確定' }));
  expect(onChange).toHaveBeenCalledWith('2024-05-03T17:30');
});
