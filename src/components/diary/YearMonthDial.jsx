import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import './YearMonthDial.css';

const ITEM_HEIGHT = 40;
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatYearLabel(year, locale) {
  return locale === 'en' ? String(year) : `${year}年`;
}

function formatMonthLabel(monthIndex, locale) {
  return locale === 'en' ? EN_MONTHS[monthIndex] : `${monthIndex + 1}月`;
}

function scrollWheelTo(el, index, smooth) {
  if (!el) return;
  const top = index * ITEM_HEIGHT;
  if (smooth && typeof el.scrollTo === 'function') {
    el.scrollTo({ top, behavior: 'smooth' });
  } else {
    el.scrollTop = top;
  }
}

export default function YearMonthDial({
  year,
  month,
  minYear,
  maxYear,
  maxMonth,
  locale,
  onConfirm,
  onCancel,
}) {
  const [draftYear, setDraftYear] = useState(year);
  const [draftMonth, setDraftMonth] = useState(month);
  const yearWheelRef = useRef(null);
  const monthWheelRef = useRef(null);

  const years = useMemo(() => {
    const list = [];
    for (let y = minYear; y <= maxYear; y += 1) list.push(y);
    return list;
  }, [minYear, maxYear]);

  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => i), []);

  // Align both wheels to the initial selection on mount.
  useEffect(() => {
    const yearIdx = Math.max(0, years.indexOf(year));
    scrollWheelTo(yearWheelRef.current, yearIdx, false);
    scrollWheelTo(monthWheelRef.current, month, false);
  }, [year, month, years]);

  function selectYear(nextYear, { scroll = true } = {}) {
    const clampedYear = Math.min(Math.max(nextYear, minYear), maxYear);
    setDraftYear(clampedYear);
    if (scroll) {
      const idx = years.indexOf(clampedYear);
      if (idx >= 0) scrollWheelTo(yearWheelRef.current, idx, true);
    }
    if (clampedYear === maxYear && draftMonth > maxMonth) {
      setDraftMonth(maxMonth);
      scrollWheelTo(monthWheelRef.current, maxMonth, true);
    }
  }

  function selectMonth(nextMonth, { scroll = true } = {}) {
    const limit = draftYear === maxYear ? maxMonth : 11;
    const clampedMonth = Math.min(Math.max(nextMonth, 0), limit);
    setDraftMonth(clampedMonth);
    if (scroll) scrollWheelTo(monthWheelRef.current, clampedMonth, true);
  }

  function handleYearScroll() {
    const el = yearWheelRef.current;
    if (!el) return;
    const idx = Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), years.length - 1);
    const nextYear = years[idx];
    if (nextYear !== draftYear) selectYear(nextYear, { scroll: false });
  }

  function handleMonthScroll() {
    const el = monthWheelRef.current;
    if (!el) return;
    const limit = draftYear === maxYear ? maxMonth : 11;
    const rawIdx = Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), 11);
    const clampedIdx = Math.min(rawIdx, limit);
    if (clampedIdx !== draftMonth) setDraftMonth(clampedIdx);
    if (rawIdx > limit) scrollWheelTo(el, limit, true);
  }

  return (
    <div className="ym-dial" data-testid="year-month-dial">
      <div className="ym-dial-columns">
        <div className="ym-dial-highlight" aria-hidden="true" />
        <div className="ym-dial-col">
          <div className="ym-dial-col-label">{t({ id: 'diary.calendar.yearLabel', message: 'Year' })}</div>
          <div
            ref={yearWheelRef}
            className="ym-dial-wheel"
            role="group"
            aria-label={t({ id: 'diary.calendar.selectYear', message: 'Select year' })}
            onScroll={handleYearScroll}
          >
            <div className="ym-dial-spacer" aria-hidden="true" />
            {years.map((y) => {
              const selected = y === draftYear;
              return (
                <button
                  key={y}
                  type="button"
                  className={selected ? 'ym-dial-item selected' : 'ym-dial-item'}
                  aria-pressed={selected}
                  onClick={() => selectYear(y)}
                >
                  {formatYearLabel(y, locale)}
                </button>
              );
            })}
            <div className="ym-dial-spacer" aria-hidden="true" />
          </div>
        </div>

        <div className="ym-dial-col">
          <div className="ym-dial-col-label">{t({ id: 'diary.calendar.monthLabel', message: 'Month' })}</div>
          <div
            ref={monthWheelRef}
            className="ym-dial-wheel"
            role="group"
            aria-label={t({ id: 'diary.calendar.selectMonth', message: 'Select month' })}
            onScroll={handleMonthScroll}
          >
            <div className="ym-dial-spacer" aria-hidden="true" />
            {months.map((m) => {
              const disabled = draftYear === maxYear && m > maxMonth;
              const selected = m === draftMonth;
              return (
                <button
                  key={m}
                  type="button"
                  className={selected ? 'ym-dial-item selected' : 'ym-dial-item'}
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => selectMonth(m)}
                >
                  {formatMonthLabel(m, locale)}
                </button>
              );
            })}
            <div className="ym-dial-spacer" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="ym-dial-actions">
        <button type="button" className="ym-dial-btn ym-dial-btn--cancel" onClick={onCancel}>
          {t({ id: 'diary.calendar.dialCancel', message: 'Cancel' })}
        </button>
        <button
          type="button"
          className="ym-dial-btn ym-dial-btn--confirm"
          onClick={() => onConfirm({ year: draftYear, month: draftMonth })}
        >
          {t({ id: 'diary.calendar.dialConfirm', message: 'Confirm' })}
        </button>
      </div>
    </div>
  );
}
