import { describe, expect, it } from 'vitest';
import { computeDayMedicationDots, deriveDailySlotsForDate } from './medicationSchedule';

const keppra = {
  id: 'm1',
  name: 'Levetiracetam',
  photoId: 'p1',
  unit: 'mg',
  scheduleType: 'scheduled',
  frequency: 'BID',
  slots: [
    { slot: 'morning', dose: '500', time: '08:00' },
    { slot: 'evening', dose: '1000', time: '20:00' },
  ],
  startDate: '2026-06-01',
  endDate: null,
  status: 'active',
};

const lamictal = {
  id: 'm2',
  name: 'Lamotrigine',
  photoId: 'p2',
  unit: 'mg',
  scheduleType: 'scheduled',
  frequency: 'QD',
  slots: [{ slot: 'morning', dose: '50', time: '08:00' }],
  startDate: '2026-06-10',
  endDate: null,
  status: 'active',
};

const prnClobazam = {
  id: 'm3',
  name: 'Clobazam',
  photoId: null,
  unit: 'mg',
  scheduleType: 'prn',
  frequency: 'PRN',
  slots: [],
  prnDose: '10',
  startDate: '2026-06-01',
  endDate: null,
  status: 'active',
};

function medLog({ date, slot, status = 'taken', items, updatedAt = '2026-06-15T08:00:00.000Z' }) {
  return {
    id: `${date}-${slot}-${updatedAt}`,
    type: 'medication',
    time: `${date}T08:00`,
    createdAt: updatedAt,
    updatedAt,
    data: { mode: 'scheduled', date, slot, status, items, notes: '' },
  };
}

describe('deriveDailySlotsForDate', () => {
  it('derives ordered canonical slots from medications active on the date and ignores PRN', () => {
    const slots = deriveDailySlotsForDate([prnClobazam, lamictal, keppra], '2026-06-15');
    expect(slots.map((s) => s.slot)).toEqual(['morning', 'evening']);
    expect(slots[0].meds.map((m) => m.medicationId)).toEqual(['m2', 'm1']);
    expect(slots[1].meds.map((m) => m.medicationId)).toEqual(['m1']);
  });

  it('respects startDate and endDate bounds', () => {
    const oldValproate = {
      ...keppra,
      id: 'm0',
      name: 'Valproate',
      startDate: '2026-01-01',
      endDate: '2026-05-31',
      status: 'discontinued',
    };
    expect(deriveDailySlotsForDate([oldValproate, keppra, lamictal], '2026-06-05')[0].meds.map((m) => m.medicationId)).toEqual(['m1']);
    expect(deriveDailySlotsForDate([oldValproate, keppra], '2026-05-15')[0].meds.map((m) => m.medicationId)).toEqual(['m0']);
    expect(deriveDailySlotsForDate([keppra], '2026-05-31')).toEqual([]);
  });
});

