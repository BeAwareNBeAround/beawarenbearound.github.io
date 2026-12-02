import { useEffect, useMemo, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import ConfirmDialog from '../components/diary/ConfirmDialog';
import MedicationPhoto from '../components/diary/MedicationPhoto';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useEditingEntry } from '../hooks/useEditingEntry';
import { useUnsavedChanges } from '../hooks/useUnsavedGuard';
import { addEntry, updateEntry } from '../services/diaryEntries';
import { listMedications } from '../services/medications';
import {
  MEDICATION_UNITS,
  doseSuggestionsForUnit,
  formatMedicationDose,
  medicationUnitLabel,
} from '../utils/medicationDisplay';
import { defaultSlotForHour, deriveDailySlotsForDate } from '../utils/medicationSchedule';
import { localNowValue } from '../utils/localNowValue';
import { markEntrySaved } from '../utils/entrySavedNotice';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/event-log.css';
import '../styles/medication-event.css';

function slotLabel(slot) {
  switch (slot) {
    case 'morning': return t({ id: 'medication.slot.morning', message: 'Morning' });
    case 'noon': return t({ id: 'medication.slot.noon', message: 'Noon' });
    case 'evening': return t({ id: 'medication.slot.evening', message: 'Evening' });
    case 'bedtime': return t({ id: 'medication.slot.bedtime', message: 'Bedtime' });
    default: return slot;
  }
}

function createEmptyItem(overrides = {}) {
  return {
    key: crypto.randomUUID(),
    medicationId: null,
    photoId: null,
    icon: null,
    iconColor: null,
    name: '',
    dose: '',
    unit: 'mg',
    ...overrides,
  };
}

function hydrateItemsFromEntry(entryItems) {
  if (!Array.isArray(entryItems) || entryItems.length === 0) {
    return [createEmptyItem()];
  }
  return entryItems.map((item) => createEmptyItem({
    medicationId: item.medicationId ?? null,
    photoId: item.photoId ?? null,
    icon: item.icon ?? null,
    iconColor: item.iconColor ?? null,
    name: item.name ?? '',
    dose: item.dose ?? '',
    unit: item.unit ?? 'mg',
  }));
}

