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

// Gap-aware 4-state dot derivation for a calendar date:
// - 'taken'  (green):  all scheduled meds in the slot logged on time
// - 'late'   (orange): all scheduled meds in the slot logged, >=1 logged as late
// - 'missed' (yellow): partial slot OR unlogged past-due slot on an active day
// - ''       (grey):   upcoming/pending slot today, or inactive day (zero logs)
// Future dates or dates with no scheduled medications return [].
export function computeDayMedicationDots(medications, medEntriesForDate, dateStr, { nowDate } = {}) {
  const today = nowDate || new Date().toISOString().slice(0, 10);
  if (dateStr > today) return [];

  const derivedSlots = deriveDailySlotsForDate(medications, dateStr);
  if (derivedSlots.length === 0) return [];

  // Index scheduled medication entries for this date by slot; latest updatedAt wins.
  const latestBySlot = new Map();
  for (const entry of medEntriesForDate ?? []) {
    if (entry.type !== 'medication') continue;
    const d = entry.data;
    if (!d || d.mode !== 'scheduled' || d.date !== dateStr || !d.slot) continue;
    const prev = latestBySlot.get(d.slot);
    if (!prev || (entry.updatedAt || '') >= (prev.updatedAt || '')) {
      latestBySlot.set(d.slot, entry);
    }
  }

  // Gap-aware: if the user logged nothing at all on this day, leave all slots
  // as unrecorded ('') instead of falsely painting a wall of yellow.
  if (latestBySlot.size === 0) {
    return derivedSlots.map(() => '');
  }

  const slotIndex = (slot) => derivedSlots.findIndex((s) => s.slot === slot);
  const highestLoggedIdx = Math.max(...Array.from(latestBySlot.keys()).map(slotIndex));
  const isPastDay = dateStr < today;

  return derivedSlots.map((slotDesc, idx) => {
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
