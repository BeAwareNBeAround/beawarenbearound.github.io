import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { afterEach, expect, test, vi } from 'vitest';
import AppVersionDialog from './AppVersionDialog';
import { activateLocale, i18n } from '../i18n/setup';

function renderDialog(props = {}, locale = 'en') {
  activateLocale(locale);
  const onClose = props.onClose ?? vi.fn();
  const result = render(
    <I18nProvider i18n={i18n}>
      <AppVersionDialog
        version="v0.8.1-2-g79498cb-dirty"
        buildTimestamp="2026-12-03T09:15:30.000Z"
        onClose={onClose}
        {...props}
      />
    </I18nProvider>,
  );
  return { ...result, onClose };
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('renders version string and build timestamp inside a native modal dialog', () => {
  renderDialog();
  const dialog = document.getElementById('app-version-dialog');
  expect(dialog).toBeTruthy();
  expect(dialog.open).toBe(true);
  expect(screen.getByRole('heading', { name: /Version/i })).toBeVisible();
  expect(screen.getByText('v0.8.1-2-g79498cb-dirty')).toBeVisible();
  expect(screen.getByText('2026-12-03 09:15:30 UTC')).toBeVisible();
});

test('copies version and build timestamp via Clipboard API and displays confirmation status', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });

  renderDialog();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(
      'EFHK Epilepsy Toolkit\nVersion: v0.8.1-2-g79498cb-dirty\nBuilt: 2026-12-03T09:15:30.000Z',
    );
  });
  expect(screen.getByRole('status')).toHaveTextContent(/Copied/i);
});

test('falls back to document.execCommand copy when Clipboard API is unavailable', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  const execCommand = vi.fn(() => true);
  document.execCommand = execCommand;

  renderDialog();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

  await waitFor(() => {
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
  expect(screen.getByRole('status')).toHaveTextContent(/Copied/i);
});

test('closes on Close button, Escape key, and backdrop click', () => {
  const { onClose, unmount } = renderDialog();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  unmount();

  const onCloseEsc = vi.fn();
  const second = renderDialog({ onClose: onCloseEsc });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onCloseEsc).toHaveBeenCalledTimes(1);
  second.unmount();

  const onCloseScrim = vi.fn();
  renderDialog({ onClose: onCloseScrim });
  const dialog = document.getElementById('app-version-dialog');
  fireEvent.pointerDown(dialog);
  expect(onCloseScrim).toHaveBeenCalledTimes(1);
});