describe('computeDayMedicationDots (gap-aware + orange late dot)', () => {
  const meds = [keppra, lamictal];

  it('returns empty array for future dates or dates with no scheduled meds', () => {
    expect(computeDayMedicationDots(meds, [], '2026-06-20', { nowDate: '2026-06-15' })).toEqual([]);
    expect(computeDayMedicationDots([], [], '2026-06-15', { nowDate: '2026-06-15' })).toEqual([]);
  });

  it('keeps an inactive day with zero logs as grey (gap-aware)', () => {
    expect(computeDayMedicationDots(meds, [], '2026-06-14', { nowDate: '2026-06-15' })).toEqual(['', '']);
  });

  it('returns taken (green) when all meds in slot are logged on time, and late (orange) when taken late', () => {
    const entries = [
      medLog({
        date: '2026-06-15',
        slot: 'morning',
        status: 'taken',
        items: [
          { medicationId: 'm1', status: 'taken' },
          { medicationId: 'm2', status: 'taken' },
        ],
      }),
      medLog({
        date: '2026-06-15',
        slot: 'evening',
        status: 'late',
        items: [{ medicationId: 'm1', status: 'late' }],
      }),
    ];
    expect(computeDayMedicationDots(meds, entries, '2026-06-15', { nowDate: '2026-06-15', nowTime: '22:00' })).toEqual(['taken', 'late']);
  });

  it('derives missed (yellow) for a partial slot when not all scheduled meds were taken', () => {
    const entries = [
      medLog({
        date: '2026-06-15',
        slot: 'morning',
        status: 'taken',
        items: [{ medicationId: 'm1', status: 'taken' }], // missing m2 (lamictal)
      }),
    ];
    // Evening hasn't been logged yet and it's 10:00 AM -> pending grey
    expect(computeDayMedicationDots(meds, entries, '2026-06-15', { nowDate: '2026-06-15', nowTime: '10:00' })).toEqual(['missed', '']);
  });

  it('derives missed (yellow) for an unlogged earlier slot on an active day (e.g. skipped morning, logged evening)', () => {
    const entries = [
      medLog({
        date: '2026-06-15',
        slot: 'evening',
        status: 'taken',
        items: [{ medicationId: 'm1', status: 'taken' }],
      }),
    ];
    expect(computeDayMedicationDots(meds, entries, '2026-06-15', { nowDate: '2026-06-15', nowTime: '20:30' })).toEqual(['missed', 'taken']);
  });

  it('derives missed (yellow) for an unlogged evening slot on a past active day where morning was logged', () => {
    const entries = [
      medLog({
        date: '2026-06-14',
        slot: 'morning',
        status: 'taken',
        items: [
          { medicationId: 'm1', status: 'taken' },
          { medicationId: 'm2', status: 'taken' },
        ],
      }),
    ];
    expect(computeDayMedicationDots(meds, entries, '2026-06-14', { nowDate: '2026-06-15', nowTime: '09:00' })).toEqual(['taken', 'missed']);
  });

  it('uses the latest entry by updatedAt when duplicate logs exist for the same slot', () => {
    const entries = [
      medLog({
        date: '2026-06-15',
        slot: 'morning',
        status: 'taken',
        items: [{ medicationId: 'm1', status: 'taken' }], // partial first
        updatedAt: '2026-06-15T08:05:00.000Z',
      }),
      medLog({
        date: '2026-06-15',
        slot: 'morning',
        status: 'taken',
        items: [
          { medicationId: 'm1', status: 'taken' },
          { medicationId: 'm2', status: 'taken' },
        ],
        updatedAt: '2026-06-15T08:20:00.000Z',
      }),
    ];
    expect(computeDayMedicationDots(meds, entries, '2026-06-15', { nowDate: '2026-06-15', nowTime: '10:00' })).toEqual(['taken', '']);
  });

  it('shows taken/late dots for ad-hoc or PRN entries when no baseline medications exist', () => {
    const entries = [
      {
        id: 'adhoc-1',
        type: 'medication',
        time: '2026-06-15T09:00',
        updatedAt: '2026-06-15T09:00:00.000Z',
        data: {
          mode: 'adhoc',
          date: '2026-06-15',
          slot: null,
          status: 'taken',
          items: [{ medicationId: null, name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
        },
      },
      {
        id: 'prn-1',
        type: 'medication',
        time: '2026-06-15T15:00',
        updatedAt: '2026-06-15T15:00:00.000Z',
        data: {
          mode: 'prn',
          date: '2026-06-15',
          slot: null,
          status: 'late',
          items: [{ medicationId: null, name: 'Clobazam', dose: '1', unit: 'tablet', status: 'late' }],
        },
      },
    ];
    expect(computeDayMedicationDots([], entries, '2026-06-15', { nowDate: '2026-06-15' })).toEqual(['taken', 'late']);
  });

  it('preserves dots for past scheduled entries after Profile medications are deleted', () => {
    const entries = [
      medLog({
        date: '2026-06-14',
        slot: 'morning',
        status: 'taken',
        items: [{ medicationId: 'deleted-med', name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
        updatedAt: '2026-06-14T08:05:00.000Z',
      }),
      medLog({
        date: '2026-06-14',
        slot: 'morning',
        status: 'late',
        items: [{ medicationId: 'deleted-med', name: 'Keppra', dose: '500', unit: 'mg', status: 'late' }],
        updatedAt: '2026-06-14T09:05:00.000Z',
      }),
      medLog({
        date: '2026-06-14',
        slot: 'evening',
        status: 'taken',
        items: [{ medicationId: 'deleted-med', name: 'Keppra', dose: '500', unit: 'mg', status: 'taken' }],
        updatedAt: '2026-06-14T20:00:00.000Z',
      }),
    ];
    // Profile medications list is now empty, yet morning (deduped to latest = late) + evening (taken) stay visible.
    expect(computeDayMedicationDots([], entries, '2026-06-14', { nowDate: '2026-06-15' })).toEqual(['late', 'taken']);
  });
});
