import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { I18nProvider } from '@lingui/react';
import { activateLocale, i18n } from '../i18n/setup';
import EmergencyPage from './EmergencyPage';

function renderEmergency(locale = 'zh-HK') {
  activateLocale(locale);
  return render(
    <I18nProvider i18n={i18n}>
      <EmergencyPage language={locale} />
    </I18nProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

test('renders all three emergency zones with 1x4 tiles, timer, record button, and tel:999 CTA', () => {
  renderEmergency('zh-HK');

  expect(document.body).toHaveClass('page-emergency');
  expect(screen.getByText('守望相助 循環語音指示')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /守 守候計時/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /望 望清環境/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /相 相助側臥/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /助 適時求助/ })).toBeInTheDocument();
  expect(screen.getByText('00:00')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /開始發作計時/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /錄影發作過程/ })).toBeInTheDocument();

  const callLink = screen.getByRole('link', { name: /立即致電 999/ });
  expect(callLink).toHaveAttribute('href', 'tel:999');
});

test('starting the timer auto-starts the recorded voice loop, pausing stops both, and reset clears state', () => {
  renderEmergency('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: /開始發作計時/ }));
  expect(screen.getByRole('button', { name: /暫停計時/ })).toBeInTheDocument();
  expect(screen.getByText('循環播報中')).toBeInTheDocument();
  expect(window.MockAudioInstances).toHaveLength(1);
  expect(window.MockAudioInstances[0].src).toContain('resources/track1-zh-HK.mp3');

  act(() => { vi.advanceTimersByTime(65000); });
  expect(screen.getByText('01:05')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /暫停計時/ }));
  expect(screen.getByRole('button', { name: /繼續計時/ })).toBeInTheDocument();
  expect(screen.getByText('啟動循環播報')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '重設' }));
  expect(screen.getByText('00:00')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /開始發作計時/ })).toBeInTheDocument();
});

test('tapping a tile highlights it, updates the live prompt, and plays the corresponding track', () => {
  renderEmergency('en');

  const areaTile = screen.getByRole('button', { name: /A Area/ });
  fireEvent.click(areaTile);

  expect(areaTile).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Step 2: A — Area Clear')).toBeInTheDocument();
  expect(window.MockAudioInstances[0].src).toContain('resources/track2-en.mp3');
});

test('triggers 5-minute alert styling, warning banner, and Track 4 loop at 05:00', () => {
  renderEmergency('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: /開始發作計時/ }));
  const audio = window.MockAudioInstances[0];

  vi.setSystemTime(new Date('2026-12-02T10:05:02Z'));
  act(() => { vi.advanceTimersByTime(500); });

  expect(document.body).toHaveClass('is-alert-5min');
  expect(screen.getByText('05:02')).toBeInTheDocument();
  expect(screen.getByText('🚨 超過 5 分鐘緊急警告')).toBeInTheDocument();

  act(() => { audio.emit('ended'); });
  act(() => { vi.advanceTimersByTime(4000); });
  expect(audio.src).toContain('resources/track4-zh-HK.mp3');
});

test('video recording starts timer silently if idle, opens preview modal on capture, and revokes URL on cleanup', () => {
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:captured-seizure');
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

  const { container, unmount } = renderEmergency('zh-HK');

  fireEvent.click(screen.getByRole('button', { name: /錄影發作過程/ }));
  // Timer started silently
  expect(screen.getByRole('button', { name: /暫停計時/ })).toBeInTheDocument();

  const fileInput = container.querySelector('input[type="file"]');
  const mockFile = new File(['abc'], 'seizure.mp4', { type: 'video/mp4' });
  fireEvent.change(fileInput, { target: { files: [mockFile] } });

  expect(createObjectURL).toHaveBeenCalledWith(mockFile);
  expect(screen.getByRole('dialog', { name: '📹 已錄製發作影片' })).toHaveAttribute('open');

  fireEvent.click(screen.getByRole('button', { name: '返回急救' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:captured-seizure');
});
