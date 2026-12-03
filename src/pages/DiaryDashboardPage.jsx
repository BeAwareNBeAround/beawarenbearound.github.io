import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { t } from '@lingui/core/macro';
import { i18n } from '../i18n/setup';
import CalendarDay from '../components/diary/CalendarDay';
import { calendarLabel } from '../components/diary/calendarLabel';
import ConfirmDialog from '../components/diary/ConfirmDialog';
import EntryCard from '../components/diary/EntryCard';
import Modal from '../components/diary/Modal';
import PassphraseDialog from '../components/diary/PassphraseDialog';
import SyncConflictDialog from '../components/diary/SyncConflictDialog';
import YearMonthDial from '../components/diary/YearMonthDial';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useDiaryCalendar } from '../hooks/useDiaryCalendar';
import { useDiarySync } from '../hooks/useDiarySync';
import { useRecentEntries } from '../hooks/useRecentEntries';
import {
  BackupError,
  exportDiaryBackup,
  mergeDiaryBackup,
  parseDiaryBackup,
} from '../services/diaryBackup';
import { parseDateParts, WEEKDAY_KEYS } from '../utils/diaryCalendar';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/dashboard.css';
import '../styles/entry-cards.css';

const BACKUP_TOAST_DURATION_MS = 5000;
const EXPORT_URL_REVOKE_DELAY_MS = 1000;

function formatExportedTimestamp(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Defer revocation briefly so iOS Safari / standalone PWAs finish initiating the download.
  setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_REVOKE_DELAY_MS);
}

function formatMonthTitle(year, monthIndex, locale) {
  if (locale === 'zh-HK') return `${year}年 ${monthIndex + 1}月 記錄`;
  if (locale === 'zh-CN') return `${year}年 ${monthIndex + 1}月 记录`;
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, monthIndex, 1)));
  return `${monthName} ${year} records`;
}

