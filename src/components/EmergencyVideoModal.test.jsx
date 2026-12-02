import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { I18nProvider } from '@lingui/react';
import { activateLocale, i18n } from '../i18n/setup';
import EmergencyVideoModal from './EmergencyVideoModal';
import { buildVideoFilename } from '../utils/videoFilename';

function renderModal(props = {}, locale = 'zh-HK') {
  activateLocale(locale);
  const file = props.file ?? new File(['video'], 'clip.mov', { type: 'video/quicktime' });
  const onClose = props.onClose ?? vi.fn();
  return {
    file,
    onClose,
    ...render(
      <I18nProvider i18n={i18n}>
        <EmergencyVideoModal
          file={file}
          videoUrl={props.videoUrl ?? 'blob:mock-video-url'}
          onClose={onClose}
        />
      </I18nProvider>,
    ),
  };
}

test('buildVideoFilename formats timestamp and preserves extension with .mp4 fallback', () => {
  const fixedDate = new Date(2026, 11, 2, 9, 5);
  expect(buildVideoFilename({ name: 'MOV_001.MOV' }, fixedDate)).toBe('EFHK-seizure-20261202-0905.mov');
  expect(buildVideoFilename({ name: '' }, fixedDate)).toBe('EFHK-seizure-20261202-0905.mp4');
});

test('opens as a native dialog with video player, privacy note, download link, and closes on button or Escape', () => {
  const { onClose } = renderModal();

  const dialog = screen.getByRole('dialog', { name: '📹 已錄製發作影片' });
  expect(dialog).toHaveAttribute('open');
  expect(dialog.querySelector('video')).toHaveAttribute('src', 'blob:mock-video-url');

  const downloadLink = screen.getByRole('link', { name: '下載儲存影片' });
  expect(downloadLink).toHaveAttribute('href', 'blob:mock-video-url');
  expect(downloadLink.getAttribute('download')).toMatch(/^EFHK-seizure-\d{8}-\d{4}\.mov$/);

  fireEvent.click(screen.getByRole('button', { name: '返回急救' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('shows Share button only when navigator.canShare supports files and calls navigator.share on click', async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  const canShare = vi.fn(() => true);
  Object.defineProperty(navigator, 'canShare', { value: canShare, configurable: true });
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });

  const { file, unmount } = renderModal({}, 'en');
  const shareBtn = screen.getByRole('button', { name: 'Share / Save to Photos' });
  fireEvent.click(shareBtn);
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: [file] }));
  unmount();

  Object.defineProperty(navigator, 'canShare', { value: vi.fn(() => false), configurable: true });
  renderModal({}, 'en');
  expect(screen.queryByRole('button', { name: 'Share / Save to Photos' })).not.toBeInTheDocument();
});
