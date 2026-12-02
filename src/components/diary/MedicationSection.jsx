import { useCallback, useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import ConfirmDialog from './ConfirmDialog';
import MedicationFormDialog from './MedicationFormDialog';
import MedicationPhoto from './MedicationPhoto';
import {
  addMedication,
  adjustMedicationDose,
  deleteMedication,
  listMedications,
  stopMedication,
  updateMedication,
} from '../../services/medications';
import { hasMedicationEntries } from '../../services/diaryEntries';
import { deletePhotoIfUnused } from '../../services/medicationPhotos';
import { formatMedicationDose, medicationUnitLabel } from '../../utils/medicationDisplay';
import './MedicationSection.css';

function slotLabel(slot) {
  switch (slot) {
    case 'morning': return t({ id: 'medication.slot.morning', message: 'Morning' });
    case 'noon': return t({ id: 'medication.slot.noon', message: 'Noon' });
    case 'evening': return t({ id: 'medication.slot.evening', message: 'Evening' });
    case 'bedtime': return t({ id: 'medication.slot.bedtime', message: 'Bedtime' });
    default: return slot;
  }
}

export default function MedicationSection({ hint, addLabel }) {
  const [meds, setMeds] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [dialogState, setDialogState] = useState(null); // { mode: 'add'|'edit'|'adjust', med? }
  const [deleteTarget, setDeleteTarget] = useState(null); // { med, hasRecords }
  const [showPast, setShowPast] = useState(false);

  const reload = useCallback(() => {
    listMedications()
      .then((items) => {
        setMeds(items);
        setStatus('ready');
      })
      .catch(() => setStatus('error'));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const activeMeds = meds.filter((m) => m.status === 'active');
  const pastMeds = meds.filter((m) => m.status !== 'active');

  async function handleFormSubmit(payload) {
    if (!dialogState) return;
    if (dialogState.mode === 'add') {
      await addMedication(payload);
    } else if (dialogState.mode === 'edit' && dialogState.med) {
      const oldPhotoId = dialogState.med.photoId;
      await updateMedication(dialogState.med.id, payload);
      if (oldPhotoId && oldPhotoId !== payload.photoId) {
        await deletePhotoIfUnused(oldPhotoId).catch(() => {});
      }
    } else if (dialogState.mode === 'adjust' && dialogState.med) {
      await adjustMedicationDose(dialogState.med.id, payload);
    }
    setDialogState(null);
    reload();
  }

  async function handleStop(med) {
    await stopMedication(med.id, { endDate: new Date().toISOString().slice(0, 10) });
    reload();
  }

  async function handleRequestDelete(med) {
    let hasRecords = false;
    try {
      hasRecords = await hasMedicationEntries(med.id);
    } catch {
      // Fall back to standard prompt if storage read fails.
    }
    setDeleteTarget({ med, hasRecords });
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const { id, photoId } = deleteTarget.med;
    setDeleteTarget(null);
    await deleteMedication(id);
    if (photoId) {
      await deletePhotoIfUnused(photoId).catch(() => {});
    }
    reload();
  }

  function renderScheduleChips(med) {
    if (med.scheduleType === 'prn') {
      const formatted = formatMedicationDose(med.prnDose, med.unit);
      return (
        <span className="med-slot-chip">
          {formatted
            ? t({ id: 'medication.card.prnDoseFormatted', message: `As needed ${formatted}` })
            : t({ id: 'medication.card.prn', message: 'As needed (PRN)' })}
        </span>
      );
    }
    return (med.slots ?? []).map((s) => {
      const doseText = formatMedicationDose(s.dose, med.unit) || medicationUnitLabel(med.unit);
      return (
        <span key={s.slot} className="med-slot-chip">
          {`${slotLabel(s.slot)} ${doseText}`.trim()}
        </span>
      );
    });
  }

  return (
    <div className="med-section">
      {status === 'error' ? (
        <p className="med-storage-error">
          {t({ id: 'diary.recordsUnavailable', message: 'Records unavailable — this device could not open its diary storage.' })}
        </p>
      ) : (
        <>
          {activeMeds.length === 0 ? (
            <p className="med-hint">{hint}</p>
          ) : (
            <div className="med-card-list">
              {activeMeds.map((med) => (
                <div key={med.id} className={`med-regimen-card${med.scheduleType === 'prn' ? ' is-prn' : ''}`}>
                  <div className="med-regimen-top">
                    <MedicationPhoto photoId={med.photoId} icon={med.icon} iconColor={med.iconColor} alt={med.name} size="md" />
                    <div className="med-regimen-main">
                      <div className="med-regimen-head">
                        <strong className="med-regimen-name">{med.name}</strong>
                        <span className={`med-freq-badge${med.scheduleType === 'prn' ? ' is-prn' : ''}`}>
                          {med.scheduleType === 'prn'
                            ? t({ id: 'medication.badge.prn', message: 'PRN' })
                            : med.frequency}
                        </span>
                      </div>
                      <div className="med-slot-chips">{renderScheduleChips(med)}</div>
                      {med.startDate && (
                        <div className="med-regimen-meta">
                          {t({ id: 'medication.card.since', message: `Since ${med.startDate}` })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="med-regimen-actions">
                    <button type="button" className="med-mini-btn" onClick={() => setDialogState({ mode: 'edit', med })}>
                      {t({ id: 'medication.action.edit', message: 'Edit' })}
                    </button>
                    <button type="button" className="med-mini-btn accent" onClick={() => setDialogState({ mode: 'adjust', med })}>
                      {t({ id: 'medication.action.adjust', message: 'Adjust dose' })}
                    </button>
                    <button type="button" className="med-mini-btn" onClick={() => handleStop(med)}>
                      {t({ id: 'medication.action.stop', message: 'Stop' })}
                    </button>
                    <button type="button" className="med-mini-btn danger" onClick={() => handleRequestDelete(med)}>
                      {t({ id: 'medication.action.delete', message: 'Delete' })}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button type="button" className="add-btn" onClick={() => setDialogState({ mode: 'add' })}>
            {addLabel}
          </button>

          {pastMeds.length > 0 && (
            <div className="med-history-block">
              <button
                type="button"
                className="med-history-toggle"
                aria-expanded={showPast}
                onClick={() => setShowPast((v) => !v)}
              >
                {showPast ? '▾ ' : '▸ '}
                {t({ id: 'medication.pastToggle', message: `Past / Discontinued (${pastMeds.length})` })}
              </button>
              {showPast && (
                <div className="med-card-list">
                  {pastMeds.map((med) => (
                    <div key={med.id} className="med-regimen-card is-past">
                      <div className="med-regimen-top">
                        <MedicationPhoto photoId={med.photoId} icon={med.icon} iconColor={med.iconColor} alt={med.name} size="sm" />
                        <div className="med-regimen-main">
                          <div className="med-regimen-head">
                            <strong className="med-regimen-name">{med.name}</strong>
                            <span className="med-freq-badge is-past">
                              {t({ id: 'medication.badge.stopped', message: 'Past' })}
                            </span>
                          </div>
                          <div className="med-slot-chips">{renderScheduleChips(med)}</div>
                          <div className="med-regimen-meta">
                            {`${med.startDate || ''} – ${med.endDate || ''}`}
                          </div>
                          {med.changeReason && <div className="med-regimen-meta">{med.changeReason}</div>}
                        </div>
                      </div>
                      <div className="med-regimen-actions">
                        <button type="button" className="med-mini-btn danger" onClick={() => handleRequestDelete(med)}>
                          {t({ id: 'medication.action.delete', message: 'Delete' })}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {dialogState && (
        <MedicationFormDialog
          mode={dialogState.mode}
          initial={dialogState.med ?? null}
          onCancel={() => setDialogState(null)}
          onSubmit={handleFormSubmit}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          id="deleteMedicationConfirm"
          title={t({ id: 'medication.delete.title', message: 'Delete medication?' })}
          prompt={
            deleteTarget.hasRecords
              ? t({
                id: 'medication.delete.usedWarning',
                message: 'This medication has already been used in past medication records. Deleting it may affect past missed-dose tracking on your calendar. We recommend using "Adjust dose" or "Stop" instead. Existing diary entries will still keep their recorded medicine details.',
              })
              : t({
                id: 'medication.delete.prompt',
                message: 'Remove this medication from your profile? Existing diary entries will still keep their recorded history.',
              })
          }
          cancelLabel={t({ id: 'diary.entry.deleteCancel', message: 'Cancel' })}
          confirmLabel={t({ id: 'diary.entry.deleteConfirm', message: 'Delete' })}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
}
