import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import Modal from './Modal';
import YearMonthDial from './YearMonthDial';
import { WEEKDAY_KEYS, parseDateParts } from '../../utils/diaryCalendar';
import { localNowValue } from '../../utils/localNowValue';
import './RecordTimePicker.css';

const ITEM_HEIGHT = 40;
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

const pad2 = (n) => String(n).padStart(2, '0');

function parseWallClock(value) {
  const fallback = localNowValue();
  const str = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? value : fallback;
  const dateStr = str.slice(0, 10);
  const hour = Number(str.slice(11, 13)) || 0;
  const minute = Number(str.slice(14, 16)) || 0;
  return { dateStr, hour, minute };
}

function formatMonthHeading(year, monthIndex, locale) {
  if (locale === 'zh-HK' || locale === 'zh-CN') return `${year}年 ${monthIndex + 1}月`;
  const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, monthIndex, 1)));
  return `${monthName} ${year}`;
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

function buildCalendarDays(year, monthIndex, todayStr) {
  const firstDow = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = `${year}-${pad2(monthIndex + 1)}-${pad2(d)}`;
    days.push({
      date,
      num: d,
      today: date === todayStr,
      isFuture: date > todayStr,
    });
  }
  return { leadingEmptyCells: firstDow, days };
}

export default function RecordTimePicker({ id = 'event-time', value, onChange, modalTitle }) {
  const { i18n } = useLingui();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('date'); // 'date' | 'time'
  const [ymDialOpen, setYmDialOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(() => parseWallClock(value).dateStr);
  const [draftHour, setDraftHour] = useState(() => parseWallClock(value).hour);
  const [draftMinute, setDraftMinute] = useState(() => parseWallClock(value).minute);
  const [viewMonth, setViewMonth] = useState(() => {
    const p = parseDateParts(parseWallClock(value).dateStr);
    return { year: p.year, month: p.monthIndex };
  });

  const hourWheelRef = useRef(null);
  const minuteWheelRef = useRef(null);

  const parsed = parseWallClock(value);
  const todayStr = localNowValue().slice(0, 10);
  const todayParts = parseDateParts(todayStr);

  useEffect(() => {
    if (!open || activeTab !== 'time') return;
    scrollWheelTo(hourWheelRef.current, draftHour, false);
    scrollWheelTo(minuteWheelRef.current, draftMinute, false);
  }, [open, activeTab, draftHour, draftMinute]);

  const calendar = useMemo(
    () => buildCalendarDays(viewMonth.year, viewMonth.month, todayStr),
    [viewMonth.year, viewMonth.month, todayStr],
  );

  const isCurrentMonth = viewMonth.year === todayParts.year && viewMonth.month === todayParts.monthIndex;

  const weekdays = {
    '日': t({ id: 'diary.weekday.sun', message: 'Sun' }),
    '一': t({ id: 'diary.weekday.mon', message: 'Mon' }),
    '二': t({ id: 'diary.weekday.tue', message: 'Tue' }),
    '三': t({ id: 'diary.weekday.wed', message: 'Wed' }),
    '四': t({ id: 'diary.weekday.thu', message: 'Thu' }),
    '五': t({ id: 'diary.weekday.fri', message: 'Fri' }),
    '六': t({ id: 'diary.weekday.sat', message: 'Sat' }),
  };

  function openModal() {
    const p = parseWallClock(value);
    const parts = parseDateParts(p.dateStr);
    setDraftDate(p.dateStr);
    setDraftHour(p.hour);
    setDraftMinute(p.minute);
    setViewMonth({ year: parts.year, month: parts.monthIndex });
    setActiveTab('date');
    setYmDialOpen(false);
    setOpen(true);
  }

  function applyOffsetMinutes(minutesAgo) {
    const target = new Date(Date.now() - minutesAgo * 60 * 1000);
    const nextStr = localNowValue(target);
    const p = parseWallClock(nextStr);
    const parts = parseDateParts(p.dateStr);
    setDraftDate(p.dateStr);
    setDraftHour(p.hour);
    setDraftMinute(p.minute);
    setViewMonth({ year: parts.year, month: parts.monthIndex });
    setYmDialOpen(false);
    scrollWheelTo(hourWheelRef.current, p.hour, true);
    scrollWheelTo(minuteWheelRef.current, p.minute, true);
  }

  function shiftMonth(delta) {
    setViewMonth((prev) => {
      const dt = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      const nextYear = dt.getUTCFullYear();
      const nextMonth = dt.getUTCMonth();
      if (nextYear > todayParts.year || (nextYear === todayParts.year && nextMonth > todayParts.monthIndex)) {
        return prev;
      }
      return { year: nextYear, month: nextMonth };
    });
  }

  function handleHourScroll() {
    const el = hourWheelRef.current;
    if (!el) return;
    const idx = Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), 23);
    if (idx !== draftHour) setDraftHour(idx);
  }

  function handleMinuteScroll() {
    const el = minuteWheelRef.current;
    if (!el) return;
    const idx = Math.min(Math.max(Math.round(el.scrollTop / ITEM_HEIGHT), 0), 59);
    if (idx !== draftMinute) setDraftMinute(idx);
  }

  function confirmSelection() {
    const next = `${draftDate}T${pad2(draftHour)}:${pad2(draftMinute)}`;
    setOpen(false);
    onChange(next);
  }

  const titleText = modalTitle || t({ id: 'diary.recordTime', message: 'Record time' });

  return (
    <div className="rtp-field-row">
      <button
        id={id}
        type="button"
        className="rtp-trigger"
        data-value={value}
        onClick={openModal}
      >
        <span className="rtp-trigger-main">
          <span aria-hidden="true">📅</span>
          <span className="rtp-trigger-date">{parsed.dateStr}</span>
          <span className="rtp-trigger-sep" aria-hidden="true">·</span>
          <span aria-hidden="true">🕒</span>
          <span className="rtp-trigger-time">{`${pad2(parsed.hour)}:${pad2(parsed.minute)}`}</span>
        </span>
        <span className="rtp-trigger-cue" aria-hidden="true">▾</span>
      </button>
      <button
        type="button"
        className="rtp-now-btn"
        onClick={() => onChange(localNowValue())}
      >
        {t({ id: 'diary.timePicker.now', message: 'Now' })}
      </button>

      {open && (
        <Modal
          id="recordTimeModal"
          title={titleText}
          onClose={() => setOpen(false)}
        >
          <div className="rtp-presets" role="group" aria-label={t({ id: 'diary.timePicker.presets', message: 'Quick time presets' })}>
            <button type="button" className="rtp-preset-chip" onClick={() => applyOffsetMinutes(0)}>
              {t({ id: 'diary.timePicker.now', message: 'Now' })}
            </button>
            <button type="button" className="rtp-preset-chip" onClick={() => applyOffsetMinutes(15)}>
              {t({ id: 'diary.timePicker.15mAgo', message: '15m ago' })}
            </button>
            <button type="button" className="rtp-preset-chip" onClick={() => applyOffsetMinutes(30)}>
              {t({ id: 'diary.timePicker.30mAgo', message: '30m ago' })}
            </button>
            <button type="button" className="rtp-preset-chip" onClick={() => applyOffsetMinutes(60)}>
              {t({ id: 'diary.timePicker.1hAgo', message: '1h ago' })}
            </button>
          </div>

          <div className="rtp-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'date'}
              className={activeTab === 'date' ? 'rtp-tab active' : 'rtp-tab'}
              onClick={() => { setActiveTab('date'); setYmDialOpen(false); }}
            >
              {`📅 ${draftDate}`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'time'}
              className={activeTab === 'time' ? 'rtp-tab active' : 'rtp-tab'}
              onClick={() => { setActiveTab('time'); setYmDialOpen(false); }}
            >
              {`🕒 ${pad2(draftHour)}:${pad2(draftMinute)}`}
            </button>
          </div>

          {activeTab === 'date' ? (
            ymDialOpen ? (
              <YearMonthDial
                year={viewMonth.year}
                month={viewMonth.month}
                minYear={todayParts.year - 50}
                maxYear={todayParts.year}
                maxMonth={todayParts.monthIndex}
                locale={i18n.locale}
                onCancel={() => setYmDialOpen(false)}
                onConfirm={({ year, month }) => {
                  setViewMonth({ year, month });
                  setYmDialOpen(false);
                }}
              />
            ) : (
              <div className="rtp-calendar">
                <div className="rtp-month-nav">
                  <button
                    type="button"
                    className="rtp-month-btn"
                    aria-label={t({ id: 'diary.calendar.prevMonth', message: 'Previous month' })}
                    onClick={() => shiftMonth(-1)}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    className="rtp-month-title-btn"
                    aria-expanded={ymDialOpen}
                    onClick={() => setYmDialOpen(true)}
                  >
                    <span>{formatMonthHeading(viewMonth.year, viewMonth.month, i18n.locale)}</span>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="rtp-month-btn"
                    aria-label={t({ id: 'diary.calendar.nextMonth', message: 'Next month' })}
                    disabled={isCurrentMonth}
                    onClick={() => shiftMonth(1)}
                  >
                    ›
                  </button>
                </div>

                <div className="rtp-month-grid">
                  {WEEKDAY_KEYS.map((key) => <div key={key} className="rtp-weekday">{weekdays[key]}</div>)}
                  {Array.from({ length: calendar.leadingEmptyCells }, (_, i) => <div key={`e-${i}`} className="rtp-day empty" />)}
                  {calendar.days.map((day) => {
                    const selected = day.date === draftDate;
                    if (day.isFuture) {
                      return (
                        <div key={day.date} className="rtp-day future" aria-disabled="true" data-date={day.date}>
                          {day.num}
                        </div>
                      );
                    }
                    return (
                      <button
                        key={day.date}
                        type="button"
                        className={`rtp-day${selected ? ' selected' : ''}${day.today ? ' today' : ''}`}
                        aria-pressed={selected}
                        data-date={day.date}
                        onClick={() => setDraftDate(day.date)}
                      >
                        {day.num}
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            <div className="ym-dial-columns rtp-time-columns">
              <div className="ym-dial-highlight" aria-hidden="true" />
              <div className="ym-dial-col">
                <div className="ym-dial-col-label">{t({ id: 'diary.timePicker.hourLabel', message: 'Hour' })}</div>
                <div
                  ref={hourWheelRef}
                  className="ym-dial-wheel"
                  role="group"
                  aria-label={t({ id: 'diary.timePicker.selectHour', message: 'Select hour' })}
                  onScroll={handleHourScroll}
                >
                  <div className="ym-dial-spacer" aria-hidden="true" />
                  {HOURS.map((h) => {
                    const selected = h === draftHour;
                    return (
                      <button
                        key={h}
                        type="button"
                        className={selected ? 'ym-dial-item selected' : 'ym-dial-item'}
                        aria-pressed={selected}
                        onClick={() => {
                          setDraftHour(h);
                          scrollWheelTo(hourWheelRef.current, h, true);
                        }}
                      >
                        {pad2(h)}
                      </button>
                    );
                  })}
                  <div className="ym-dial-spacer" aria-hidden="true" />
                </div>
              </div>

              <div className="ym-dial-col">
                <div className="ym-dial-col-label">{t({ id: 'diary.timePicker.minuteLabel', message: 'Minute' })}</div>
                <div
                  ref={minuteWheelRef}
                  className="ym-dial-wheel"
                  role="group"
                  aria-label={t({ id: 'diary.timePicker.selectMinute', message: 'Select minute' })}
                  onScroll={handleMinuteScroll}
                >
                  <div className="ym-dial-spacer" aria-hidden="true" />
                  {MINUTES.map((m) => {
                    const selected = m === draftMinute;
                    return (
                      <button
                        key={m}
                        type="button"
                        className={selected ? 'ym-dial-item selected' : 'ym-dial-item'}
                        aria-pressed={selected}
                        onClick={() => {
                          setDraftMinute(m);
                          scrollWheelTo(minuteWheelRef.current, m, true);
                        }}
                      >
                        {pad2(m)}
                      </button>
                    );
                  })}
                  <div className="ym-dial-spacer" aria-hidden="true" />
                </div>
              </div>
            </div>
          )}

          {!ymDialOpen && (
            <div className="ym-dial-actions">
              <button type="button" className="ym-dial-btn ym-dial-btn--cancel" onClick={() => setOpen(false)}>
                {t({ id: 'diary.calendar.dialCancel', message: 'Cancel' })}
              </button>
              <button type="button" className="ym-dial-btn ym-dial-btn--confirm" onClick={confirmSelection}>
                {t({ id: 'diary.calendar.dialConfirm', message: 'Confirm' })}
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
