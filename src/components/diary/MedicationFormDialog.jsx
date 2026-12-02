import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { formatLibraryDisplayName, searchMedicationLibrary } from '../../data/medicationLibrary';
import { compressImageFile, getMedicationPhoto, saveMedicationPhoto } from '../../services/medicationPhotos';
import {
  DEFAULT_MEDICATION_ICON,
  DEFAULT_MEDICATION_ICON_COLOR,
  MEDICATION_ICON_COLORS,
  MEDICATION_ICON_TYPES,
  MEDICATION_UNITS,
  doseSuggestionsForUnit,
  medicationColorLabel,
  medicationIconLabel,
  medicationUnitLabel,
} from '../../utils/medicationDisplay';
import { FREQUENCY_DEFAULT_SLOTS, SLOT_DEFAULT_TIMES } from '../../utils/medicationSchedule';
import MedicationIcon from './MedicationIcon';
import './MedicationFormDialog.css';

function slotLabel(slot) {
  switch (slot) {
    case 'morning': return t({ id: 'medication.slot.morning', message: 'Morning' });
    case 'noon': return t({ id: 'medication.slot.noon', message: 'Noon' });
    case 'evening': return t({ id: 'medication.slot.evening', message: 'Evening' });
    case 'bedtime': return t({ id: 'medication.slot.bedtime', message: 'Bedtime' });
    default: return slot;
  }
}

function buildSlotsForFrequency(frequency, existingSlots = [], defaultDose = '') {
  const keys = FREQUENCY_DEFAULT_SLOTS[frequency] ?? ['morning'];
  const bySlot = new Map(existingSlots.map((s) => [s.slot, s]));
  const fallbackDose = defaultDose || existingSlots[0]?.dose || '';
  return keys.map((slot) => ({
    slot,
    dose: bySlot.get(slot)?.dose ?? fallbackDose,
    time: bySlot.get(slot)?.time ?? SLOT_DEFAULT_TIMES[slot],
  }));
}