export default function MedicationEventPage() {
  const { i18n } = useLingui();
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-event-log');

  const initialNow = useMemo(() => localNowValue(), []);
  const [meds, setMeds] = useState([]);
  const [medsLoaded, setMedsLoaded] = useState(false);

  const [mode, setMode] = useState(null); // 'scheduled' | 'prn' | 'adhoc' (null = auto)
  const [doseDate, setDoseDate] = useState(() => initialNow.slice(0, 10));
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [status, setStatus] = useState('taken'); // 'taken' | 'late'
  const [uncheckedIds, setUncheckedIds] = useState([]);

  // Multi-medicine editable rows (used for ad-hoc, PRN, and decoupled edit fallback)
  const [customItems, setCustomItems] = useState(() => [createEmptyItem()]);

  const [eventTime, setEventTime] = useState(initialNow);
  const [notes, setNotes] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [saveCount, setSaveCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);

  const { requestNavigation } = useUnsavedChanges(isDirty);

  // Load baseline medications from IndexedDB.
  useEffect(() => {
    let cancelled = false;
    listMedications()
      .then((items) => {
        if (!cancelled) {
          setMeds(items);
          setMedsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setMedsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Edit mode (?edit=<id>): seed form fields strictly from the stored entry snapshot.
  const { entry: editingEntry, settled: editSettled } = useEditingEntry((found) => {
    setEventTime(found.time);
    setMode(found.data.mode || 'adhoc');
    setDoseDate(found.data.date || found.time.slice(0, 10));
    setSelectedSlot(found.data.slot ?? null);
    setStatus(found.data.status === 'late' ? 'late' : 'taken');
    setNotes(found.data.notes ?? '');
    setCustomItems(hydrateItemsFromEntry(found.data.items));
  });

  useEffect(() => {
    if (!saveCount) return undefined;
    const timer = setTimeout(() => setSaveCount(0), 2000);
    return () => clearTimeout(timer);
  }, [saveCount]);

  useEffect(() => {
    if (!errorCount) return undefined;
    const timer = setTimeout(() => setErrorCount(0), 2000);
    return () => clearTimeout(timer);
  }, [errorCount]);

  const derivedSlots = useMemo(() => deriveDailySlotsForDate(meds, doseDate), [meds, doseDate]);
  const activePrnMeds = useMemo(() => meds.filter((m) => m.status === 'active' && m.scheduleType === 'prn'), [meds]);
  const hasScheduled = derivedSlots.length > 0;

  const effectiveMode = mode ?? (hasScheduled ? 'scheduled' : 'adhoc');
  const effectiveSlot = useMemo(() => {
    if (!hasScheduled) return null;
    if (selectedSlot && derivedSlots.some((s) => s.slot === selectedSlot)) return selectedSlot;
    const hour = Number(eventTime.slice(11, 13)) || new Date().getHours();
    return defaultSlotForHour(hour, derivedSlots.map((s) => s.slot));
  }, [hasScheduled, selectedSlot, derivedSlots, eventTime]);

  const activeSlotDesc = derivedSlots.find((s) => s.slot === effectiveSlot) ?? null;

  // When editing a past scheduled entry, verify whether all saved items still
  // match the live Profile slot unchanged. If any linked Profile medication
  // was deleted or edited, fall back to the decoupled editable name+dose+unit
  // item list hydrated from the entry snapshot so past records are never altered.
  const scheduledEditMatchesLiveProfile = useMemo(() => {
    if (!editingEntry || editingEntry.data.mode !== 'scheduled') return false;
    if (!activeSlotDesc || activeSlotDesc.slot !== editingEntry.data.slot) return false;
    const savedItems = editingEntry.data.items ?? [];
    if (savedItems.length === 0) return false;
    const liveById = new Map(activeSlotDesc.meds.map((m) => [m.medicationId, m]));
    return savedItems.every((item) => {
      const live = liveById.get(item.medicationId);
      return Boolean(
        live
        && live.name === item.name
        && (live.dose ?? '') === (item.dose ?? '')
        && (live.unit ?? 'mg') === (item.unit ?? 'mg'),
      );
    });
  }, [editingEntry, activeSlotDesc]);

  const showScheduledCheckList = effectiveMode === 'scheduled'
    && Boolean(activeSlotDesc)
    && (!editingEntry || scheduledEditMatchesLiveProfile);

  // In edit mode for an intact scheduled entry, determine which meds in the slot were unchecked.
  const effectiveUncheckedIds = useMemo(() => {
    if (isDirty || !editingEntry || !showScheduledCheckList || !activeSlotDesc) {
      return uncheckedIds;
    }
    const loggedIds = new Set((editingEntry.data.items ?? []).map((i) => i.medicationId));
    return activeSlotDesc.meds.filter((m) => !loggedIds.has(m.medicationId)).map((m) => m.medicationId);
  }, [isDirty, editingEntry, showScheduledCheckList, activeSlotDesc, uncheckedIds]);

  const ready = medsLoaded && editSettled;

  function toggleMedChecked(medId, checked) {
    setIsDirty(true);
    setUncheckedIds((prev) => {
      const base = isDirty ? prev : effectiveUncheckedIds;
      if (checked) return base.filter((id) => id !== medId);
      return base.includes(medId) ? base : [...base, medId];
    });
  }

  function updateCustomItem(key, patch) {
    setIsDirty(true);
    setCustomItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addCustomItemRow() {
    setIsDirty(true);
    setCustomItems((prev) => [...prev, createEmptyItem()]);
  }

  function removeCustomItemRow(key) {
    setIsDirty(true);
    setCustomItems((prev) => {
      const next = prev.filter((item) => item.key !== key);
      return next.length > 0 ? next : [createEmptyItem()];
    });
  }

  function handleSelectPrnMed(med) {
    setIsDirty(true);
    setCustomItems((prev) => {
      const filled = {
        medicationId: med.id,
        photoId: med.photoId ?? null,
        icon: med.icon ?? null,
        iconColor: med.iconColor ?? null,
        name: med.name,
        dose: med.prnDose ?? '',
        unit: med.unit ?? 'mg',
      };
      // Reuse the first blank row if present; otherwise append a new row.
      const emptyIdx = prev.findIndex((item) => !item.name.trim());
      if (emptyIdx !== -1) {
        return prev.map((item, idx) => (idx === emptyIdx ? { ...item, ...filled } : item));
      }
      return [...prev, createEmptyItem(filled)];
    });
  }

  async function handleSave() {
    let data;
    if (showScheduledCheckList && activeSlotDesc) {
      const checkedItems = activeSlotDesc.meds
        .filter((m) => !effectiveUncheckedIds.includes(m.medicationId))
        .map((m) => ({
          medicationId: m.medicationId,
          photoId: m.photoId ?? null,
          icon: m.icon ?? null,
          iconColor: m.iconColor ?? null,
          name: m.name,
          dose: m.dose,
          unit: m.unit,
          status,
        }));
      if (checkedItems.length === 0) return;
      data = {
        mode: 'scheduled',
        date: doseDate,
        slot: activeSlotDesc.slot,
        status,
        items: checkedItems,
        notes,
      };
    } else {
      const validItems = customItems
        .map((item) => ({
          medicationId: item.medicationId ?? null,
          photoId: item.photoId ?? null,
          icon: item.icon ?? null,
          iconColor: item.iconColor ?? null,
          name: item.name.trim(),
          dose: item.dose.trim(),
          unit: item.unit || 'mg',
          status,
        }))
        .filter((item) => item.name.length > 0);
      if (validItems.length === 0) return;

      const preservedScheduled = editingEntry && editingEntry.data.mode === 'scheduled';
      data = {
        mode: preservedScheduled ? 'scheduled' : (effectiveMode === 'prn' ? 'prn' : 'adhoc'),
        date: preservedScheduled ? doseDate : eventTime.slice(0, 10),
        slot: preservedScheduled ? (selectedSlot ?? editingEntry.data.slot ?? null) : null,
        status,
        items: validItems,
        notes,
      };
    }

    try {
      if (editingEntry) {
        await updateEntry(editingEntry.id, { time: eventTime, data });
        setIsDirty(false);
        if (location.state?.fromDetail) {
          markEntrySaved(editingEntry.id);
          navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
        } else {
          navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true, state: { saved: true } });
        }
        return;
      }
      await addEntry({ type: 'medication', time: eventTime, data });
      setIsDirty(false);
      setSaveCount((c) => c + 1);
    } catch {
      setErrorCount((c) => c + 1);
    }
  }

  function leaveToMenu() {
    setLeaveConfirmOpen(false);
    if (editingEntry) {
      if (location.state?.fromDetail) {
        navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
        return;
      }
      navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true });
      return;
    }
    navigateWithViewTransition(navigate, '/diary/event', 'vt-slide-out-right');
  }

  function handleBack() {
    if (isDirty) {
      setLeaveConfirmOpen(true);
      return;
    }
    leaveToMenu();
  }

  const anyUnchecked = showScheduledCheckList
    && activeSlotDesc
    && effectiveUncheckedIds.some((id) => activeSlotDesc.meds.some((m) => m.medicationId === id));

  const isOrphanedScheduledEdit = Boolean(
    editingEntry && editingEntry.data.mode === 'scheduled' && !scheduledEditMatchesLiveProfile,
  );

  return (
    <SubViewLayout
      title={t({ id: 'diary.meds', message: 'Medication record' })}
      onBack={handleBack}
      action={ready ? (
        <button type="button" className="subview-action-btn save-btn" onClick={handleSave}>
          {t({ id: 'diary.eventLog.save', message: 'Save' })}
        </button>
      ) : null}
    >
      {ready && (
        <>
          {!hasScheduled && !editingEntry && (
            <div className="med-zero-banner">
              <strong>{t({ id: 'medication.log.noBaselineTitle', message: 'No baseline medications set up yet' })}</strong>
              <p>{t({ id: 'medication.log.noBaselineDesc', message: 'You can log this dose right away, or set up your regular medications and photos in your Medical Profile for one-tap check-ins.' })}</p>
              <button
                type="button"
                className="med-zero-btn"
                onClick={() => requestNavigation(() => navigateWithViewTransition(
                  navigate,
                  '/diary/profile',
                  'vt-slide-in-right',
                  { state: { openSection: 'meds', highlightSection: 'meds' } },
                ))}
              >
                {t({ id: 'medication.log.setupProfile', message: 'Set up baseline medications ➔' })}
              </button>
            </div>
          )}

          {hasScheduled && !isOrphanedScheduledEdit && (
            <div className="form-section" style={{ marginTop: 0, borderTop: 'none' }}>
              <div className="med-mode-tabs">
                <button
                  type="button"
                  className={effectiveMode === 'scheduled' ? 'med-mode-btn active' : 'med-mode-btn'}
                  aria-pressed={effectiveMode === 'scheduled'}
                  onClick={() => {
                    setMode('scheduled');
                    setIsDirty(true);
                  }}
                >
                  {t({ id: 'medication.log.modeScheduled', message: 'Scheduled dose' })}
                </button>
                <button
                  type="button"
                  className={effectiveMode !== 'scheduled' ? 'med-mode-btn active' : 'med-mode-btn'}
                  aria-pressed={effectiveMode !== 'scheduled'}
                  onClick={() => {
                    setMode('prn');
                    setIsDirty(true);
                  }}
                >
                  {t({ id: 'medication.log.modePrn', message: 'Rescue / Extra' })}
                </button>
              </div>
            </div>
          )}

          {showScheduledCheckList && activeSlotDesc ? (
            <>
              <div className="form-section">
                <label className="section-header" htmlFor="med-dose-date">
                  {t({ id: 'medication.log.dateAndSlot', message: 'Date and time slot' })}
                </label>
                <input
                  id="med-dose-date"
                  type="date"
                  className="datetime-picker"
                  value={doseDate}
                  onChange={(e) => {
                    setDoseDate(e.target.value);
                    setIsDirty(true);
                  }}
                />
                <div className="med-slot-grid">
                  {derivedSlots.map((s) => (
                    <button
                      key={s.slot}
                      type="button"
                      className={s.slot === effectiveSlot ? 'med-slot-card active' : 'med-slot-card'}
                      aria-pressed={s.slot === effectiveSlot}
                      onClick={() => {
                        setSelectedSlot(s.slot);
                        setUncheckedIds([]);
                        setIsDirty(true);
                      }}
                    >
                      <strong>{slotLabel(s.slot)}</strong>
                      <span>
                        {t({ id: 'medication.log.slotCount', message: `${s.meds.length} med(s) · ${s.defaultTime}` })}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-section">
                <div className="section-header">
                  {t({ id: 'medication.log.intakeStatus', message: 'Intake status' })}
                </div>
                <div className="med-status-grid">
                  <button
                    type="button"
                    className={`med-status-btn${status === 'taken' ? ' active-taken' : ''}`}
                    aria-pressed={status === 'taken'}
                    onClick={() => {
                      setStatus('taken');
                      setIsDirty(true);
                    }}
                  >
                    <span aria-hidden="true">🟢</span>
                    {t({ id: 'medication.status.taken', message: 'Taken on time' })}
                  </button>
                  <button
                    type="button"
                    className={`med-status-btn${status === 'late' ? ' active-late' : ''}`}
                    aria-pressed={status === 'late'}
                    onClick={() => {
                      setStatus('late');
                      setIsDirty(true);
                    }}
                  >
                    <span aria-hidden="true">🟠</span>
                    {t({ id: 'medication.status.late', message: 'Taken late' })}
                  </button>
                </div>

                <div className="med-items-heading">
                  {t({ id: 'medication.log.slotMeds', message: 'Medications taken (tap photo to zoom)' })}
                </div>
                <div className="med-check-list">
                  {activeSlotDesc.meds.map((med) => {
                    const checked = !effectiveUncheckedIds.includes(med.medicationId);
                    return (
                      <div key={med.medicationId} className={`med-check-row${checked ? '' : ' unchecked'}`}>
                        <input
                          type="checkbox"
                          className="med-check-input"
                          aria-label={med.name}
                          checked={checked}
                          onChange={(e) => toggleMedChecked(med.medicationId, e.target.checked)}
                        />
                        <MedicationPhoto photoId={med.photoId} icon={med.icon} iconColor={med.iconColor} alt={med.name} size="sm" />
                        <div className="med-check-info">
                          <strong>{med.name}</strong>
                          <span>{formatMedicationDose(med.dose, med.unit) || medicationUnitLabel(med.unit)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {anyUnchecked && (
                  <p className="med-partial-note">
                    {t({ id: 'medication.log.partialNote', message: 'Some medications in this slot are unchecked — this slot will be marked as incomplete (yellow) until the remaining dose is logged.' })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="form-section">
              <div className="section-header">
                {isOrphanedScheduledEdit
                  ? t({ id: 'medication.log.recordedMedsTitle', message: 'Recorded medications' })
                  : effectiveMode === 'prn'
                    ? t({ id: 'medication.log.prnTitle', message: 'Rescue / extra medication' })
                    : t({ id: 'medication.log.quickTitle', message: 'Quick medication entry' })}
              </div>

              {!isOrphanedScheduledEdit && activePrnMeds.length > 0 && (
                <div className="med-prn-picks">
                  {activePrnMeds.map((med) => {
                    const isSelected = customItems.some((item) => item.medicationId === med.id);
                    return (
                      <button
                        key={med.id}
                        type="button"
                        className={`med-prn-card${isSelected ? ' active' : ''}`}
                        onClick={() => handleSelectPrnMed(med)}
                      >
                        <MedicationPhoto photoId={med.photoId} icon={med.icon} iconColor={med.iconColor} alt={med.name} size="sm" />
                        <div className="med-check-info">
                          <strong>{med.name}</strong>
                          <span>{formatMedicationDose(med.prnDose, med.unit) || medicationUnitLabel(med.unit)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="med-custom-list">
                {customItems.map((item, idx) => {
                  const suggestions = doseSuggestionsForUnit(item.unit, i18n.locale);
                  const nameId = idx === 0 ? 'med-custom-name' : `med-custom-name-${idx}`;
                  const doseId = idx === 0 ? 'med-custom-dose' : `med-custom-dose-${idx}`;
                  const unitId = idx === 0 ? 'med-custom-unit' : `med-custom-unit-${idx}`;
                  return (
                    <div key={item.key} className="med-custom-card">
                      {customItems.length > 1 && (
                        <div className="med-custom-card-head">
                          <span className="med-custom-card-num">
                            {t({ id: 'medication.log.itemNumber', message: `Medication ${idx + 1}` })}
                          </span>
                          <button
                            type="button"
                            className="med-custom-remove-btn"
                            aria-label={t({ id: 'medication.log.removeItem', message: `Remove medication ${idx + 1}` })}
                            onClick={() => removeCustomItemRow(item.key)}
                          >
                            ×
                          </button>
                        </div>
                      )}

                      <div className="med-field-stack">
                        <label className="med-field-label" htmlFor={nameId}>
                          {t({ id: 'medication.field.name', message: 'Medication name' })}
                        </label>
                        <input
                          id={nameId}
                          type="text"
                          className="form-control"
                          value={item.name}
                          placeholder={t({ id: 'medication.field.namePlaceholder', message: 'Search library or enter name / appearance...' })}
                          onChange={(e) => updateCustomItem(item.key, { name: e.target.value, medicationId: null })}
                        />
                      </div>

                      <div className="med-dose-row">
                        <div className="med-field-stack" style={{ flex: 1 }}>
                          <label className="med-field-label" htmlFor={doseId}>
                            {t({ id: 'medication.log.doseLabel', message: 'Dose' })}
                          </label>
                          <input
                            id={doseId}
                            type="text"
                            className="form-control"
                            value={item.dose}
                            placeholder={t({ id: 'medication.field.dosePlaceholder', message: 'e.g. 500' })}
                            onChange={(e) => updateCustomItem(item.key, { dose: e.target.value })}
                          />
                        </div>
                        <div className="med-field-stack" style={{ width: '96px' }}>
                          <label className="med-field-label" htmlFor={unitId}>
                            {t({ id: 'medication.field.unit', message: 'Unit' })}
                          </label>
                          <select
                            id={unitId}
                            className="form-control"
                            value={item.unit}
                            onChange={(e) => updateCustomItem(item.key, { unit: e.target.value })}
                          >
                            {MEDICATION_UNITS.map((u) => (
                              <option key={u} value={u}>{medicationUnitLabel(u)}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="med-custom-suggestions">
                        {suggestions.map((val) => (
                          <button
                            key={val}
                            type="button"
                            className={`med-custom-chip${item.dose === val ? ' active' : ''}`}
                            onClick={() => updateCustomItem(item.key, { dose: val })}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button type="button" className="med-add-item-btn" onClick={addCustomItemRow}>
                {t({ id: 'medication.log.addAnother', message: '+ Add medication' })}
              </button>

              <div className="med-status-grid" style={{ marginTop: '12px' }}>
                <button
                  type="button"
                  className={`med-status-btn${status === 'taken' ? ' active-taken' : ''}`}
                  aria-pressed={status === 'taken'}
                  onClick={() => {
                    setStatus('taken');
                    setIsDirty(true);
                  }}
                >
                  <span aria-hidden="true">🟢</span>
                  {t({ id: 'medication.status.taken', message: 'Taken on time' })}
                </button>
                <button
                  type="button"
                  className={`med-status-btn${status === 'late' ? ' active-late' : ''}`}
                  aria-pressed={status === 'late'}
                  onClick={() => {
                    setStatus('late');
                    setIsDirty(true);
                  }}
                >
                  <span aria-hidden="true">🟠</span>
                  {t({ id: 'medication.status.late', message: 'Taken late' })}
                </button>
              </div>
            </div>
          )}

          <div className="form-section">
            <label className="section-header" htmlFor="med-event-time">
              {t({ id: 'diary.recordTime', message: 'Record time' })}
            </label>
            <input
              id="med-event-time"
              type="datetime-local"
              className="datetime-picker"
              value={eventTime}
              onChange={(e) => {
                setEventTime(e.target.value);
                setIsDirty(true);
              }}
            />
          </div>

          <div className="form-section" style={{ marginBottom: '24px' }}>
            <label className="section-header" htmlFor="med-notes">
              {t({ id: 'medication.log.notes', message: 'Notes (optional)' })}
            </label>
            <textarea
              id="med-notes"
              className="textarea-box"
              value={notes}
              placeholder={t({ id: 'medication.log.notesPlaceholder', message: 'For example: taken after meal, or delayed while travelling...' })}
              onChange={(e) => {
                setNotes(e.target.value);
                setIsDirty(true);
              }}
            />
          </div>
        </>
      )}

      {leaveConfirmOpen && (
        <ConfirmDialog
          id="leaveConfirmModal"
          title={t({ id: 'diary.eventLog.unsavedTitle', message: 'Unsaved changes' })}
          prompt={t({ id: 'diary.eventLog.unsavedPrompt', message: 'Are you sure you want to leave without saving?' })}
          cancelLabel={t({ id: 'diary.eventLog.stay', message: 'Stay' })}
          confirmLabel={t({ id: 'diary.eventLog.leave', message: 'Leave' })}
          onCancel={() => setLeaveConfirmOpen(false)}
          onConfirm={leaveToMenu}
        />
      )}
      {saveCount > 0 && <div role="status" className="event-log-toast">{t({ id: 'diary.eventLog.saved', message: 'Entry saved!' })}</div>}
      {errorCount > 0 && <div role="status" className="event-log-toast">{t({ id: 'diary.eventLog.saveError', message: 'Could not save the record. Storage is unavailable on this device.' })}</div>}
    </SubViewLayout>
  );
}
