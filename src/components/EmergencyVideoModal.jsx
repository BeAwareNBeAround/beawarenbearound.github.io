import { useEffect, useMemo, useRef } from 'react';
import { t } from '@lingui/core/macro';
import { buildVideoFilename } from '../utils/videoFilename';

const SCROLL_LOCK_CLASS = 'dialog-open';

export default function EmergencyVideoModal({ file, videoUrl, onClose }) {
  const dialogRef = useRef(null);
  const videoRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const closedByButtonRef = useRef(false);

  const downloadName = useMemo(() => buildVideoFilename(file), [file]);
  const canShare = Boolean(
    file
    && typeof navigator !== 'undefined'
    && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [file] }),
  );

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    document.body.classList.add(SCROLL_LOCK_CLASS);
    dialog.showModal();

    const handleClose = () => {
      videoRef.current?.pause?.();
      if (!closedByButtonRef.current) onCloseRef.current();
    };
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      dialog.close();
    };
    const handlePointerDown = (event) => {
      if (event.target === dialog || !dialog.contains(event.target)) dialog.close();
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown, true);
    dialog.addEventListener('close', handleClose);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      dialog.removeEventListener('close', handleClose);
      document.body.classList.remove(SCROLL_LOCK_CLASS);
    };
  }, []);

  function handleCloseClick() {
    closedByButtonRef.current = true;
    videoRef.current?.pause?.();
    dialogRef.current?.close();
    onCloseRef.current();
  }

  async function handleShare() {
    if (!file || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        files: [file],
        title: t({ id: 'emergency.videoShareTitle', message: 'EFHK Seizure Video Record' }),
      });
    } catch {
      // Ignore user-cancelled share sheets.
    }
  }

  return (
    <dialog
      ref={dialogRef}
      id="emergency-video-dialog"
      className="emergency-video-dialog"
      aria-labelledby="emergency-video-dialog-title"
    >
      <div className="emergency-modal-header">
        <span id="emergency-video-dialog-title">
          {t({ id: 'emergency.videoModalTitle', message: '📹 Seizure Video Recorded' })}
        </span>
        <button
          type="button"
          className="emergency-modal-close-btn"
          onClick={handleCloseClick}
        >
          {t({ id: 'emergency.videoModalClose', message: 'Back' })}
        </button>
      </div>
      <div className="emergency-modal-body">
        <video
          ref={videoRef}
          src={videoUrl}
          className="emergency-modal-video"
          controls
          playsInline
        />
        <p className="emergency-modal-note">
          {t({
            id: 'emergency.videoPrivacyNote',
            message: 'Saved privately on your phone only—never uploaded. Save or share this clip to Photos so the doctor can review the seizure.',
          })}
        </p>
        <div className={`emergency-modal-actions${canShare ? '' : ' is-single'}`}>
          <a
            href={videoUrl}
            download={downloadName}
            className="emergency-modal-btn emergency-modal-btn--download"
          >
            {t({ id: 'emergency.videoDownload', message: 'Save Video' })}
          </a>
          {canShare && (
            <button
              type="button"
              className="emergency-modal-btn emergency-modal-btn--share"
              onClick={handleShare}
            >
              {t({ id: 'emergency.videoShare', message: 'Share / Save to Photos' })}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
