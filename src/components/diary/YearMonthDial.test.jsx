import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { expect, test, vi } from 'vitest';
import { activateLocale, i18n } from '../../i18n/setup';
import YearMonthDial from './YearMonthDial';

function renderDial(props = {}, locale = 'zh-HK') {
  activateLocale(locale);
  return render(
    <I18nProvider i18n={i18n}>
      <YearMonthDial
        year={2026}
        month={8}
        maxYear={2026}
        maxMonth={8}
        minYear={1976}
        locale={locale}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        {...props}
      />
    </I18nProvider>,
  );
}

test('renders past 50 years up to maxYear and disables future months in current year', () => {
  renderDial();

  // 1976..2026 inclusive = 51 years
  expect(screen.getByRole('button', { name: '1976年' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2026年' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: '1975年' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '2027年' })).not.toBeInTheDocument();

  // Month 9 (index 8) is enabled & selected; months 10..12 are disabled in 2026
  expect(screen.getByRole('button', { name: '9月' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '9月' })).not.toBeDisabled();
  expect(screen.getByRole('button', { name: '10月' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '12月' })).toBeDisabled();
});

test('selecting a past year enables all 12 months, and switching back to current year clamps future month', () => {
  const onConfirm = vi.fn();
  renderDial({ onConfirm });

  fireEvent.click(screen.getByRole('button', { name: '2024年' }));
  expect(screen.getByRole('button', { name: '12月' })).not.toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: '12月' }));
  expect(screen.getByRole('button', { name: '12月' })).toHaveAttribute('aria-pressed', 'true');

  // Switch back to current year (2026, maxMonth=8 -> September): draft month must clamp to 9月.
  fireEvent.click(screen.getByRole('button', { name: '2026年' }));
  expect(screen.getByRole('button', { name: '9月' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '12月' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: '確定' }));
  expect(onConfirm).toHaveBeenCalledWith({ year: 2026, month: 8 });
});

test('confirming a past year and month passes the selected pair; cancel invokes onCancel without confirming', () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  renderDial({ onConfirm, onCancel }, 'en');

  fireEvent.click(screen.getByRole('button', { name: '2020' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(onConfirm).toHaveBeenCalledWith({ year: 2020, month: 2 });

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});
