import { useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import {
  formatBuildTimestamp,
  formatVersionClipboardText,
  getAppBuildInfo,
} from '../utils/appVersion';
import './AppVersionDialog.css';

const SCROLL_LOCK_CLASS = 'dialog-open';

async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      const ok = document.execCommand('copy');
      if (!ok) {
        throw new Error('Copy command returned false');
      }
    } finally {
      document.body.removeChild(textarea);
    }
    return;
  }
  throw new Error('Clipboard is unavailable');
}

export default function AppVersionDialog({
  version,
  buildTimestamp,
  onClose,
}) {
  const buildInfo = getAppBuildInfo();
  const resolvedVersion = version ?? buildInfo.version;
  const resolvedTimestamp = buildTimestamp ?? buildInfo.buildTimestamp;
  const formattedTimestamp = formatBuildTimestamp(resolvedTimestamp);

  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const closedByButtonRef = useRef(false);
  const statusTimerRef = useRef(null);
  const [copyState, setCopyState] = useState('idle'); // 'idle' | 'copied' | 'error'

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => () => {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    document.body.classList.add(SCROLL_LOCK_CLASS);
    dialog.showModal();
    closeRef.current?.focus();

    const handleClose = () => {
      if (!closedByButtonRef.current) {
        onCloseRef.current();
      }
    };
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      dialog.close();
    };
    const handlePointerDown = (event) => {
      if (event.target === dialog || !dialog.contains(event.target)) {
        dialog.close();
      }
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
    dialogRef.current?.close();
    onCloseRef.current();
  }

  async function handleCopy() {
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
    }
    const appName = t({ id: 'header.brandTitle', message: 'EFHK Epilepsy Toolkit' });
    const payload = formatVersionClipboardText({
      appName,
      version: resolvedVersion,
      buildTimestamp: resolvedTimestamp,
    });
    try {
      await copyTextToClipboard(payload);
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
    statusTimerRef.current = setTimeout(() => setCopyState('idle'), 2400);
  }

  return (
    <dialog
      ref={dialogRef}
      id="app-version-dialog"
      className="app-version-dialog"
      aria-labelledby="app-version-dialog-title"
    >
      <h2 id="app-version-dialog-title" className="app-version-dialog-title">
        {t({ id: 'resource.versionDialog.title', message: 'Application Version' })}
      </h2>
      <p className="app-version-dialog-app">
        {t({ id: 'header.brandTitle', message: 'EFHK Epilepsy Toolkit' })}
      </p>

      <dl className="app-version-meta">
        <div className="app-version-meta-row">
          <dt>{t({ id: 'resource.versionDialog.versionLabel', message: 'Version' })}</dt>
          <dd className="app-version-code" data-testid="app-version-string">{resolvedVersion}</dd>
        </div>
        <div className="app-version-meta-row">
          <dt>{t({ id: 'resource.versionDialog.builtLabel', message: 'Built' })}</dt>
          <dd className="app-version-code" data-testid="app-build-timestamp">{formattedTimestamp}</dd>
        </div>
      </dl>

      {copyState !== 'idle' && (
        <p
          role="status"
          aria-live="polite"
          className={`app-version-copy-status${copyState === 'error' ? ' is-error' : ''}`}
        >
          {copyState === 'copied'
            ? t({ id: 'resource.versionDialog.copied', message: 'Copied version info' })
            : t({ id: 'resource.versionDialog.copyFailed', message: 'Unable to copy automatically' })}
        </p>
      )}

      <div className="app-version-dialog-actions">
        <button
          type="button"
          className="app-version-copy-btn"
          onClick={handleCopy}
        >
          {t({ id: 'resource.versionDialog.copy', message: 'Copy' })}
        </button>
        <button
          ref={closeRef}
          type="button"
          className="app-version-close-btn"
          onClick={handleCloseClick}
        >
          {t({ id: 'resource.versionDialog.close', message: 'Close' })}
        </button>
      </div>
    </dialog>
  );
}
