import { useEffect, useMemo, useState } from 'react';
import { listEntriesByDateRange } from '../services/diaryEntries';
import { listMedications } from '../services/medications';
import {
  buildMonthGrid,
  buildPast7Days,
  buildThisWeekDays,
  localTodayDate,
  summarizeCalendarDays,
} from '../utils/diaryCalendar';

// Loads baseline medications and IndexedDB diary entries for the visible
// weekly window (union of past7 and thisWeek) and, when opened, the currently
// viewed month in #monthlyModal (PLAN20 M27).
export function useDiaryCalendar(monthYear = null, refreshKey = 0) {
  const [todayStr] = useState(() => localTodayDate());
  const [medications, setMedications] = useState([]);
  const [weekEntries, setWeekEntries] = useState([]);
  const [monthEntries, setMonthEntries] = useState([]);
  const [error, setError] = useState(null);

  const past7Base = useMemo(() => buildPast7Days(todayStr), [todayStr]);
  const thisWeekBase = useMemo(() => buildThisWeekDays(todayStr), [todayStr]);

  const weekStart = past7Base[0].date < thisWeekBase[0].date ? past7Base[0].date : thisWeekBase[0].date;
  const weekEnd = todayStr;

  useEffect(() => {
    let active = true;
    Promise.all([listMedications(), listEntriesByDateRange(weekStart, weekEnd)])
      .then(([meds, entries]) => {
        if (!active) return;
        setMedications(meds);
        setWeekEntries(entries);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
      });
    return () => {
      active = false;
    };
  }, [weekStart, weekEnd, refreshKey]);

  const monthYearKey = monthYear ? `${monthYear.year}-${monthYear.month}` : null;
  const monthGridBase = useMemo(
    () => (monthYear ? buildMonthGrid(monthYear.year, monthYear.month, todayStr) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthYearKey, todayStr],
  );

  useEffect(() => {
    if (!monthGridBase) return undefined;
    let active = true;
    const firstDate = monthGridBase.days[0].date;
    const lastDate = monthGridBase.days[monthGridBase.days.length - 1].date;
    listEntriesByDateRange(firstDate, lastDate)
      .then((entries) => {
        if (!active) return;
        setMonthEntries(entries);
      })
      .catch((err) => {
        if (!active) return;
        setError(err);
      });
    return () => {
      active = false;
    };
  }, [monthGridBase, refreshKey]);

  const past7Days = useMemo(
    () => summarizeCalendarDays(past7Base, weekEntries, medications, todayStr),
    [past7Base, weekEntries, medications, todayStr],
  );
  const thisWeekDays = useMemo(
    () => summarizeCalendarDays(thisWeekBase, weekEntries, medications, todayStr),
    [thisWeekBase, weekEntries, medications, todayStr],
  );
  const monthGrid = useMemo(() => {
    if (!monthGridBase) return null;
    return {
      ...monthGridBase,
      days: summarizeCalendarDays(monthGridBase.days, monthEntries, medications, todayStr),
    };
  }, [monthGridBase, monthEntries, medications, todayStr]);

  return { todayStr, past7Days, thisWeekDays, monthGrid, error };
}
