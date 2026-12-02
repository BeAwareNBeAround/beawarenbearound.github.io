import { describe, expect, it } from 'vitest';
import {
  addDays,
  buildMonthGrid,
  buildPast7Days,
  buildThisWeekDays,
  effectiveEntryDate,
  localTodayDate,
  summarizeCalendarDays,
} from './diaryCalendar';

describe('diaryCalendar', () => {
  it('formats localTodayDate using local calendar parts (not UTC)', () => {
    const dt = new Date(2026, 8, 14, 0, 30, 0); // 2026-09-14 00:30 local
    expect(localTodayDate(dt)).toBe('2026-09-14');
  });

  it('adds days across month and leap-year boundaries', () => {
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
  });

  it('builds past 7 days ending on today with weekday keys', () => {
    // 2026-09-14 is Monday ('一')
    const days = buildPast7Days('2026-09-14');
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: '2026-09-08', num: 8, weekdayKey: '二', today: false, isFuture: false });
    expect(days[6]).toEqual({ date: '2026-09-14', num: 14, weekdayKey: '一', today: true, isFuture: false });
  });

  it('builds this week (Sun-Sat) containing today and marks future dates', () => {
    const days = buildThisWeekDays('2026-09-14');
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: '2026-09-13', num: 13, weekdayKey: '日', today: false, isFuture: false });
    expect(days[1]).toEqual({ date: '2026-09-14', num: 14, weekdayKey: '一', today: true, isFuture: false });
    expect(days[2]).toEqual({ date: '2026-09-15', num: 15, weekdayKey: '二', today: false, isFuture: true });
    expect(days[6]).toEqual({ date: '2026-09-19', num: 19, weekdayKey: '六', today: false, isFuture: true });
  });

  it('builds a month grid with leading empty cells, today, and future flags', () => {
    // September 2026 starts on Tuesday (2 leading empty cells: Sun, Mon) and has 30 days.
    const grid = buildMonthGrid(2026, 8, '2026-09-14');
    expect(grid.year).toBe(2026);
    expect(grid.month).toBe(8);
    expect(grid.leadingEmptyCells).toBe(2);
    expect(grid.days).toHaveLength(30);
    expect(grid.days[0]).toEqual({ date: '2026-09-01', num: 1, weekdayKey: '二', today: false, isFuture: false });
    expect(grid.days[13]).toEqual({ date: '2026-09-14', num: 14, weekdayKey: '一', today: true, isFuture: false });
    expect(grid.days[14]).toEqual({ date: '2026-09-15', num: 15, weekdayKey: '二', today: false, isFuture: true });
  });

  it('resolves effectiveEntryDate using data.date for medication entries', () => {
    expect(effectiveEntryDate({ type: 'seizure', time: '2026-09-14T10:00' })).toBe('2026-09-14');
    expect(effectiveEntryDate({ type: 'medication', time: '2026-09-15T00:15', data: { date: '2026-09-14' } })).toBe('2026-09-14');
    expect(effectiveEntryDate({ type: 'medication', time: '2026-09-14T08:00', data: {} })).toBe('2026-09-14');
  });

  it('summarizes medication dots (taken/late/missed/empty), event dots, period bars, and health/custom bars', () => {
    const meds = [
      {
        id: 'med-1',
        name: 'Levetiracetam',
        scheduleType: 'scheduled',
        startDate: '2026-09-01',
        endDate: null,
        slots: [
          { slot: 'morning', dose: '500' },
          { slot: 'evening', dose: '500' },
        ],
      },
    ];

    const entries = [
      // Day 11: seizure + morning taken + evening late
      { id: 'e1', type: 'seizure', time: '2026-09-11T14:00', data: { severity: 'major', pattern: 'single' } },
      { id: 'm1', type: 'medication', time: '2026-09-11T08:00', updatedAt: '2026-09-11T08:00:00Z', data: { mode: 'scheduled', date: '2026-09-11', slot: 'morning', status: 'taken', items: [{ medicationId: 'med-1', status: 'taken' }] } },
      { id: 'm2', type: 'medication', time: '2026-09-11T21:30', updatedAt: '2026-09-11T21:30:00Z', data: { mode: 'scheduled', date: '2026-09-11', slot: 'evening', status: 'late', items: [{ medicationId: 'med-1', status: 'late' }] } },
      // Day 12: headache + period + only evening taken (morning derived missed)
      { id: 'e2', type: 'headache', time: '2026-09-12T10:00', data: { severity: 'minor', pattern: 'single' } },
      { id: 'h1', type: 'health', time: '2026-09-12T09:00', data: { selectedTags: ['period'], customItems: [], notes: '' } },
      { id: 'm3', type: 'medication', time: '2026-09-12T20:00', updatedAt: '2026-09-12T20:00:00Z', data: { mode: 'scheduled', date: '2026-09-12', slot: 'evening', status: 'taken', items: [{ medicationId: 'med-1', status: 'taken' }] } },
      // Day 13: custom-only health item -> grey illness bar; zero med logs -> grey unrecorded dots
      { id: 'h2', type: 'health', time: '2026-09-13T18:00', data: { selectedTags: [], customItems: ['高強度訓練'], notes: '' } },
      // Day 14 (today): notes-only health entry -> grey illness bar; morning taken, evening pending ('')
      { id: 'h3', type: 'health', time: '2026-09-14T11:00', data: { selectedTags: [], customItems: [], notes: '頭暈不適' } },
      { id: 'm4', type: 'medication', time: '2026-09-14T08:05', updatedAt: '2026-09-14T08:05:00Z', data: { mode: 'scheduled', date: '2026-09-14', slot: 'morning', status: 'taken', items: [{ medicationId: 'med-1', status: 'taken' }] } },
    ];

    const week = buildThisWeekDays('2026-09-14');
    const past7 = buildPast7Days('2026-09-14');
    const summaryPast7 = summarizeCalendarDays(past7, entries, meds, '2026-09-14');
    const summaryWeek = summarizeCalendarDays(week, entries, meds, '2026-09-14');

    const day11 = summaryPast7.find((d) => d.date === '2026-09-11');
    expect(day11.meds).toEqual(['taken', 'late']);
    expect(day11.eventDot).toBe(true);
    expect(day11.lines).toEqual([]);

    const day12 = summaryPast7.find((d) => d.date === '2026-09-12');
    expect(day12.meds).toEqual(['missed', 'taken']);
    expect(day12.eventDot).toBe(true);
    expect(day12.lines).toEqual(['period']);

    const day13 = summaryPast7.find((d) => d.date === '2026-09-13');
    expect(day13.meds).toEqual(['', '']);
    expect(day13.eventDot).toBe(false);
    expect(day13.lines).toEqual(['illness']);

    const day14 = summaryPast7.find((d) => d.date === '2026-09-14');
    expect(day14.meds).toEqual(['taken', '']);
    expect(day14.lines).toEqual(['illness']);

    // Future day 15 has no med dots or indicators
    const day15 = summaryWeek.find((d) => d.date === '2026-09-15');
    expect(day15.isFuture).toBe(true);
    expect(day15.meds).toEqual([]);
    expect(day15.eventDot).toBe(false);
    expect(day15.lines).toEqual([]);
  });
});
