import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { ENTRIES_STORE, MEDICATION_PHOTOS_STORE, MEDICATIONS_STORE } from '../../services/diaryDb';
import { entryTypeTitle } from '../../utils/entryPresentation';
import './SyncConflictDialog.css';

const SCROLL_LOCK_CLASS = 'dialog-open';

function formatShortTimestamp(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function summarizeRecord(store, record, deletedAt) {
  if (!record) {
    const deletedTime = formatShortTimestamp(deletedAt);
    return deletedTime
      ? t({ id: 'diary.sync.conflict.deletedAt', message: `Deleted (${deletedTime})` })
      : t({ id: 'diary.sync.conflict.deleted', message: 'Deleted' });
  }
  if (store === ENTRIES_STORE) {
    const parts = [];
    if (record.time) parts.push(record.time.replace('T', ' '));
    if (record.data?.severity) parts.push(String(record.data.severity));
    if (record.data?.status) parts.push(String(record.data.status));
    if (record.data?.notes) parts.push(String(record.data.notes));
    return parts.join(' · ') || entryTypeTitle(record.type);
  }
  if (store === MEDICATIONS_STORE) {
    const parts = [record.name];
    if (record.defaultDose) parts.push(`${record.defaultDose} ${record.unit || ''}`.trim());
    if (record.status) parts.push(record.status);
    return parts.filter(Boolean).join(' · ');
  }
  if (store === MEDICATION_PHOTOS_STORE) {
    return t({ id: 'diary.sync.conflict.photoSummary', message: `Medication photo (${record.mimeType || 'image'})` });
  }
  return record.id;
}

function conflictHeading(conflict) {
  const sample = conflict.localRecord || conflict.remoteRecord;
  if (conflict.store === ENTRIES_STORE && sample) {
    return `${entryTypeTitle(sample.type)}${sample.time ? ` · ${sample.time.replace('T', ' ')}` : ''}`;
  }
  if (conflict.store === MEDICATIONS_STORE && sample) {
    return t({ id: 'diary.sync.conflict.medHeading', message: `Medication · ${sample.name || conflict.id}` });
  }
  return t({ id: 'diary.sync.conflict.photoHeading', message: 'Medication photo' });
}

export default function SyncConflictDialog({
  id = 'syncConflictModal',
  conflicts = [],
  busy = false,
  onCancel,
  onResolve,
}) {
  const dialogRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const resolvedRef = useRef(false);
  const busyRef = useRef(busy);
  const [choices, setChoices] = useState({});

  useEffect(() => {
    onCancelRef.current = onCancel;
    busyRef.current = busy;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    document.body.classList.add(SCROLL_LOCK_CLASS);
    dialog.showModal();

    const onClose = () => {
      if (!resolvedRef.current) onCancelRef.current();
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (!busyRef.current) dialog.close();
    };
    const onPointerDown = (event) => {
      if (busyRef.current) return;
      if (event.target === dialog || !dialog.contains(event.target)) {
        dialog.close();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    dialog.addEventListener('close', onClose);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      dialog.removeEventListener('close', onClose);
      document.body.classList.remove(SCROLL_LOCK_CLASS);
    };
  }, []);

  const allChosen = conflicts.length > 0 && conflicts.every((c) => Boolean(choices[c.key]));

  function chooseAll(choice) {
    const next = {};
    for (const c of conflicts) {
      next[c.key] = choice;
    }
    setChoices(next);
  }

  function handleCancelClick() {
    if (busy) return;
    resolvedRef.current = true;
    dialogRef.current?.close();
    onCancelRef.current();
  }

  function handleApply() {
    if (!allChosen || busy) return;
    resolvedRef.current = true;
    dialogRef.current?.close();
    onResolve(choices);
  }

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className="sync-conflict-dialog"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="sync-conflict-title">
        {t({ id: 'diary.sync.conflict.title', message: 'Resolve sync conflicts' })}
      </h2>
      <p className="sync-conflict-intro">
        {t({
          id: 'diary.sync.conflict.intro',
          message: 'These records were changed on both this device and Google Drive. Choose which version to keep for each item.',
        })}
      </p>

      {conflicts.length > 1 && (
        <div className="sync-conflict-bulk">
          <button type="button" disabled={busy} onClick={() => chooseAll('keep-local')}>
            {t({ id: 'diary.sync.conflict.keepAllLocal', message: 'Keep all from this device' })}
          </button>
          <button type="button" disabled={busy} onClick={() => chooseAll('keep-remote')}>
            {t({ id: 'diary.sync.conflict.keepAllRemote', message: 'Keep all from Google Drive' })}
          </button>
        </div>
      )}

      <div className="sync-conflict-list">
        {conflicts.map((conflict) => {
          const selected = choices[conflict.key] || '';
          const canKeepBoth = conflict.store === ENTRIES_STORE && conflict.kind === 'edit-edit';
          return (
            <div key={conflict.key} className="sync-conflict-item">
              <div className="sync-conflict-item-header">{conflictHeading(conflict)}</div>

              <div className="sync-conflict-sides">
                <div className="sync-conflict-side">
                  <strong>{t({ id: 'diary.sync.conflict.thisDevice', message: 'This device' })}</strong>
                  <p>{summarizeRecord(conflict.store, conflict.localRecord, conflict.localDeletedAt)}</p>
                  {conflict.localRecord?.updatedAt && (
                    <span className="sync-conflict-time">{formatShortTimestamp(conflict.localRecord.updatedAt)}</span>
                  )}
                </div>
                <div className="sync-conflict-side">
                  <strong>{t({ id: 'diary.sync.conflict.googleDrive', message: 'Google Drive' })}</strong>
                  <p>{summarizeRecord(conflict.store, conflict.remoteRecord, conflict.remoteDeletedAt)}</p>
                  {conflict.remoteRecord?.updatedAt && (
                    <span className="sync-conflict-time">{formatShortTimestamp(conflict.remoteRecord.updatedAt)}</span>
                  )}
                </div>
              </div>

              <div className="sync-conflict-choices" role="radiogroup" aria-label={conflictHeading(conflict)}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected === 'keep-local'}
                  className={selected === 'keep-local' ? 'is-selected' : ''}
                  disabled={busy}
                  onClick={() => setChoices((prev) => ({ ...prev, [conflict.key]: 'keep-local' }))}
                >
                  {t({ id: 'diary.sync.conflict.keepLocal', message: 'Keep this device' })}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected === 'keep-remote'}
                  className={selected === 'keep-remote' ? 'is-selected' : ''}
                  disabled={busy}
                  onClick={() => setChoices((prev) => ({ ...prev, [conflict.key]: 'keep-remote' }))}
                >
                  {t({ id: 'diary.sync.conflict.keepRemote', message: 'Keep Google Drive' })}
                </button>
                {canKeepBoth && (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected === 'keep-both'}
                    className={selected === 'keep-both' ? 'is-selected' : ''}
                    disabled={busy}
                    onClick={() => setChoices((prev) => ({ ...prev, [conflict.key]: 'keep-both' }))}
                  >
                    {t({ id: 'diary.sync.conflict.keepBoth', message: 'Keep both' })}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="sync-conflict-actions">
        <button type="button" className="confirm-cancel-btn" disabled={busy} onClick={handleCancelClick}>
          {t({ id: 'diary.dataRecords.cancel', message: 'Cancel' })}
        </button>
        <button type="button" className="confirm-primary-btn" disabled={!allChosen || busy} onClick={handleApply}>
          {busy
            ? t({ id: 'diary.passphrase.working', message: 'Processing…' })
            : t({ id: 'diary.sync.conflict.applyAction', message: 'Apply & sync' })}
        </button>
      </div>
    </dialog>
  );
}
