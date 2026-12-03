import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import './PassphraseDialog.css';

const SCROLL_LOCK_CLASS = 'dialog-open';

/**
 * Reusable modal <dialog> for backup passphrase encryption and decryption (PLAN25 M32-003).
 *
 * Modes:
 * - 'export': Export local backup — optional toggle to encrypt with a passphrase,
 *   showing clear Why / When needed / Zero-recovery guidance when enabled.
 * - 'setup': Configure or change a cloud sync passphrase (always requires passphrase +
 *   confirmation + zero-recovery acknowledgment).
 * - 'unlock': Enter passphrase to decrypt an encrypted local import or cloud snapshot.
 */
export default function PassphraseDialog({
  id,
  mode = 'unlock',
  title,
  description,
  busy = false,
  errorMessage = '',
  canRemove = false,
  onRemove,
  onCancel,
  onSubmit,
}) {
  const dialogRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const resolvedRef = useRef(false);
  const busyRef = useRef(busy);

  const [encryptEnabled, setEncryptEnabled] = useState(mode === 'setup');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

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

  const isSetupFlow = mode === 'setup' || (mode === 'export' && encryptEnabled);
  const isUnlockFlow = mode === 'unlock';
  const hasMismatch = isSetupFlow && confirmPassphrase.length > 0 && passphrase !== confirmPassphrase;

  let canSubmit = !busy;
  if (isSetupFlow) {
    canSubmit = !busy && passphrase.length > 0 && passphrase === confirmPassphrase && acknowledged;
  } else if (isUnlockFlow) {
    canSubmit = !busy && passphrase.length > 0;
  }

  function handleCancelClick() {
    if (busy) return;
    const dialog = dialogRef.current;
    resolvedRef.current = true;
    dialog?.close();
    onCancelRef.current();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    if (mode === 'export') {
      resolvedRef.current = true;
      dialogRef.current?.close();
      onSubmit({ encrypt: encryptEnabled, passphrase: encryptEnabled ? passphrase : '' });
      return;
    }
    if (mode === 'setup') {
      onSubmit({ passphrase });
      return;
    }
    // In unlock mode, keep the dialog open so wrong passphrase errors stay inline.
    onSubmit({ passphrase });
  }

  const resolvedTitle = title || (
    mode === 'export'
      ? t({ id: 'diary.passphrase.exportTitle', message: 'Export diary backup' })
      : mode === 'setup'
        ? t({ id: 'diary.passphrase.setupTitle', message: 'Set backup passphrase' })
        : t({ id: 'diary.passphrase.unlockTitle', message: 'Enter backup passphrase' })
  );

  const submitLabel = mode === 'export'
    ? (encryptEnabled
      ? t({ id: 'diary.passphrase.encryptAndExport', message: 'Encrypt & export (.enc)' })
      : t({ id: 'diary.passphrase.exportStandard', message: 'Export (.zip)' }))
    : mode === 'setup'
      ? t({ id: 'diary.passphrase.saveAction', message: 'Save passphrase' })
      : t({ id: 'diary.passphrase.unlockAction', message: 'Unlock & continue' });

  const inputType = showPassphrase ? 'text' : 'password';

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className="passphrase-dialog"
      aria-labelledby={`${id}-title`}
    >
      <form onSubmit={handleSubmit} className="passphrase-form">
        <h2 id={`${id}-title`} className="passphrase-dialog-title">{resolvedTitle}</h2>

        {description && <p className="passphrase-dialog-desc">{description}</p>}

        {mode === 'export' && (
          <label className="passphrase-toggle-row">
            <input
              type="checkbox"
              checked={encryptEnabled}
              disabled={busy}
              onChange={(e) => {
                setEncryptEnabled(e.target.checked);
                if (!e.target.checked) {
                  setPassphrase('');
                  setConfirmPassphrase('');
                  setAcknowledged(false);
                }
              }}
            />
            <span>{t({ id: 'diary.passphrase.encryptToggle', message: 'Encrypt backup with a passphrase (optional)' })}</span>
          </label>
        )}

        {mode === 'export' && !encryptEnabled && (
          <p className="passphrase-dialog-hint">
            {t({
              id: 'diary.passphrase.standardExportHint',
              message: 'Exports a standard .zip file that can be imported directly without a passphrase.',
            })}
          </p>
        )}

        {isSetupFlow && (
          <div className="passphrase-guide-box">
            <p className="passphrase-guide-item">
              <strong>{t({ id: 'diary.passphrase.whyTitle', message: 'Why set a passphrase:' })}</strong>{' '}
              {t({
                id: 'diary.passphrase.whyBody',
                message: 'Your medical diary is encrypted on this device before saving or uploading, so no one else — not even your cloud provider — can read it without the passphrase.',
              })}
            </p>
            <p className="passphrase-guide-item">
              <strong>{t({ id: 'diary.passphrase.whenTitle', message: 'When you will need it:' })}</strong>{' '}
              {t({
                id: 'diary.passphrase.whenBody',
                message: 'You will need this exact passphrase whenever you import or restore this backup on another device or browser, or after clearing browser data.',
              })}
            </p>
            <p className="passphrase-guide-item is-warning">
              <strong>{t({ id: 'diary.passphrase.noRecoveryTitle', message: 'Important:' })}</strong>{' '}
              {t({
                id: 'diary.passphrase.noRecoveryBody',
                message: 'Neither the Foundation nor Google stores your passphrase. If you forget it, encrypted backups cannot be recovered.',
              })}
            </p>
          </div>
        )}

        {(isSetupFlow || isUnlockFlow) && (
          <div className="passphrase-fields">
            <div className="passphrase-field">
              <label htmlFor={`${id}-passphrase`} className="passphrase-label">
                {t({ id: 'diary.passphrase.fieldLabel', message: 'Passphrase' })}
              </label>
              <div className="passphrase-input-row">
                <input
                  id={`${id}-passphrase`}
                  type={inputType}
                  value={passphrase}
                  disabled={busy}
                  autoComplete={isUnlockFlow ? 'current-password' : 'new-password'}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
                <button
                  type="button"
                  className="passphrase-visibility-btn"
                  disabled={busy}
                  onClick={() => setShowPassphrase((v) => !v)}
                >
                  {showPassphrase
                    ? t({ id: 'diary.passphrase.hide', message: 'Hide' })
                    : t({ id: 'diary.passphrase.show', message: 'Show' })}
                </button>
              </div>
            </div>

            {isSetupFlow && (
              <div className="passphrase-field">
                <label htmlFor={`${id}-confirm`} className="passphrase-label">
                  {t({ id: 'diary.passphrase.confirmLabel', message: 'Confirm passphrase' })}
                </label>
                <input
                  id={`${id}-confirm`}
                  type={inputType}
                  value={confirmPassphrase}
                  disabled={busy}
                  autoComplete="new-password"
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                />
                {hasMismatch && (
                  <p role="alert" className="passphrase-inline-error">
                    {t({ id: 'diary.passphrase.mismatch', message: 'Passphrases do not match.' })}
                  </p>
                )}
              </div>
            )}

            {isSetupFlow && (
              <label className="passphrase-ack-row">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={busy}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                />
                <span>
                  {t({
                    id: 'diary.passphrase.ackNoRecovery',
                    message: 'I understand forgotten passphrases cannot be recovered.',
                  })}
                </span>
              </label>
            )}
          </div>
        )}

        {errorMessage && (
          <p role="alert" className="passphrase-inline-error">
            {errorMessage}
          </p>
        )}

        <div className="passphrase-dialog-actions">
          {mode === 'setup' && canRemove && onRemove && (
            <button
              type="button"
              className="confirm-destructive-btn"
              style={{ marginRight: 'auto' }}
              disabled={busy}
              onClick={() => {
                resolvedRef.current = true;
                dialogRef.current?.close();
                onRemove();
              }}
            >
              {t({ id: 'diary.passphrase.removeAction', message: 'Disable encryption' })}
            </button>
          )}
          <button
            type="button"
            className="confirm-cancel-btn"
            disabled={busy}
            onClick={handleCancelClick}
          >
            {t({ id: 'diary.dataRecords.cancel', message: 'Cancel' })}
          </button>
          <button
            type="submit"
            className="confirm-primary-btn"
            disabled={!canSubmit}
          >
            {busy
              ? t({ id: 'diary.passphrase.working', message: 'Processing…' })
              : submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
