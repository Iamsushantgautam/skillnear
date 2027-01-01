import React from 'react';
import { Clock } from 'lucide-react';
import Button from '../ui/Button';

const ORDERED_DAYS = [
  { dayOfWeek: 1, label: 'Monday', short: 'Mon' },
  { dayOfWeek: 2, label: 'Tuesday', short: 'Tue' },
  { dayOfWeek: 3, label: 'Wednesday', short: 'Wed' },
  { dayOfWeek: 4, label: 'Thursday', short: 'Thu' },
  { dayOfWeek: 5, label: 'Friday', short: 'Fri' },
  { dayOfWeek: 6, label: 'Saturday', short: 'Sat' },
  { dayOfWeek: 0, label: 'Sunday', short: 'Sun' },
];

export const DEFAULT_WEEKLY_SCHEDULE = ORDERED_DAYS.map((d) => ({
  dayOfWeek: d.dayOfWeek,
  isAvailable: d.dayOfWeek !== 0,
  startHour: d.dayOfWeek === 6 ? '10:00' : '09:00',
  endHour: d.dayOfWeek === 6 ? '18:00' : '19:00',
}));

const toMinutes = (hhmm = '') => {
  const m = String(hhmm).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

const formatDuration = (startHour, endHour) => {
  const s = toMinutes(startHour);
  const e = toMinutes(endHour);
  if (s === null || e === null || e <= s) return 'Invalid range';
  const diff = e - s;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return mins ? `${hrs}h ${mins}m` : `${hrs}h`;
};

const StepWorkingTime = ({ weeklySchedule = [], setWeeklySchedule }) => {
  const byDay = new Map();
  for (const def of DEFAULT_WEEKLY_SCHEDULE) {
    byDay.set(def.dayOfWeek, { ...def });
  }
  for (const item of weeklySchedule) {
    const d = Number(item?.dayOfWeek);
    if (byDay.has(d)) {
      byDay.set(d, {
        dayOfWeek: d,
        isAvailable: Boolean(item.isAvailable),
        startHour: item.startHour || '09:00',
        endHour: item.endHour || '19:00',
      });
    }
  }

  const ordered = ORDERED_DAYS.map((meta) => ({ ...meta, ...byDay.get(meta.dayOfWeek) }));
  const openCount = ordered.filter((d) => d.isAvailable).length;

  const updateDay = (dayOfWeek, patch) => {
    const next = ORDERED_DAYS.map((meta) => {
      const current = byDay.get(meta.dayOfWeek);
      return meta.dayOfWeek === dayOfWeek ? { ...current, ...patch } : current;
    });
    setWeeklySchedule(next);
  };

  const applyPreset = (preset) => {
    const mon = byDay.get(1) || { startHour: '09:00', endHour: '19:00' };
    const next = ORDERED_DAYS.map((meta) => {
      const current = byDay.get(meta.dayOfWeek);
      if (preset === 'weekdays') {
        const open = meta.dayOfWeek >= 1 && meta.dayOfWeek <= 5;
        return { ...current, isAvailable: open, startHour: '09:00', endHour: '19:00' };
      }
      if (preset === 'mon_sat') {
        const open = meta.dayOfWeek !== 0;
        return { ...current, isAvailable: open, startHour: '09:00', endHour: '19:00' };
      }
      if (preset === 'all_days') {
        return { ...current, isAvailable: true, startHour: '09:00', endHour: '19:00' };
      }
      if (preset === 'copy_monday') {
        return current.isAvailable
          ? { ...current, startHour: mon.startHour, endHour: mon.endHour }
          : current;
      }
      return current;
    });
    setWeeklySchedule(next);
  };

  return (
    <div className="dash-stack" style={{ gap: 'var(--space-4)' }}>
      <section className="po-section">
        <div className="po-section__head">
          <div>
            <h2 className="po-section__title">
              <Clock
                size={17}
                style={{ verticalAlign: '-3px', marginRight: 6 }}
                aria-hidden="true"
              />
              Working time &amp; weekly availability *
            </h2>
            <p className="po-section__desc">
              Choose the days and hours when customers can book your services and consultations. You can update this anytime after approval.
            </p>
          </div>
          <span className="pm-pill">{openCount} {openCount === 1 ? 'day' : 'days'} open</span>
        </div>

        <div className="po-preset-row" role="group" aria-label="Schedule quick presets">
          <Button variant="outline" size="sm" onClick={() => applyPreset('mon_sat')}>
            Mon–Sat (09:00–19:00)
          </Button>
          <Button variant="outline" size="sm" onClick={() => applyPreset('weekdays')}>
            Mon–Fri (09:00–19:00)
          </Button>
          <Button variant="outline" size="sm" onClick={() => applyPreset('all_days')}>
            All 7 days
          </Button>
          <Button variant="ghost" size="sm" onClick={() => applyPreset('copy_monday')}>
            Copy Monday hours
          </Button>
        </div>

        <div className="po-schedule-list">
          {ordered.map((day) => {
            const s = toMinutes(day.startHour);
            const e = toMinutes(day.endHour);
            const isInvalid = day.isAvailable && (s === null || e === null || e <= s);

            return (
              <div
                key={day.dayOfWeek}
                className={`po-schedule-row${day.isAvailable ? ' is-open' : ''}${isInvalid ? ' is-invalid' : ''}`}
              >
                <div className="po-schedule-day">
                  <label className="checkbox-row checkbox-row--compact" style={{ margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={day.isAvailable}
                      onChange={(ev) => updateDay(day.dayOfWeek, { isAvailable: ev.target.checked })}
                    />
                    <span className="po-schedule-day__label">{day.label}</span>
                  </label>
                  {!day.isAvailable && (
                    <span className="po-schedule-off">Day off</span>
                  )}
                </div>

                <div className="po-schedule-times">
                  <div className="po-schedule-time-field">
                    <label htmlFor={`wt-start-${day.dayOfWeek}`} className="dash-field__label">
                      Start
                    </label>
                    <input
                      id={`wt-start-${day.dayOfWeek}`}
                      type="time"
                      className="dash-input"
                      disabled={!day.isAvailable}
                      value={day.startHour}
                      onChange={(ev) => updateDay(day.dayOfWeek, { startHour: ev.target.value })}
                    />
                  </div>
                  <div className="po-schedule-time-field">
                    <label htmlFor={`wt-end-${day.dayOfWeek}`} className="dash-field__label">
                      End
                    </label>
                    <input
                      id={`wt-end-${day.dayOfWeek}`}
                      type="time"
                      className="dash-input"
                      disabled={!day.isAvailable}
                      value={day.endHour}
                      onChange={(ev) => updateDay(day.dayOfWeek, { endHour: ev.target.value })}
                    />
                  </div>
                  <span
                    className={`po-schedule-duration${isInvalid ? ' is-error' : ''}`}
                    aria-live="polite"
                  >
                    {day.isAvailable ? formatDuration(day.startHour, day.endHour) : 'Closed'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {openCount === 0 && (
          <p className="sn-field-error" role="alert" style={{ margin: 0 }}>
            Please enable at least one working day to continue.
          </p>
        )}
      </section>
    </div>
  );
};

export default StepWorkingTime;
