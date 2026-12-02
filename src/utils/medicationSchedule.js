// Pure medication schedule & calendar-dot derivation helpers (PLAN18 M25).
// Used by MedicationEventPage to derive daily dose slots from Profile
// medications, and ready for the future Daily Records calendar view.
export const SLOT_ORDER = ['morning', 'noon', 'evening', 'bedtime'];

export const SLOT_DEFAULT_TIMES = {
  morning: '08:00',
  noon: '13:00',
  evening: '20:00',
  bedtime: '22:30',
};

export const FREQUENCY_DEFAULT_SLOTS = {
  QD: ['morning'],
  BID: ['morning', 'evening'],
  TID: ['morning', 'noon', 'evening'],
  QID: ['morning', 'noon', 'evening', 'bedtime'],
};

export function defaultSlotForHour(hour, availableSlots) {
  const preferred = hour < 11 ? 'morning' : hour < 16 ? 'noon' : hour < 21 ? 'evening' : 'bedtime';
  if (availableSlots.includes(preferred)) return preferred;
  return availableSlots[0] ?? 'morning';
}

export function deriveDailySlotsForDate(medications, dateStr) {
  const bySlot = new Map();
  for (const med of medications ?? []) {
    if (med.scheduleType !== 'scheduled') continue;
    if (med.startDate && dateStr < med.startDate) continue;
    if (med.endDate && dateStr > med.endDate) continue;
    for (const s of med.slots ?? []) {
      if (!SLOT_ORDER.includes(s.slot)) continue;
      if (!bySlot.has(s.slot)) bySlot.set(s.slot, []);
      bySlot.get(s.slot).push({
        medicationId: med.id,
        name: med.name,
        photoId: med.photoId ?? null,
        icon: med.icon ?? null,
        iconColor: med.iconColor ?? null,
        dose: s.dose ?? '',
        unit: med.unit ?? 'mg',
        time: s.time || SLOT_DEFAULT_TIMES[s.slot],
      });
    }
  }
  return SLOT_ORDER
    .filter((slot) => bySlot.has(slot))
    .map((slot) => ({
      slot,
      defaultTime: bySlot.get(slot)[0]?.time || SLOT_DEFAULT_TIMES[slot],
      meds: bySlot.get(slot),
    }));
}

function entryDotState(entry) {
  const items = entry?.data?.items ?? [];
  const anyLate = entry?.data?.status === 'late' || items.some((item) => item.status === 'late');
  return anyLate ? 'late' : 'taken';
}

// Gap-aware 4-state dot derivation for a calendar date:
// - 'taken'  (green):  all scheduled meds in the slot logged on time (or standalone entry taken)
// - 'late'   (orange): all scheduled meds in the slot logged with >=1 late (or standalone entry late)
// - 'missed' (yellow): partial slot OR unlogged past-due slot on an active day
// - ''       (grey):   upcoming/pending slot today, or inactive day (zero logs)
// Future dates return []. Standalone (ad-hoc/PRN) entries and orphaned scheduled
// entries (whose Profile medication was later deleted) still emit 'taken'/'late'
// dots so past calendar history is never lost.
export function computeDayMedicationDots(medications, medEntriesForDate, dateStr, { nowDate } = {}) {
  const today = nowDate || new Date().toISOString().slice(0, 10);
  if (dateStr > today) return [];

  const derivedSlots = deriveDailySlotsForDate(medications, dateStr);
  const derivedSlotSet = new Set(derivedSlots.map((s) => s.slot));

  // Partition medication entries for this date into:
  // 1) matched scheduled slots (latest updatedAt wins per slot)
  // 2) orphaned scheduled slots whose Profile med was deleted (deduped per slot)
  // 3) standalone ad-hoc / PRN entries
  const latestBySlot = new Map();
  const orphanedBySlot = new Map();
  const standalone = [];

  for (const entry of medEntriesForDate ?? []) {
    if (entry.type !== 'medication') continue;
    const d = entry.data;
    if (!d) continue;
    const entryDate = d.date || (typeof entry.time === 'string' ? entry.time.slice(0, 10) : '');
    if (entryDate !== dateStr) continue;

    if (d.mode === 'scheduled' && d.slot) {
      const targetMap = derivedSlotSet.has(d.slot) ? latestBySlot : orphanedBySlot;
      const prev = targetMap.get(d.slot);
      if (!prev || (entry.updatedAt || '') >= (prev.updatedAt || '')) {
        targetMap.set(d.slot, entry);
      }
    } else {
      standalone.push(entry);
    }
  }

  let scheduledDots = [];
  if (derivedSlots.length > 0) {
    if (latestBySlot.size === 0) {
      // Gap-aware: if no scheduled slot was logged on this day, leave all
      // scheduled slots as unrecorded ('') instead of painting a wall of yellow.
      scheduledDots = derivedSlots.map(() => '');
    } else {
      const slotIndex = (slot) => derivedSlots.findIndex((s) => s.slot === slot);
      const highestLoggedIdx = Math.max(...Array.from(latestBySlot.keys()).map(slotIndex));
      const isPastDay = dateStr < today;

      scheduledDots = derivedSlots.map((slotDesc, idx) => {
        const entry = latestBySlot.get(slotDesc.slot);
        if (!entry) {
          // Unlogged slot on an active day: missed if the day has passed OR a later
          // slot on the same day was already logged; otherwise still pending today.
          return isPastDay || idx < highestLoggedIdx ? 'missed' : '';
        }

        const loggedItems = entry.data.items ?? [];
        const loggedById = new Map(loggedItems.map((item) => [item.medicationId, item]));
        const allPresent = slotDesc.meds.every((m) => {
          const found = loggedById.get(m.medicationId);
          return found && (found.status === 'taken' || found.status === 'late');
        });

        if (!allPresent) return 'missed';

        const anyLate = entry.data.status === 'late'
          || slotDesc.meds.some((m) => loggedById.get(m.medicationId)?.status === 'late');
        return anyLate ? 'late' : 'taken';
      });
    }
  }

  const orphanedDots = SLOT_ORDER
    .filter((slot) => orphanedBySlot.has(slot))
    .map((slot) => entryDotState(orphanedBySlot.get(slot)));

  const standaloneDots = standalone
    .slice()
    .sort((a, b) => (a.time || '').localeCompare(b.time || '') || (a.createdAt || '').localeCompare(b.createdAt || ''))
    .map((entry) => entryDotState(entry));

  return [...scheduledDots, ...orphanedDots, ...standaloneDots];
}
