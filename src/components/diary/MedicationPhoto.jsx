import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { getMedicationPhoto } from '../../services/medicationPhotos';
import { DEFAULT_MEDICATION_ICON, DEFAULT_MEDICATION_ICON_COLOR } from '../../utils/medicationDisplay';
import MedicationIcon from './MedicationIcon';
import './MedicationPhoto.css';

// Displays a medication's optional visual ID thumbnail (loaded from
// IndexedDB medicationPhotos) with tap-to-zoom lightbox, or falls back to
// the selected colored SVG icon when no photo is attached.
export default function MedicationPhoto({
  photoId,
  icon = DEFAULT_MEDICATION_ICON,
  iconColor = DEFAULT_MEDICATION_ICON_COLOR,
  alt = '',
  size = 'md',
}) {
  const [loaded, setLoaded] = useState({ id: null, url: null });
  const [zoomOpen, setZoomOpen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!photoId) return undefined;
    let cancelled = false;
    let objectUrl = null;
    getMedicationPhoto(photoId)
      .then((record) => {
        if (cancelled || !record?.blob) return;
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          objectUrl = URL.createObjectURL(record.blob);
          setLoaded({ id: photoId, url: objectUrl });
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded({ id: photoId, url: null });
      });
    return () => {
      cancelled = true;
      if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [photoId]);

  const url = photoId && loaded.id === photoId ? loaded.url : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (zoomOpen && !dialog.open) dialog.showModal();
    if (!zoomOpen && dialog.open) dialog.close();
  }, [zoomOpen]);

  if (!url) {
    const iconSize = size === 'sm' ? 24 : 28;
    return (
      <span className={`med-photo-fallback med-photo-${size}`} aria-hidden="true">
        <MedicationIcon icon={icon} color={iconColor} size={iconSize} />
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        className={`med-photo-thumb med-photo-${size}`}
        aria-label={t({ id: 'medication.photo.zoom', message: `View photo of ${alt}` })}
        onClick={(e) => {
          e.stopPropagation();
          setZoomOpen(true);
        }}
      >
        <img src={url} alt={alt} />
        <span className="med-photo-zoom-badge" aria-hidden="true">🔍</span>
      </button>
      {zoomOpen && (
        <dialog
          ref={dialogRef}
          className="med-photo-lightbox"
          aria-label={alt || t({ id: 'medication.photo.preview', message: 'Medication photo' })}
          onClose={() => setZoomOpen(false)}
          onClick={(e) => {
            if (e.target === dialogRef.current) setZoomOpen(false);
          }}
        >
          <div className="med-photo-lightbox-card">
            <img src={url} alt={alt} className="med-photo-lightbox-img" />
            <div className="med-photo-lightbox-footer">
              <strong className="med-photo-lightbox-caption">{alt}</strong>
              <button type="button" className="med-photo-close-btn" onClick={() => setZoomOpen(false)}>
                {t({ id: 'medication.photo.close', message: 'Close' })}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