export default function MedicationFormDialog({ mode = 'add', initial = null, onCancel, onSubmit }) {
  const { i18n } = useLingui();
  const dialogRef = useRef(null);
  const todayStr = new Date().toISOString().slice(0, 10);

  const [name, setName] = useState(initial?.name ?? '');
  const [drugId, setDrugId] = useState(initial?.drugId ?? null);
  const [icon, setIcon] = useState(initial?.icon ?? DEFAULT_MEDICATION_ICON);
  const [iconColor, setIconColor] = useState(initial?.iconColor ?? DEFAULT_MEDICATION_ICON_COLOR);
  const [scheduleType, setScheduleType] = useState(initial?.scheduleType ?? 'scheduled');
  const [frequency, setFrequency] = useState(initial?.frequency && initial.frequency !== 'PRN' ? initial.frequency : 'BID');
  const [defaultDose, setDefaultDose] = useState(initial?.defaultDose ?? initial?.slots?.[0]?.dose ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? 'mg');
  const [slots, setSlots] = useState(() =>
    initial?.slots?.length
      ? initial.slots.map((s) => ({ ...s }))
      : buildSlotsForFrequency('BID'),
  );
  const [prnDose, setPrnDose] = useState(initial?.prnDose ?? '');
  const [startDate, setStartDate] = useState(mode === 'adjust' ? todayStr : (initial?.startDate ?? todayStr));
  const [changeType, setChangeType] = useState(mode === 'adjust' ? 'increased' : (initial?.changeType ?? 'initial'));
  const [changeReason, setChangeReason] = useState(mode === 'adjust' ? '' : (initial?.changeReason ?? ''));
  const [photoId, setPhotoId] = useState(initial?.photoId ?? null);
  const [pendingBlob, setPendingBlob] = useState(null);
  const [savedPhoto, setSavedPhoto] = useState({ id: null, url: null });
  const [showSuggestions, setShowSuggestions] = useState(mode === 'add');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const pendingUrl = useMemo(() => {
    if (!pendingBlob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
    return URL.createObjectURL(pendingBlob);
  }, [pendingBlob]);

  useEffect(() => () => {
    if (pendingUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(pendingUrl);
    }
  }, [pendingUrl]);

  // Load existing photo preview when editing or adjusting.
  useEffect(() => {
    if (!photoId || pendingBlob) return undefined;
    let cancelled = false;
    let url = null;
    getMedicationPhoto(photoId)
      .then((rec) => {
        if (cancelled || !rec?.blob) return;
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          url = URL.createObjectURL(rec.blob);
          setSavedPhoto({ id: photoId, url });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    };
  }, [photoId, pendingBlob]);

  const previewUrl = pendingUrl || (photoId && savedPhoto.id === photoId ? savedPhoto.url : null);

  const matches = searchMedicationLibrary(name).slice(0, 6);

  function handleSelectLibraryItem(item) {
    setDrugId(item.id);
    setName(formatLibraryDisplayName(item, i18n.locale));
    setUnit(item.defaultUnit || 'mg');
    if (item.category === 'rescue') {
      setScheduleType('prn');
    }
    setShowSuggestions(false);
  }

  function handleFrequencyChange(nextFreq) {
    setFrequency(nextFreq);
    setSlots((prev) => buildSlotsForFrequency(nextFreq, prev, defaultDose));
  }

  function handleDefaultDoseChange(nextValue) {
    const prevDefault = defaultDose;
    setDefaultDose(nextValue);
    setSlots((prev) =>
      prev.map((s) => (!s.dose || s.dose === prevDefault ? { ...s, dose: nextValue } : s)),
    );
  }

  function updateSlotField(slotKey, field, value) {
    setSlots((prev) => prev.map((s) => (s.slot === slotKey ? { ...s, [field]: value } : s)));
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const compressed = await compressImageFile(file);
    setPendingBlob(compressed);
  }

  function handleRemovePhoto() {
    setPendingBlob(null);
    setPhotoId(null);
  }

  const doseSuggestions = doseSuggestionsForUnit(unit, i18n.locale);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    try {
      let finalPhotoId = photoId;
      if (pendingBlob) {
        const saved = await saveMedicationPhoto(pendingBlob);
        finalPhotoId = saved.id;
      }
      await onSubmit({
        drugId,
        name: trimmedName,
        photoId: finalPhotoId,
        icon,
        iconColor,
        defaultDose: defaultDose.trim(),
        unit,
        scheduleType,
        frequency: scheduleType === 'prn' ? 'PRN' : frequency,
        slots: scheduleType === 'prn' ? [] : slots,
        prnDose: scheduleType === 'prn' ? prnDose.trim() : '',
        startDate,
        changeType,
        changeReason: changeReason.trim(),
      });
    } finally {
      setSaving(false);
    }
  }

  const title = mode === 'adjust'
    ? t({ id: 'medication.dialog.adjustTitle', message: 'Adjust medication dose' })
    : mode === 'edit'
      ? t({ id: 'medication.dialog.editTitle', message: 'Edit medication' })
      : t({ id: 'medication.dialog.addTitle', message: 'Add anti-seizure medication' });

  return (
    <dialog
      ref={dialogRef}
      className="med-form-dialog"
      aria-labelledby="med-form-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onCancel();
      }}
    >
      <form className="med-form-body" onSubmit={handleSubmit}>
        <div className="med-form-header">
          <h2 id="med-form-dialog-title">{title}</h2>
          <button type="button" className="med-form-close" aria-label={t({ id: 'medication.dialog.close', message: 'Close' })} onClick={onCancel}>
            ×
          </button>
        </div>

        <div className="med-form-group">
          <span className="med-form-label">{t({ id: 'medication.photo.label', message: 'Medication photo (optional)' })}</span>
          <div className="med-photo-picker">
            <div className="med-photo-picker-preview">
              {previewUrl ? (
                <img src={previewUrl} alt={name || 'Medication'} />
              ) : (
                <MedicationIcon icon={icon} color={iconColor} size={36} />
              )}
            </div>
            <div className="med-photo-picker-controls">
              <div className="med-photo-picker-btns">
                <label className="med-photo-pick-btn primary">
                  {t({ id: 'medication.photo.camera', message: '📷 Take photo' })}
                  <input type="file" accept="image/*" capture="environment" className="sr-only-input" onChange={handleFileChange} />
                </label>
                <label className="med-photo-pick-btn">
                  {t({ id: 'medication.photo.gallery', message: '🖼️ Gallery' })}
                  <input type="file" accept="image/*" className="sr-only-input" onChange={handleFileChange} />
                </label>
              </div>
              {(previewUrl || photoId) && (
                <button type="button" className="med-photo-remove-btn" onClick={handleRemovePhoto}>
                  {t({ id: 'medication.photo.remove', message: 'Remove photo' })}
                </button>
              )}
              <span className="med-photo-picker-hint">
                {mode === 'adjust'
                  ? t({ id: 'medication.photo.adjustHint', message: 'If the new dose looks different, update the photo. Stored on this device only.' })
                  : t({ id: 'medication.photo.hint', message: 'Take a photo of the pill or box for easy visual matching. Stored on this device only.' })}
              </span>
            </div>
          </div>

          <div className="med-icon-picker-block">
            <span className="med-icon-sublabel">{t({ id: 'medication.icon.label', message: 'Or choose an icon & color' })}</span>
            <div className="med-icon-grid" role="group" aria-label={t({ id: 'medication.icon.groupLabel', message: 'Medication icon' })}>
              {MEDICATION_ICON_TYPES.map((type) => {
                const label = medicationIconLabel(type);
                const selected = icon === type;
                return (
                  <button
                    key={type}
                    type="button"
                    className={`med-icon-choice${selected ? ' active' : ''}`}
                    aria-label={label}
                    aria-pressed={selected}
                    onClick={() => setIcon(type)}
                  >
                    <MedicationIcon icon={type} color={iconColor} size={24} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="med-color-row" role="group" aria-label={t({ id: 'medication.color.groupLabel', message: 'Icon color' })}>
              {MEDICATION_ICON_COLORS.map((c) => {
                const selected = iconColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`med-color-swatch${selected ? ' active' : ''}`}
                    aria-label={medicationColorLabel(c.id)}
                    aria-pressed={selected}
                    style={{ backgroundColor: c.fill, borderColor: c.stroke }}
                    onClick={() => setIconColor(c.id)}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div className="med-form-group">
          <label className="med-form-label" htmlFor="med-name-input">
            {t({ id: 'medication.field.name', message: 'Medication name' })}
          </label>
          <input
            id="med-name-input"
            type="text"
            className="med-form-input"
            value={name}
            required
            placeholder={t({ id: 'medication.field.namePlaceholder', message: 'Search library or enter name / appearance...' })}
            onFocus={() => setShowSuggestions(true)}
            onChange={(e) => {
              setName(e.target.value);
              setDrugId(null);
              setShowSuggestions(true);
            }}
          />
          {showSuggestions && matches.length > 0 && (
            <div className="med-search-list" role="listbox" aria-label={t({ id: 'medication.library.suggestions', message: 'Medication suggestions' })}>
              {matches.map((item) => {
                const label = formatLibraryDisplayName(item, i18n.locale);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="med-search-item"
                    onClick={() => handleSelectLibraryItem(item)}
                  >
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="med-form-group">
          <span className="med-form-label">{t({ id: 'medication.field.scheduleType', message: 'Schedule type' })}</span>
          <div className="med-segmented">
            <button
              type="button"
              className={scheduleType === 'scheduled' ? 'med-seg-btn active' : 'med-seg-btn'}
              aria-pressed={scheduleType === 'scheduled'}
              onClick={() => setScheduleType('scheduled')}
            >
              {t({ id: 'medication.schedule.regular', message: 'Regular daily' })}
            </button>
            <button
              type="button"
              className={scheduleType === 'prn' ? 'med-seg-btn active' : 'med-seg-btn'}
              aria-pressed={scheduleType === 'prn'}
              onClick={() => setScheduleType('prn')}
            >
              {t({ id: 'medication.schedule.prn', message: 'Rescue / PRN' })}
            </button>
          </div>
        </div>

        {scheduleType === 'scheduled' ? (
          <>
            <div className="med-form-group">
              <label className="med-form-label" htmlFor="med-freq-select">
                {t({ id: 'medication.field.frequency', message: 'Frequency' })}
              </label>
              <select
                id="med-freq-select"
                className="med-form-input"
                value={frequency}
                onChange={(e) => handleFrequencyChange(e.target.value)}
              >
                <option value="QD">{t({ id: 'medication.freq.qd', message: 'Once daily (QD)' })}</option>
                <option value="BID">{t({ id: 'medication.freq.bid', message: 'Twice daily (BID)' })}</option>
                <option value="TID">{t({ id: 'medication.freq.tid', message: '3 times daily (TID)' })}</option>
                <option value="QID">{t({ id: 'medication.freq.qid', message: '4 times daily (QID)' })}</option>
              </select>
            </div>

            <div className="med-form-row">
              <div className="med-form-col">
                <label className="med-form-label" htmlFor="med-default-amount">
                  {t({ id: 'medication.field.defaultAmount', message: 'Default amount' })}
                </label>
                <input
                  id="med-default-amount"
                  type="text"
                  className="med-form-input"
                  placeholder={t({ id: 'medication.field.amountPlaceholder', message: 'e.g. 1, 500' })}
                  value={defaultDose}
                  onChange={(e) => handleDefaultDoseChange(e.target.value)}
                />
              </div>
              <div className="med-form-col-unit">
                <label className="med-form-label" htmlFor="med-unit-select">
                  {t({ id: 'medication.field.unit', message: 'Unit' })}
                </label>
                <select
                  id="med-unit-select"
                  className="med-form-input"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                >
                  {MEDICATION_UNITS.map((u) => (
                    <option key={u} value={u}>{medicationUnitLabel(u)}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="med-dose-suggestions" role="group" aria-label={t({ id: 'medication.field.amountSuggestions', message: 'Suggested amounts' })}>
              {doseSuggestions.map((val) => (
                <button
                  key={val}
                  type="button"
                  className={`med-dose-chip${defaultDose === val ? ' active' : ''}`}
                  onClick={() => handleDefaultDoseChange(val)}
                >
                  {val}
                </button>
              ))}
            </div>

            <div className="med-form-group">
              <span className="med-form-label">{t({ id: 'medication.field.slots', message: 'Dose per time slot' })}</span>
              <div className="med-slots-editor">
                {slots.map((s) => (
                  <div key={s.slot} className="med-slot-edit-row">
                    <span className="med-slot-name">{slotLabel(s.slot)}</span>
                    <input
                      type="text"
                      className="med-form-input"
                      aria-label={t({ id: 'medication.field.slotDose', message: `${slotLabel(s.slot)} Dose` })}
                      placeholder={t({ id: 'medication.field.dosePlaceholder', message: 'e.g. 500' })}
                      value={s.dose}
                      onChange={(e) => updateSlotField(s.slot, 'dose', e.target.value)}
                    />
                    <input
                      type="time"
                      className="med-form-input med-slot-time"
                      aria-label={t({ id: 'medication.field.slotTime', message: `${slotLabel(s.slot)} Time` })}
                      value={s.time}
                      onChange={(e) => updateSlotField(s.slot, 'time', e.target.value)}
                    />
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="med-form-row">
              <div className="med-form-col">
                <label className="med-form-label" htmlFor="med-prn-dose">
                  {t({ id: 'medication.field.prnDose', message: 'Typical rescue dose' })}
                </label>
                <input
                  id="med-prn-dose"
                  type="text"
                  className="med-form-input"
                  placeholder={t({ id: 'medication.field.prnDosePlaceholder', message: 'e.g. 10' })}
                  value={prnDose}
                  onChange={(e) => setPrnDose(e.target.value)}
                />
              </div>
              <div className="med-form-col-unit">
                <label className="med-form-label" htmlFor="med-prn-unit">
                  {t({ id: 'medication.field.unit', message: 'Unit' })}
                </label>
                <select id="med-prn-unit" className="med-form-input" value={unit} onChange={(e) => setUnit(e.target.value)}>
                  {MEDICATION_UNITS.map((u) => (
                    <option key={u} value={u}>{medicationUnitLabel(u)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="med-dose-suggestions" role="group" aria-label={t({ id: 'medication.field.amountSuggestions', message: 'Suggested amounts' })}>
              {doseSuggestions.map((val) => (
                <button
                  key={val}
                  type="button"
                  className={`med-dose-chip${prnDose === val ? ' active' : ''}`}
                  onClick={() => setPrnDose(val)}
                >
                  {val}
                </button>
              ))}
            </div>
          </>
        )}

        {mode === 'adjust' && (
          <div className="med-form-group">
            <label className="med-form-label" htmlFor="med-change-type">
              {t({ id: 'medication.field.changeType', message: 'Adjustment type' })}
            </label>
            <select
              id="med-change-type"
              className="med-form-input"
              value={changeType}
              onChange={(e) => setChangeType(e.target.value)}
            >
              <option value="increased">{t({ id: 'medication.change.increased', message: 'Increase dose (↑)' })}</option>
              <option value="decreased">{t({ id: 'medication.change.decreased', message: 'Decrease dose (↓)' })}</option>
            </select>
          </div>
        )}

        <div className="med-form-row">
          <div className="med-form-col">
            <label className="med-form-label" htmlFor="med-start-date">
              {t({ id: 'medication.field.startDate', message: 'Start date' })}
            </label>
            <input
              id="med-start-date"
              type="date"
              className="med-form-input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
        </div>

        <div className="med-form-group">
          <label className="med-form-label" htmlFor="med-reason-input">
            {t({ id: 'medication.field.reason', message: 'Reason / notes (optional)' })}
          </label>
          <input
            id="med-reason-input"
            type="text"
            className="med-form-input"
            placeholder={t({ id: 'medication.field.reasonPlaceholder', message: 'e.g. Clinic review dose adjustment' })}
            value={changeReason}
            onChange={(e) => setChangeReason(e.target.value)}
          />
        </div>

        <div className="med-form-footer">
          <button type="button" className="med-form-cancel" onClick={onCancel}>
            {t({ id: 'medication.dialog.cancel', message: 'Cancel' })}
          </button>
          <button type="submit" className="med-form-submit" disabled={saving || !name.trim()}>
            {t({ id: 'medication.dialog.save', message: 'Save medication' })}
          </button>
        </div>
      </form>
    </dialog>
  );
}
