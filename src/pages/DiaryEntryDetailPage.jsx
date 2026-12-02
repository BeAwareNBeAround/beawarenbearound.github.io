import { useCallback, useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import ConfirmDialog from '../components/diary/ConfirmDialog';
import MedicationPhoto from '../components/diary/MedicationPhoto';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { navigateWithViewTransition } from '../utils/viewTransition';
import {
  auraTagOptions,
  entryTags,
  entryTypeTitle,
  formatEntryTime,
  medicationSlotLabel,
  medicationStatusLabel,
  patternOptions,
  severityOptions,
  triggerTagOptions,
} from '../utils/entryPresentation';
import { deleteEntry, getEntry } from '../services/diaryEntries';
import { clearEntrySaved, hasEntrySaved } from '../utils/entrySavedNotice';
import { formatMedicationDose } from '../utils/medicationDisplay';
import '../styles/entry-detail.css';

// Each record type is edited through its own form route; the detail page's
// Edit button hands off to it with ?edit=<id> (M19-006 fills the form).
const EDIT_ROUTES = {
  seizure: '/diary/event/seizure',
  headache: '/diary/event/headache',
  medication: '/diary/event/medication',
  sideEffects: '/diary/event/side-effects',
  health: '/diary/event/health',
};

export default function DiaryEntryDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-diary-entry-detail');
  const [entry, setEntry] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | missing | error
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  // Set by edit-save via router navigation state (direct mount) or the
  // StrictMode-safe entrySavedNotice helper (when editor pops via navigate(-1)).
  const [savedToast, setSavedToast] = useState(() => Boolean(location.state?.saved) || hasEntrySaved(id));

  useEffect(() => {
    if (hasEntrySaved(id)) clearEntrySaved(id);
  }, [id]);

  const load = useCallback(() => {
    getEntry(id)
      .then((found) => {
        if (found) {
          setEntry(found);
          setStatus('ready');
        } else {
          setStatus('missing');
        }
      })
      .catch(() => setStatus('error'));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!savedToast) return undefined;
    const timer = setTimeout(() => setSavedToast(false), 2000);
    return () => clearTimeout(timer);
  }, [savedToast]);

  function goBack() {
    if (location.key !== 'default') {
      navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
      return;
    }
    navigateWithViewTransition(navigate, '/diary', 'vt-slide-out-right');
  }

  function openEdit() {
    navigateWithViewTransition(
      navigate,
      `${EDIT_ROUTES[entry.type]}?edit=${entry.id}`,
      'vt-slide-in-right',
      { state: { fromDetail: true } },
    );
  }

  function confirmDelete() {
    deleteEntry(entry.id)
      .then(() => {
        setDeleteOpen(false);
        navigateWithViewTransition(navigate, '/diary/entries', 'vt-slide-out-right', { state: { deleted: true } });
      })
      .catch(() => {
        setDeleteOpen(false);
        setDeleteFailed(true);
      });
  }

  function optionLabel(options, value) {
    return options.find((option) => option.value === value)?.label ?? value;
  }

  function tagLabel(options, value) {
    return options.find((tag) => tag.id === value)?.label ?? value;
  }

  return (
    <SubViewLayout
      title={entry ? entryTypeTitle(entry.type) : t({ id: 'diary.entries.title', message: 'All entries' })}
      onBack={goBack}
      action={entry ? (
        <button type="button" className="subview-action-btn edit-btn" onClick={openEdit}>{t({ id: 'diary.entry.edit', message: 'Edit' })}</button>
      ) : null}
      containerId="appContainer"
    >

      {status === 'loading' ? null : status === 'error' ? (
        <p className="recent-records-unavailable">{t({ id: 'diary.recordsUnavailable', message: 'Records unavailable — this device could not open its diary storage.' })}</p>
      ) : status === 'missing' ? (
        <p className="entry-not-found">{t({ id: 'diary.entry.notFound', message: 'Record not found on this device.' })}</p>
      ) : (
        <>
          <div className="form-section">
            <div className="section-header">{t({ id: 'diary.recordTime', message: 'Record time' })}</div>
            <div className="entry-detail-value">{formatEntryTime(entry.time)}</div>
          </div>

          {(entry.type === 'seizure' || entry.type === 'headache') && (
            <>
              <div className="form-section">
                <div className="section-header">
                  {entry.type === 'headache'
                    ? t({ id: 'diary.headacheLog.severityPattern', message: 'Headache severity and pattern' })
                    : t({ id: 'diary.eventLog.severityPattern', message: 'Seizure severity and pattern' })}
                </div>
                <div className="tag-cloud">
                  <span className="tag selected">{optionLabel(severityOptions(entry.type === 'headache'), entry.data.severity)}</span>
                  <span className="tag selected">{optionLabel(patternOptions(entry.type === 'headache'), entry.data.pattern)}</span>
                  {entry.data.pattern === 'cluster' && <span className="tag selected">×{entry.data.clusterCount}</span>}
                </div>
              </div>
              {entry.data.auras.length > 0 && (
                <div className="form-section">
                  <div className="section-header">{t({ id: 'diary.entry.auras', message: 'Auras' })}</div>
                  <div className="tag-cloud">
                    {entry.data.auras.map((aura) => <span key={aura} className="tag selected">{tagLabel(auraTagOptions(), aura)}</span>)}
                  </div>
                </div>
              )}
              {entry.data.triggers.length > 0 && (
                <div className="form-section">
                  <div className="section-header">{t({ id: 'diary.entry.triggers', message: 'Triggers' })}</div>
                  <div className="tag-cloud">
                    {entry.data.triggers.map((trigger) => <span key={trigger} className="tag selected">{tagLabel(triggerTagOptions(), trigger)}</span>)}
                  </div>
                </div>
              )}
            </>
          )}

          {(entry.type === 'sideEffects' || entry.type === 'health') && entryTags(entry).length > 0 && (
            <div className="form-section">
              <div className="section-header">
                {entry.type === 'health'
                  ? t({ id: 'diary.entry.healthTitle', message: 'Health conditions recorded' })
                  : t({ id: 'diary.entry.sideEffectsTitle', message: 'Side effects recorded' })}
              </div>
              <div className="tag-cloud">
                {entryTags(entry).map((label) => <span key={label} className="tag selected">{label}</span>)}
              </div>
            </div>
          )}

          {entry.type === 'medication' && (
            <>
              <div className="form-section">
                <div className="section-header">{t({ id: 'medication.detail.slotStatus', message: 'Time slot and status' })}</div>
                <div className="tag-cloud">
                  {entry.data.mode === 'scheduled' && entry.data.slot ? (
                    <span className="tag selected">{`${entry.data.date || ''} · ${medicationSlotLabel(entry.data.slot)}`}</span>
                  ) : entry.data.mode === 'prn' ? (
                    <span className="tag selected">{t({ id: 'medication.schedule.prn', message: 'Rescue / PRN' })}</span>
                  ) : null}
                  <span className={`med-detail-status ${entry.data.status === 'late' ? 'is-late' : 'is-taken'}`}>
                    {medicationStatusLabel(entry.data.status)}
                  </span>
                </div>
              </div>

              {(entry.data.items ?? []).length > 0 && (
                <div className="form-section">
                  <div className="section-header">{t({ id: 'medication.detail.items', message: 'Medications taken' })}</div>
                  <div className="med-detail-items">
                    {entry.data.items.map((item, index) => {
                      const formattedDose = formatMedicationDose(item.dose, item.unit);
                      return (
                        <div key={`${item.medicationId ?? item.name}-${index}`} className="med-detail-row">
                          <MedicationPhoto
                            photoId={item.photoId}
                            icon={item.icon ?? undefined}
                            iconColor={item.iconColor ?? undefined}
                            alt={item.name}
                            size="sm"
                          />
                          <div className="med-detail-info">
                            <strong>{item.name}</strong>
                            {formattedDose && <span>{formattedDose}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {entry.data.notes && (
            <div className="form-section">
              <div className="section-header">
                {entry.type === 'headache'
                  ? t({ id: 'diary.headacheLog.notes', message: 'Headache description / notes' })
                  : entry.type === 'seizure'
                    ? t({ id: 'diary.eventLog.notes', message: 'Seizure description / notes' })
                    : entry.type === 'medication'
                      ? t({ id: 'medication.log.notes', message: 'Notes (optional)' })
                      : entry.type === 'sideEffects'
                        ? t({ id: 'diary.sideEffects.notes', message: 'Extra observations / notes' })
                        : t({ id: 'diary.healthState.notes', message: 'Health condition notes' })}
              </div>
              <div className="entry-detail-notes">{entry.data.notes}</div>
            </div>
          )}

          <button type="button" className="delete-btn" onClick={() => { setDeleteFailed(false); setDeleteOpen(true); }}>
            {t({ id: 'diary.entry.delete', message: 'Delete entry' })}
          </button>
        </>
      )}

      {deleteOpen && (
        <ConfirmDialog
          id="deleteConfirmModal"
          title={t({ id: 'diary.entry.deleteTitle', message: 'Delete entry?' })}
          prompt={t({ id: 'diary.entry.deletePrompt', message: 'Are you sure you want to delete this entry? It will be permanently removed from this device.' })}
          cancelLabel={t({ id: 'diary.entry.deleteCancel', message: 'Cancel' })}
          confirmLabel={t({ id: 'diary.entry.deleteConfirm', message: 'Delete' })}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={confirmDelete}
        />
      )}

      {savedToast && <div role="status" className="entry-toast">{t({ id: 'diary.eventLog.saved', message: 'Entry saved!' })}</div>}
      {deleteFailed && <div role="status" className="entry-toast">{t({ id: 'diary.recordsUnavailable', message: 'Records unavailable — this device could not open its diary storage.' })}</div>}
    </SubViewLayout>
  );
}