export default function DiaryDashboardPage() {
  const navigate = useNavigate();
  usePageBodyClass('page-dashboard');
  const [refreshKey, setRefreshKey] = useState(0);
  const { entries, loading, error } = useRecentEntries(5, refreshKey);
  const [calendarView, setCalendarView] = useState('past7');
  const [monthModalYear, setMonthModalYear] = useState(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [pendingEncryptedImport, setPendingEncryptedImport] = useState(null);
  const [pendingImport, setPendingImport] = useState(null);
  const [backupNotice, setBackupNotice] = useState(null);
  const [syncConflictOpen, setSyncConflictOpen] = useState(false);
  const [cloudPassphraseMode, setCloudPassphraseMode] = useState(null); // 'setup' | 'unlock' | null
  const [cloudPassphraseError, setCloudPassphraseError] = useState('');
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [syncNotConfiguredOpen, setSyncNotConfiguredOpen] = useState(false);
  const [syncSettingsOpen, setSyncSettingsOpen] = useState(false);
  const sync = useDiarySync();
  const prevRemoteSeqRef = useRef(sync.remoteChangeSeq);
  const fileInputRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const { todayStr, past7Days, thisWeekDays, monthGrid } = useDiaryCalendar(monthModalYear, refreshKey);
  const todayParts = parseDateParts(todayStr);

  useEffect(() => {
    if (sync.remoteChangeSeq !== prevRemoteSeqRef.current) {
      prevRemoteSeqRef.current = sync.remoteChangeSeq;
      setRefreshKey((k) => k + 1);
    }
  }, [sync.remoteChangeSeq]);

  const showBackupNotice = useCallback((type, message) => {
    clearTimeout(noticeTimerRef.current);
    setBackupNotice({ type, message });
    noticeTimerRef.current = setTimeout(() => setBackupNotice(null), BACKUP_TOAST_DURATION_MS);
  }, []);

  useEffect(() => () => clearTimeout(noticeTimerRef.current), []);

  const handleExportSubmit = useCallback(async ({ encrypt, passphrase }) => {
    setExportDialogOpen(false);
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const result = encrypt
        ? await exportDiaryBackup(undefined, { passphrase })
        : await exportDiaryBackup();
      const { blob, filename, version } = result;
      triggerBlobDownload(blob, filename);
      showBackupNotice(
        'status',
        t({ id: 'diary.dataRecords.exportSuccess', message: `Exported ${filename} (${version})` }),
      );
    } catch {
      showBackupNotice(
        'error',
        t({ id: 'diary.dataRecords.exportError', message: 'Could not export diary data. Please try again.' }),
      );
    } finally {
      setBackupBusy(false);
    }
  }, [backupBusy, showBackupNotice]);

  const showImportParseError = useCallback((err) => {
    if (err instanceof BackupError && err.code === 'UNSUPPORTED_VERSION') {
      const unsupportedVersion = err.version ?? '';
      showBackupNotice(
        'error',
        t({
          id: 'diary.dataRecords.unsupportedVersion',
          message: `Unsupported backup version (${unsupportedVersion}). Please update the app and try again.`,
        }),
      );
    } else if (err instanceof BackupError && err.code === 'FILE_TOO_LARGE') {
      showBackupNotice(
        'error',
        t({ id: 'diary.dataRecords.fileTooLarge', message: 'Backup file is too large to import.' }),
      );
    } else {
      showBackupNotice(
        'error',
        t({
          id: 'diary.dataRecords.invalidFile',
          message: 'This file is not a valid backup archive (.zip, .json, or .enc).',
        }),
      );
    }
  }, [showBackupNotice]);

  const handleImportFileChange = useCallback(async (event) => {
    const file = event.target.files?.[0];
    // Reset so selecting the same filename again still triggers onChange.
    event.target.value = '';
    if (!file || backupBusy) return;

    setBackupBusy(true);
    try {
      const parsed = await parseDiaryBackup(file);
      setPendingImport(parsed);
    } catch (err) {
      if (err instanceof BackupError && err.code === 'PASSPHRASE_REQUIRED') {
        setPendingEncryptedImport({ file, error: '' });
      } else {
        showImportParseError(err);
      }
    } finally {
      setBackupBusy(false);
    }
  }, [backupBusy, showImportParseError]);

  const handleUnlockEncryptedImport = useCallback(async ({ passphrase }) => {
    if (!pendingEncryptedImport?.file || backupBusy) return;
    const { file } = pendingEncryptedImport;
    setBackupBusy(true);
    try {
      const parsed = await parseDiaryBackup(file, { passphrase });
      setPendingEncryptedImport(null);
      setPendingImport(parsed);
    } catch (err) {
      if (err instanceof BackupError && err.code === 'INVALID_PASSPHRASE') {
        setPendingEncryptedImport({
          file,
          error: t({
            id: 'diary.passphrase.invalidError',
            message: 'Incorrect passphrase. Please try again.',
          }),
        });
      } else {
        setPendingEncryptedImport(null);
        showImportParseError(err);
      }
    } finally {
      setBackupBusy(false);
    }
  }, [backupBusy, pendingEncryptedImport, showImportParseError]);

  const handleConfirmImport = useCallback(async () => {
    const parsed = pendingImport;
    setPendingImport(null);
    if (!parsed) return;

    setBackupBusy(true);
    try {
      const res = await mergeDiaryBackup(parsed);
      setRefreshKey((k) => k + 1);
      const added = res.entries.added + res.medications.added;
      const updated = res.entries.updated + res.medications.updated;
      const skipped = res.entries.skipped + res.medications.skipped;
      showBackupNotice(
        'status',
        t({
          id: 'diary.dataRecords.importSuccess',
          message: `Import complete: ${added} added, ${updated} updated, ${skipped} skipped`,
        }),
      );
    } catch {
      showBackupNotice(
        'error',
        t({ id: 'diary.dataRecords.importError', message: 'Could not import diary data. Existing data was not changed.' }),
      );
    } finally {
      setBackupBusy(false);
    }
  }, [pendingImport, showBackupNotice]);

  const handleSyncResultFeedback = useCallback((result) => {
    if (!result) return;
    if (result.status === 'conflict') {
      setSyncConflictOpen(true);
      return;
    }
    if (result.status === 'passphrase-required' || result.status === 'invalid-passphrase') {
      setCloudPassphraseError(
        result.status === 'invalid-passphrase'
          ? t({ id: 'diary.passphrase.invalidError', message: 'Incorrect passphrase. Please try again.' })
          : '',
      );
      setCloudPassphraseMode('unlock');
      return;
    }
    if (result.status === 'synced') {
      setCloudPassphraseMode(null);
      setCloudPassphraseError('');
      setSyncConflictOpen(false);
      showBackupNotice(
        'status',
        result.restored
          ? t({ id: 'diary.sync.toastRestored', message: 'Restored diary backup from Google Drive.' })
          : t({ id: 'diary.sync.toastSynced', message: 'Google Drive sync complete.' }),
      );
      return;
    }
    if (result.status === 'offline') {
      showBackupNotice(
        'error',
        t({ id: 'diary.sync.toastOffline', message: 'Currently offline. Changes will sync once connected.' }),
      );
      return;
    }
    if (result.status === 'error') {
      if (result.code === 'NOT_CONFIGURED' || result.error?.code === 'NOT_CONFIGURED') {
        setSyncNotConfiguredOpen(true);
        return;
      }
      showBackupNotice(
        'error',
        t({ id: 'diary.sync.toastError', message: 'Could not sync with Google Drive. Please try again.' }),
      );
    }
  }, [showBackupNotice]);

  const handleConnectGoogleDrive = useCallback(async () => {
    if (!sync.configured) {
      setSyncNotConfiguredOpen(true);
      return;
    }
    const res = await sync.connectAndSync();
    handleSyncResultFeedback(res);
  }, [sync, handleSyncResultFeedback]);

  const handleSyncNow = useCallback(async () => {
    const res = await sync.syncNow();
    handleSyncResultFeedback(res);
  }, [sync, handleSyncResultFeedback]);

  const handleResolveConflicts = useCallback(async (resolutions) => {
    setSyncConflictOpen(false);
    const res = await sync.resolveConflictsAndSync(resolutions);
    handleSyncResultFeedback(res);
  }, [sync, handleSyncResultFeedback]);

  const handleCloudPassphraseSubmit = useCallback(async ({ passphrase }) => {
    if (cloudPassphraseMode === 'unlock') {
      const res = await sync.unlockWithPassphrase(passphrase);
      handleSyncResultFeedback(res);
      return;
    }
    setCloudPassphraseMode(null);
    const res = await sync.setupPassphrase(passphrase);
    if (res?.status === 'saved') {
      showBackupNotice(
        'status',
        t({ id: 'diary.sync.passphraseSaved', message: 'Backup passphrase saved on this device.' }),
      );
    } else {
      handleSyncResultFeedback(res);
    }
  }, [cloudPassphraseMode, sync, handleSyncResultFeedback, showBackupNotice]);

  const handleDisableCloudPassphrase = useCallback(async () => {
    setCloudPassphraseMode(null);
    const res = await sync.disablePassphrase();
    if (res?.status === 'disabled') {
      showBackupNotice(
        'status',
        t({ id: 'diary.sync.passphraseRemoved', message: 'Backup encryption disabled.' }),
      );
    } else {
      handleSyncResultFeedback(res);
    }
  }, [sync, handleSyncResultFeedback, showBackupNotice]);

  const handleDisconnectGoogleDrive = useCallback(async () => {
    setDisconnectConfirmOpen(false);
    setSyncSettingsOpen(false);
    await sync.disconnect();
    showBackupNotice(
      'status',
      t({ id: 'diary.sync.toastDisconnected', message: 'Disconnected Google Drive. Local records were kept.' }),
    );
  }, [sync, showBackupNotice]);

  const syncBusy = sync.status === 'syncing';
  const lastSyncedLabel = formatExportedTimestamp(sync.lastSyncedAt);
  const unsyncedCount = sync.unsyncedCount;
  const conflictsCount = sync.pendingConflicts.length;
  const isConnectedSync = sync.configured && sync.connected;
  let syncStatusText = '';
  let syncPillText = '';
  let syncPillTone = 'synced';
  let syncCardToneClass = '';
  if (isConnectedSync) {
    if (sync.status === 'syncing') {
      syncPillTone = 'pending';
      syncPillText = t({ id: 'diary.sync.pill.syncing', message: 'Syncing…' });
      syncStatusText = t({ id: 'diary.sync.status.syncing', message: 'Syncing with Google Drive…' });
    } else if (sync.status === 'conflict') {
      syncPillTone = 'conflict';
      syncCardToneClass = 'is-conflict';
      syncPillText = t({ id: 'diary.sync.pill.actionNeeded', message: 'Action needed' });
      syncStatusText = t({
        id: 'diary.sync.status.conflict',
        message: `${conflictsCount} conflict(s) need your decision`,
      });
    } else if (sync.status === 'passphrase-required') {
      syncPillTone = 'conflict';
      syncCardToneClass = 'is-conflict';
      syncPillText = t({ id: 'diary.sync.pill.actionNeeded', message: 'Action needed' });
      syncStatusText = t({
        id: 'diary.sync.status.passphraseRequired',
        message: 'Encrypted backup · Enter passphrase to unlock',
      });
    } else if (sync.status === 'offline') {
      syncPillTone = 'offline';
      syncCardToneClass = 'is-pending';
      syncPillText = unsyncedCount > 0
        ? t({ id: 'diary.sync.pill.offlineCount', message: `Offline (${unsyncedCount})` })
        : t({ id: 'diary.sync.pill.offline', message: 'Offline' });
      syncStatusText = unsyncedCount > 0
        ? t({
            id: 'diary.sync.status.offlinePending',
            message: `${unsyncedCount} unsynced change(s) will sync when online`,
          })
        : t({ id: 'diary.sync.status.offline', message: 'Offline · Will sync automatically when online' });
    } else if (sync.status === 'pending-auth') {
      syncPillTone = 'pending';
      syncCardToneClass = 'is-pending';
      syncPillText = unsyncedCount > 0
        ? t({ id: 'diary.sync.pill.pendingCount', message: `Pending (${unsyncedCount})` })
        : t({ id: 'diary.sync.pill.pending', message: 'Pending' });
      syncStatusText = unsyncedCount > 0
        ? t({
            id: 'diary.sync.status.pendingAuthCount',
            message: `Session expired · ${unsyncedCount} unsynced change(s)`,
          })
        : t({ id: 'diary.sync.status.pendingAuth', message: 'Session expired · Tap Sync now to reconnect' });
    } else if (sync.status === 'error') {
      syncPillTone = 'conflict';
      syncCardToneClass = 'is-conflict';
      syncPillText = t({ id: 'diary.sync.pill.actionNeeded', message: 'Action needed' });
      syncStatusText = t({ id: 'diary.sync.status.error', message: 'Sync error · Tap Sync now to retry' });
    } else {
      syncPillTone = 'synced';
      syncPillText = t({ id: 'diary.sync.pill.synced', message: 'Synced' });
      syncStatusText = lastSyncedLabel
        ? t({ id: 'diary.sync.status.syncedAt', message: `Last synced: ${lastSyncedLabel}` })
        : t({ id: 'diary.sync.status.synced', message: 'Connected to Google Drive' });
    }
  }
  const emphasizeSyncBtn = unsyncedCount > 0 || sync.status === 'pending-auth' || sync.status === 'error';

  const openMonthlyModal = useCallback(() => {
    setMonthPickerOpen(false);
    setMonthModalYear({ year: todayParts.year, month: todayParts.monthIndex });
  }, [todayParts.year, todayParts.monthIndex]);
  const closeModal = useCallback(() => {
    setMonthPickerOpen(false);
    setMonthModalYear(null);
  }, []);

  const shiftMonth = useCallback((delta) => {
    setMonthModalYear((prev) => {
      if (!prev) return prev;
      const dt = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      const nextYear = dt.getUTCFullYear();
      const nextMonth = dt.getUTCMonth();
      if (nextYear > todayParts.year || (nextYear === todayParts.year && nextMonth > todayParts.monthIndex)) {
        return prev;
      }
      return { year: nextYear, month: nextMonth };
    });
  }, [todayParts.year, todayParts.monthIndex]);

  const isCurrentMonth = Boolean(
    monthModalYear
    && monthModalYear.year === todayParts.year
    && monthModalYear.month === todayParts.monthIndex,
  );
  const openEventMenu = useCallback(
    () => navigateWithViewTransition(navigate, '/diary/event', 'vt-slide-in-right', { state: { fromDiary: true } }),
    [navigate],
  );
  const openEntriesList = useCallback(
    () => navigateWithViewTransition(navigate, '/diary/entries', 'vt-slide-in-right'),
    [navigate],
  );
  const openEntriesForDate = useCallback(
    (dateStr) => navigateWithViewTransition(navigate, `/diary/entries?date=${dateStr}`, 'vt-slide-in-right'),
    [navigate],
  );
  const openProfile = useCallback(
    () => navigateWithViewTransition(navigate, '/diary/profile', 'vt-slide-in-right'),
    [navigate],
  );
  const weekdays = {
    '日': t({ id: 'diary.weekday.sun', message: 'Sun' }),
    '一': t({ id: 'diary.weekday.mon', message: 'Mon' }),
    '二': t({ id: 'diary.weekday.tue', message: 'Tue' }),
    '三': t({ id: 'diary.weekday.wed', message: 'Wed' }),
    '四': t({ id: 'diary.weekday.thu', message: 'Thu' }),
    '五': t({ id: 'diary.weekday.fri', message: 'Fri' }),
    '六': t({ id: 'diary.weekday.sat', message: 'Sat' }),
  };
  return (
    <div className="app-container" id="appContainer">
      <h1 className="dashboard-title">{t({ id: 'diary.dashboard.title', message: 'Epilepsy and Headache Tracking' })}</h1>
      <div className="section-title">
        <div className="calendar-controls"><span>{t({ id: 'diary.daily', message: 'Daily records' })}</span>
          <select id="calendarViewSelector" className="calendar-selector" aria-label={t({ id: 'diary.calendarView', message: 'Calendar view' })} value={calendarView} onChange={(e) => setCalendarView(e.target.value)}>
            <option value="past7">{t({ id: 'diary.past7', message: 'Past 7 days' })}</option>
            <option value="thisWeek">{t({ id: 'diary.thisWeek', message: 'This week' })}</option>
          </select>
        </div>
        <button className="month-button" onClick={openMonthlyModal}>{t({ id: 'diary.fullCalendar', message: '📅 Full calendar ➔' })}</button>
      </div>
      {[['past7', past7Days, 'cal-past-7'], ['thisWeek', thisWeekDays, 'cal-this-week']].map(([view, days, id]) => (
        <div key={view} id={id} hidden={calendarView !== view} className={calendarView === view ? 'weekly-calendar' : 'weekly-calendar hidden'}>
          {days.map((day) => (
            <CalendarDay
              key={day.date}
              day={{ ...day, name: weekdays[day.weekdayKey] }}
              onSelect={openEntriesForDate}
            />
          ))}
        </div>
      ))}
      <div className="calendar-legend">
        <div className="legend-item"><div className="med-dots"><span className="m-dot taken" /><span className="m-dot late" /><span className="m-dot missed" /></div>{t({ id: 'diary.legend.meds', message: 'Medication (green=taken/orange=late/yellow=missed)' })}</div>
        <div className="legend-item"><div className="event-dot has-record" /><span id="legend-event-text">{t({ id: 'diary.legend.event', message: 'Seizure/Headache' })}</span></div>
        <div className="legend-item"><div className="legend-line period" />{t({ id: 'diary.legend.period', message: 'Period' })}</div>
        <div className="legend-item"><div className="legend-line illness" />{t({ id: 'diary.legend.illness', message: 'Illness/Stress' })}</div>
      </div>
      <div className="section-title">{t({ id: 'diary.recentEntries', message: 'Recent entries' })}</div>
      {loading ? null : error ? (
        <p className="recent-records-unavailable">{t({ id: 'diary.recordsUnavailable', message: 'Records unavailable — this device could not open its diary storage.' })}</p>
      ) : entries.length === 0 ? (
        <p className="recent-empty">{t({ id: 'diary.recent.empty', message: 'No entries yet — tap the ✏️ button below to record your first one.' })}</p>
      ) : (
        <div className="recent-entries-list">
          {entries.map((entry) => <EntryCard key={entry.id} entry={entry} />)}
        </div>
      )}
      {loading || error ? null : (
        <button type="button" className="see-all-btn" onClick={openEntriesList}>{t({ id: 'diary.recent.viewAll', message: '📋 View all entries ➔' })}</button>
      )}
      <div className="section-title">{t({ id: 'diary.medicalData', message: 'My medical information' })}</div>
      <button className="profile-card" onClick={openProfile}>
        <span className="profile-icon" aria-hidden="true">👤</span><div className="profile-text"><strong>{t({ id: 'diary.profile', message: 'Personal medical profile' })}</strong><p id="profileDesc">{t({ id: 'diary.profileDesc', message: '(Optional) Add comprehensive diagnostic information, seizure types, EEG and other data to help generate a more accurate and complete PDF report for your doctor.' })}</p></div>
      </button>
      <div className="report-card">
        <button data-report="level-a" onClick={() => navigate('/diary/report/level-a')}>{t({ id: 'diary.reportA', message: '📊 Clinic report (Level A)' })}</button>
        <button data-report="level-b" onClick={() => navigate('/diary/report/level-b')}>{t({ id: 'diary.reportB', message: '📋 Historical summary (Level B)' })}</button>
      </div>
      <div className="section-title">{t({ id: 'diary.dataRecords', message: 'Data records' })}</div>
      <div className="data-records-card">
        <div
          className={[
            'cloud-sync-card',
            isConnectedSync ? 'is-connected' : '',
            syncCardToneClass,
          ].filter(Boolean).join(' ')}
        >
          <div className="cloud-sync-card-head">
            <div className="cloud-sync-card-icon" aria-hidden="true">☁️</div>
            <div className="cloud-sync-card-meta">
              <div className="cloud-sync-card-title-row">
                <span className="cloud-sync-card-title">
                  {t({ id: 'diary.sync.cardTitle', message: 'Google Drive sync' })}
                </span>
                {isConnectedSync && (
                  <span className={`cloud-sync-status-pill is-${syncPillTone}`}>
                    <span className="cloud-sync-status-dot" aria-hidden="true" />
                    {syncPillText}
                  </span>
                )}
              </div>
              <div className="cloud-sync-card-sub">
                {isConnectedSync ? (
                  <>
                    <span className="cloud-sync-status-text">{syncStatusText}</span>
                    <span
                      className={
                        sync.encryptionEnabled
                          ? 'cloud-sync-encryption-badge is-encrypted'
                          : 'cloud-sync-encryption-badge'
                      }
                    >
                      {sync.encryptionEnabled
                        ? t({ id: 'diary.sync.badgeEncrypted', message: '🔒 Passphrase encrypted' })
                        : t({ id: 'diary.sync.badgeUnencrypted', message: '🔓 Not encrypted' })}
                    </span>
                  </>
                ) : (
                  <span>
                    {t({
                      id: 'diary.sync.connectHint',
                      message: 'Automatic two-way backup stored privately in your Google Drive hidden app folder.',
                    })}
                  </span>
                )}
              </div>
            </div>
          </div>
          {!isConnectedSync && (
            <button
              type="button"
              className="cloud-sync-btn cloud-sync-btn-soft cloud-sync-connect-btn"
              disabled={backupBusy || syncBusy}
              onClick={handleConnectGoogleDrive}
            >
              {t({ id: 'diary.sync.connectBtn', message: '☁️ Connect Google Drive sync' })}
            </button>
          )}
          {isConnectedSync && (
            <>
              {conflictsCount > 0 && (
                <button
                  type="button"
                  className="cloud-sync-btn cloud-sync-btn-danger-soft cloud-sync-alert-btn"
                  disabled={syncBusy}
                  onClick={() => setSyncConflictOpen(true)}
                >
                  {t({ id: 'diary.sync.resolveConflictsBtn', message: `⚠️ Resolve sync conflicts (${conflictsCount})` })}
                </button>
              )}
              {sync.status === 'passphrase-required' && (
                <button
                  type="button"
                  className="cloud-sync-btn cloud-sync-btn-danger-soft cloud-sync-alert-btn"
                  disabled={syncBusy}
                  onClick={() => {
                    setCloudPassphraseError('');
                    setCloudPassphraseMode('unlock');
                  }}
                >
                  {t({ id: 'diary.sync.unlockBtn', message: '🔑 Unlock encrypted backup' })}
                </button>
              )}
              <div className="cloud-sync-card-divider" aria-hidden="true" />
              <div className="cloud-sync-btn-row">
                <button
                  type="button"
                  className={[
                    'cloud-sync-btn',
                    'cloud-sync-btn-grow',
                    emphasizeSyncBtn ? 'cloud-sync-btn-primary cloud-sync-primary-btn' : 'cloud-sync-btn-soft',
                  ].join(' ')}
                  disabled={backupBusy || syncBusy}
                  onClick={handleSyncNow}
                >
                  {syncBusy
                    ? t({ id: 'diary.sync.syncingBtn', message: '🔄 Syncing…' })
                    : unsyncedCount > 0
                      ? t({ id: 'diary.sync.syncNowCountBtn', message: `🔄 Sync now (${unsyncedCount})` })
                      : t({ id: 'diary.sync.syncNowBtn', message: '🔄 Sync now' })}
                </button>
                <button
                  type="button"
                  className="cloud-sync-btn cloud-sync-btn-secondary cloud-sync-settings-toggle"
                  aria-expanded={syncSettingsOpen}
                  aria-controls="cloudSyncSettingsDrawer"
                  disabled={backupBusy || syncBusy}
                  onClick={() => setSyncSettingsOpen((open) => !open)}
                >
                  {t({ id: 'diary.sync.settingsBtn', message: '⚙️ Settings' })}{' '}
                  <span aria-hidden="true">{syncSettingsOpen ? '▴' : '▾'}</span>
                </button>
              </div>
              {syncSettingsOpen && (
                <div id="cloudSyncSettingsDrawer" className="cloud-sync-settings-drawer">
                  <button
                    type="button"
                    className="cloud-sync-btn cloud-sync-btn-secondary"
                    disabled={backupBusy || syncBusy}
                    onClick={() => {
                      setCloudPassphraseError('');
                      setCloudPassphraseMode('setup');
                    }}
                  >
                    {sync.encryptionEnabled
                      ? t({ id: 'diary.sync.managePassphraseBtn', message: '🔐 Change or disable backup passphrase' })
                      : t({ id: 'diary.sync.setPassphraseBtn', message: '🔐 Set backup passphrase (optional)' })}
                  </button>
                  <button
                    type="button"
                    className="cloud-sync-btn cloud-sync-btn-muted cloud-sync-disconnect-btn"
                    disabled={backupBusy || syncBusy}
                    onClick={() => setDisconnectConfirmOpen(true)}
                  >
                    {t({ id: 'diary.sync.disconnectBtn', message: '🔌 Disconnect Google Drive' })}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        <div className="local-backup-actions">
          <button
            type="button"
            disabled={backupBusy || syncBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            {t({ id: 'diary.dataRecords.import', message: '📥 Import data' })}
          </button>
          <button
            type="button"
            disabled={backupBusy || syncBusy}
            onClick={() => setExportDialogOpen(true)}
          >
            {t({ id: 'diary.dataRecords.export', message: '📤 Export data' })}
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,.json,.enc,application/zip,application/json,application/octet-stream"
          aria-label={t({ id: 'diary.dataRecords.importFile', message: 'Choose backup file to import' })}
          hidden
          onChange={handleImportFileChange}
        />
      </div>
      <div className="privacy-note"><span aria-hidden="true">🔒</span><span>{t({ id: 'diary.privacy', message: 'Privacy: data is stored only on your device or in your cloud, never uploaded to the Foundation.' })}</span></div>
      <button type="button" className="fab-record" id="fabRecord" title={t({ id: 'diary.emergencyVideo', message: 'Record' })} aria-label={t({ id: 'diary.emergencyVideo', message: 'Record' })} onClick={openEventMenu}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: 'none' }}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
      {monthGrid && (
        <Modal
          id="monthlyModal"
          title={(
            <button
              type="button"
              className="modal-title-btn"
              aria-expanded={monthPickerOpen}
              onClick={() => setMonthPickerOpen((open) => !open)}
            >
              <span>{formatMonthTitle(monthGrid.year, monthGrid.month, i18n.locale)}</span>
              <svg
                className={monthPickerOpen ? 'modal-title-chevron is-open' : 'modal-title-chevron'}
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          )}
          onClose={closeModal}
        >
          {monthPickerOpen ? (
            <YearMonthDial
              year={monthGrid.year}
              month={monthGrid.month}
              minYear={todayParts.year - 50}
              maxYear={todayParts.year}
              maxMonth={todayParts.monthIndex}
              locale={i18n.locale}
              onCancel={() => setMonthPickerOpen(false)}
              onConfirm={({ year, month }) => {
                setMonthModalYear({ year, month });
                setMonthPickerOpen(false);
              }}
            />
          ) : (
            <>
              <div className="month-nav">
                <button
                  type="button"
                  className="month-nav-btn"
                  aria-label={t({ id: 'diary.calendar.prevMonth', message: 'Previous month' })}
                  onClick={() => shiftMonth(-1)}
                >
                  ‹
                </button>
                <div className="month-nav-spacer">
                  {!isCurrentMonth && (
                    <button
                      type="button"
                      className="month-today-btn"
                      onClick={openMonthlyModal}
                    >
                      {t({ id: 'diary.calendar.today', message: 'Today' })}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="month-nav-btn"
                  aria-label={t({ id: 'diary.calendar.nextMonth', message: 'Next month' })}
                  disabled={isCurrentMonth}
                  onClick={() => shiftMonth(1)}
                >
                  ›
                </button>
              </div>
              <div className="month-grid">
                {WEEKDAY_KEYS.map((day) => <div key={day} className="month-header-day">{weekdays[day]}</div>)}
                {Array.from({ length: monthGrid.leadingEmptyCells }, (_, i) => <div key={`empty-${i}`} className="month-day empty" />)}
                {monthGrid.days.map((day) => {
                  const label = calendarLabel(day, String(day.num));
                  const inner = (
                    <>
                      {day.num}
                      <div className="day-indicators">
                        {day.meds.length > 0 && <div className="med-dots">{day.meds.map((state, i) => <span key={i} className={state ? `m-dot ${state}` : 'm-dot'} />)}</div>}
                        {day.eventDot && <div className="event-dot has-record" />}
                      </div>
                      {day.lines?.length > 0 && <div className="event-line-container">{day.lines.map((line) => <div key={line} className={`event-line ${line}`} />)}</div>}
                    </>
                  );
                  if (day.isFuture) {
                    return (
                      <div key={day.date} className="month-day future" aria-disabled="true" data-date={day.date}>
                        {inner}
                      </div>
                    );
                  }
                  return (
                    <button
                      key={day.date}
                      type="button"
                      className={day.today ? 'month-day today' : 'month-day'}
                      aria-label={label || String(day.num)}
                      data-date={day.date}
                      onClick={() => {
                        closeModal();
                        openEntriesForDate(day.date);
                      }}
                    >
                      {inner}
                    </button>
                  );
                })}
              </div>
              <div className="modal-legend">
                <div className="legend-item"><div className="med-dots"><span className="m-dot taken" /><span className="m-dot late" /><span className="m-dot missed" /></div>{t({ id: 'diary.monthMeds', message: 'Multiple medications (green/orange/yellow)' })}</div>
                <div className="legend-item"><div className="event-dot has-record" />{t({ id: 'diary.legend.event', message: 'Seizure/Headache' })}</div>
                <div className="legend-item"><div className="legend-line period" />{t({ id: 'diary.legend.period', message: 'Period' })}</div>
                <div className="legend-item"><div className="legend-line illness" />{t({ id: 'diary.monthIllness', message: 'URTI/surgery/stress etc.' })}</div>
              </div>
            </>
          )}
        </Modal>
      )}
      {exportDialogOpen && (
        <PassphraseDialog
          id="exportBackupModal"
          mode="export"
          busy={backupBusy}
          onCancel={() => setExportDialogOpen(false)}
          onSubmit={handleExportSubmit}
        />
      )}
      {cloudPassphraseMode && (
        <PassphraseDialog
          id="cloudPassphraseModal"
          mode={cloudPassphraseMode}
          description={cloudPassphraseMode === 'unlock'
            ? t({
                id: 'diary.sync.unlockDesc',
                message: 'Your Google Drive backup is encrypted. Enter your backup passphrase to unlock and sync on this device.',
              })
            : undefined}
          busy={syncBusy}
          errorMessage={cloudPassphraseError}
          canRemove={cloudPassphraseMode === 'setup' && sync.encryptionEnabled}
          onRemove={handleDisableCloudPassphrase}
          onCancel={() => {
            setCloudPassphraseMode(null);
            setCloudPassphraseError('');
          }}
          onSubmit={handleCloudPassphraseSubmit}
        />
      )}
      {syncConflictOpen && sync.pendingConflicts.length > 0 && (
        <SyncConflictDialog
          id="syncConflictModal"
          conflicts={sync.pendingConflicts}
          busy={syncBusy}
          onCancel={() => setSyncConflictOpen(false)}
          onResolve={handleResolveConflicts}
        />
      )}
      {syncNotConfiguredOpen && (
        <Modal
          id="syncNotConfiguredModal"
          title={t({ id: 'diary.sync.notConfiguredTitle', message: 'Google Drive sync not configured' })}
          onClose={() => setSyncNotConfiguredOpen(false)}
        >
          <div className="cloud-sync-notice-body">
            <p>
              {t({
                id: 'diary.sync.notConfiguredMessage',
                message: 'Google Drive sync has not been set up properly on this website yet. Please contact the website administrator for assistance.',
              })}
            </p>
            <div className="cloud-sync-notice-actions">
              <button
                type="button"
                className="confirm-primary-btn"
                onClick={() => setSyncNotConfiguredOpen(false)}
              >
                {t({ id: 'diary.sync.notConfiguredClose', message: 'OK' })}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {disconnectConfirmOpen && (
        <ConfirmDialog
          id="disconnectGoogleDriveModal"
          title={t({ id: 'diary.sync.disconnectTitle', message: 'Disconnect Google Drive?' })}
          prompt={t({
            id: 'diary.sync.disconnectPrompt',
            message: 'Automatic cloud backup will stop on this device. Your local diary records and existing Google Drive backups will not be deleted.',
          })}
          cancelLabel={t({ id: 'diary.dataRecords.cancel', message: 'Cancel' })}
          confirmLabel={t({ id: 'diary.sync.disconnectConfirm', message: 'Disconnect' })}
          confirmVariant="destructive"
          onCancel={() => setDisconnectConfirmOpen(false)}
          onConfirm={handleDisconnectGoogleDrive}
        />
      )}
      {pendingEncryptedImport && (
        <PassphraseDialog
          id="unlockBackupModal"
          mode="unlock"
          description={t({
            id: 'diary.passphrase.unlockImportDesc',
            message: 'This backup file is encrypted. Enter the passphrase used when it was exported.',
          })}
          busy={backupBusy}
          errorMessage={pendingEncryptedImport.error}
          onCancel={() => setPendingEncryptedImport(null)}
          onSubmit={handleUnlockEncryptedImport}
        />
      )}
      {pendingImport && (() => {
        const backupVersion = pendingImport.version;
        const exportedAtText = formatExportedTimestamp(pendingImport.exportedAt);
        const entriesCount = pendingImport.summary.entries;
        const medicationsCount = pendingImport.summary.medications;
        const headerLine = exportedAtText
          ? t({ id: 'diary.dataRecords.confirmMetaDated', message: `Backup version: ${backupVersion} (${exportedAtText})` })
          : t({ id: 'diary.dataRecords.confirmMeta', message: `Backup version: ${backupVersion}` });
        const countsLine = t({
          id: 'diary.dataRecords.confirmCounts',
          message: `Contains ${entriesCount} diary entries and ${medicationsCount} medications.`,
        });
        const mergeNote = t({
          id: 'diary.dataRecords.confirmMergeNote',
          message: 'Imported records will be merged with existing data on this device; when IDs match, the newer version is kept.',
        });
        return (
          <ConfirmDialog
            id="importConfirmModal"
            title={t({ id: 'diary.dataRecords.confirmTitle', message: 'Import and merge data?' })}
            prompt={`${headerLine}\n${countsLine}\n\n${mergeNote}`}
            cancelLabel={t({ id: 'diary.dataRecords.cancel', message: 'Cancel' })}
            confirmLabel={t({ id: 'diary.dataRecords.confirmAction', message: 'Merge & import' })}
            confirmVariant="primary"
            onCancel={() => setPendingImport(null)}
            onConfirm={handleConfirmImport}
          />
        );
      })()}
      {backupNotice && (
        <div
          role={backupNotice.type === 'error' ? 'alert' : 'status'}
          className={backupNotice.type === 'error' ? 'backup-status-toast is-error' : 'backup-status-toast'}
        >
          {backupNotice.message}
        </div>
      )}
    </div>
  );
}
