import { calendarLabel } from './calendarLabel';

// One weekly-calendar cell. Today and past dates are clickable buttons jumping
// to /diary/entries?date=YYYY-MM-DD; future dates are greyed out and static.
export default function CalendarDay({ day, onSelect }) {
  const lines = day.lines ?? [];
  const label = calendarLabel(day, `${day.name} ${day.num}`);
  const content = (
    <>
      <span className="day-name">{day.name}</span>
      <span className="day-num">{day.num}</span>
      <div className="day-indicators">
        {day.meds.length > 0 && (
          <div className="med-dots">
            {day.meds.map((state, i) => (
              <span key={i} className={state ? `m-dot ${state}` : 'm-dot'} />
            ))}
          </div>
        )}
        {day.eventDot && <div className="event-dot has-record" />}
      </div>
      {lines.length > 0 && (
        <div className="event-line-container">
          {lines.map((line, i) => (
            <div key={i} className={`event-line ${line}`} />
          ))}
        </div>
      )}
    </>
  );

  if (day.isFuture) {
    return (
      <div className="calendar-day future" aria-disabled="true" data-date={day.date}>
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={day.today ? 'calendar-day today' : 'calendar-day'}
      aria-label={label || `${day.name} ${day.num}`}
      data-date={day.date}
      onClick={() => onSelect?.(day.date)}
    >
      {content}
    </button>
  );
}
