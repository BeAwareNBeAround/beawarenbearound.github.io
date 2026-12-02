// Pure local-date calendar builders and per-day indicator aggregation (PLAN20 M27).
// All calendar dates are wall-clock local 'YYYY-MM-DD' strings (never UTC ISO
// slicing) so Hong Kong (UTC+8) users never see off-by-one dates after midnight.
import { computeDayMedicationDots } from './medicationSchedule';

export const WEEKDAY_KEYS = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatDateParts(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function parseDateParts(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, monthIndex: month - 1, day };
}

export function localTodayDate(now = new Date()) {
  return formatDateParts(now.getFullYear(), now.getMonth(), now.getDate());
}

export function addDays(dateStr, delta) {
  const { year, monthIndex, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, monthIndex, day));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

function dayDescriptor(dateStr, todayStr) {
  const { year, monthIndex, day } = parseDateParts(dateStr);
  const weekdayIndex = new Date(Date.UTC(year, monthIndex, day)).getUTCDay();
  return {
    date: dateStr,
    num: day,
    weekdayKey: WEEKDAY_KEYS[weekdayIndex],
    today: dateStr === todayStr,
    isFuture: dateStr > todayStr,
  };
}

export function buildPast7Days(todayStr) {
  return Array.from({ length: 7 }, (_, i) => dayDescriptor(addDays(todayStr, i - 6), todayStr));
}

export function buildThisWeekDays(todayStr) {
  const { year, monthIndex, day } = parseDateParts(todayStr);
  const weekdayIndex = new Date(Date.UTC(year, monthIndex, day)).getUTCDay();
  const sunday = addDays(todayStr, -weekdayIndex);
  return Array.from({ length: 7 }, (_, i) => dayDescriptor(addDays(sunday, i), todayStr));
}

export function buildMonthGrid(year, monthIndex, todayStr) {
  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  const leadingEmptyCells = firstOfMonth.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const days = Array.from({ length: daysInMonth }, (_, i) =>
    dayDescriptor(formatDateParts(year, monthIndex, i + 1), todayStr),
  );
  return {
    year,
    month: monthIndex,
    leadingEmptyCells,
    days,
  };
}

export function effectiveEntryDate(entry) {
  if (!entry) return '';
  if (entry.type === 'medication' && entry.data?.date) {
    return entry.data.date;
  }
  return typeof entry.time === 'string' ? entry.time.slice(0, 10) : '';
}

function hasOtherHealthIssue(data) {
  if (!data) return false;
  const tags = Array.isArray(data.selectedTags) ? data.selectedTags : [];
  const customItems = Array.isArray(data.customItems) ? data.customItems : [];
  const notes = typeof data.notes === 'string' ? data.notes.trim() : '';
  if (tags.some((tag) => tag !== 'period')) return true;
  if (customItems.some((item) => typeof item === 'string' && item.trim().length > 0)) return true;
  if (!tags.includes('period') && notes.length > 0) return true;
  return false;
}

export function summarizeCalendarDays(dayDescriptors, entries, medications, todayStr) {
  const entriesByDate = new Map();
  for (const entry of entries ?? []) {
    const dateKey = effectiveEntryDate(entry);
    if (!dateKey) continue;
    if (!entriesByDate.has(dateKey)) entriesByDate.set(dateKey, []);
    entriesByDate.get(dateKey).push(entry);
  }

  return dayDescriptors.map((day) => {
    if (day.isFuture) {
      return { ...day, meds: [], eventDot: false, lines: [] };
    }

    const dayEntries = entriesByDate.get(day.date) ?? [];
    const meds = computeDayMedicationDots(medications, dayEntries, day.date, { nowDate: todayStr });
    let eventDot = false;
    let hasPeriod = false;
    let hasIllness = false;

    for (const entry of dayEntries) {
      if (entry.type === 'seizure' || entry.type === 'headache') {
        eventDot = true;
      } else if (entry.type === 'health') {
        const tags = Array.isArray(entry.data?.selectedTags) ? entry.data.selectedTags : [];
        if (tags.includes('period')) hasPeriod = true;
        if (hasOtherHealthIssue(entry.data)) hasIllness = true;
      }
    }

    const lines = [];
    if (hasPeriod) lines.push('period');
    if (hasIllness) lines.push('illness');

    return {
      ...day,
      meds,
      eventDot,
      lines,
    };
  });
}
