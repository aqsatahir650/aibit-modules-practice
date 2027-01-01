'use client';

import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Sparkles } from 'lucide-react';
import common from '../styles/common.module.css';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatTime12h(hhmm) {
  if (!hhmm) return '';
  const [hStr, mStr] = String(hhmm).split(':');
  const h = Number(hStr);
  const m = Number(mStr || 0);
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function slotPeriod(hhmm) {
  const h = Number(String(hhmm || '09:00').split(':')[0]);
  if (h < 12) return 'Morning';
  if (h < 17) return 'Afternoon';
  return 'Evening';
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Reusable Professional Monthly Calendar & Categorized Time-Slot Picker.
 * Desktop: Open calendar on the left, categorized Morning / Afternoon / Evening slots on the right.
 * Mobile: Compact stacked layout with accessible indicators and legend.
 */
export function AvailabilityCalendar({
  visibleMonth, // YYYY-MM
  onMonthChange,
  calendarData = null, // { days: { 'YYYY-MM-DD': { status, slotCount } }, today, nextAvailableDate, earliestSlot }
  loadingCalendar = false,
  selectedDate,
  onSelectDate,
  slots = [],
  loadingSlots = false,
  selectedStartAt = null,
  onSelectSlot,
  holdPending = false,
  isTogetherMode = false,
  durationMinutes = 30,
  emptySlotContent = null,
  onFindNextAvailable = null,
}) {
  const [expandedSchedule, setExpandedSchedule] = useState(null);
  const [year, mon] = useMemo(() => {
    const parts = String(visibleMonth || new Date().toISOString().slice(0, 7)).split('-').map(Number);
    return [parts[0] || new Date().getUTCFullYear(), parts[1] || (new Date().getUTCMonth() + 1)];
  }, [visibleMonth]);

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(year, mon - 1, 1)).getUTCDay();
    const totalDays = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < firstDow; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) {
      cells.push(`${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return cells;
  }, [year, mon]);

  const groupedSlots = useMemo(() => {
    const groups = { Morning: [], Afternoon: [], Evening: [] };
    for (const sl of slots) {
      const p = slotPeriod(sl.localTime);
      groups[p].push(sl);
    }
    return groups;
  }, [slots]);

  const todayStr = calendarData?.today || new Date().toISOString().slice(0, 10);
  const earliestGlobal = calendarData?.earliestSlot || (slots.length > 0 ? slots[0] : null);
  const selectedSlotObj = useMemo(
    () => slots.find((s) => s.startAt === selectedStartAt) || null,
    [slots, selectedStartAt]
  );

  const getCellStyle = (dateStr, info, isSelected) => {
    const status = info?.status || (dateStr < todayStr ? 'past' : 'unknown');
    const base = {
      height: 40,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '0.8125rem',
      fontWeight: isSelected ? 700 : 500,
      cursor: status === 'past' || status === 'closed' || status === 'out_of_window' || status === 'booked' ? 'not-allowed' : 'pointer',
      position: 'relative',
      transition: 'background 0.12s ease, border-color 0.12s ease',
      background: 'transparent',
      color: 'var(--ub-text)',
      opacity: 1,
    };

    if (isSelected) {
      return { ...base, background: 'var(--ub-accent)', color: '#fff', borderColor: 'var(--ub-accent)' };
    }
    if (status === 'past' || status === 'out_of_window') {
      return { ...base, color: 'var(--ub-text-subtle)', opacity: 0.42 };
    }
    if (status === 'closed') {
      return { ...base, color: 'var(--ub-text-subtle)', background: 'var(--ub-surface-subtle)', textDecoration: 'line-through', opacity: 0.65 };
    }
    if (status === 'booked') {
      return { ...base, color: 'var(--ub-danger, #b91c1c)', background: 'rgba(220, 38, 38, 0.06)', opacity: 0.78 };
    }
    if (status === 'limited') {
      return { ...base, background: 'rgba(217, 119, 6, 0.1)', color: '#92400e', borderColor: 'rgba(217, 119, 6, 0.28)' };
    }
    if (status === 'available') {
      return { ...base, background: 'rgba(13, 148, 136, 0.08)', borderColor: 'rgba(13, 148, 136, 0.24)' };
    }
    return { ...base, borderColor: 'var(--ub-border)' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Quick Shortcuts */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className={common.btnSecondary}
            style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.8125rem' }}
            onClick={() => {
              onMonthChange(todayStr.slice(0, 7));
              onSelectDate(todayStr);
            }}
          >
            Today
          </button>
          {(onFindNextAvailable || calendarData?.nextAvailableDate) && (
            <button
              type="button"
              className={common.btnSecondary}
              style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.8125rem' }}
              onClick={() => {
                if (onFindNextAvailable) {
                  onFindNextAvailable();
                } else if (calendarData?.nextAvailableDate) {
                  onMonthChange(calendarData.nextAvailableDate.slice(0, 7));
                  onSelectDate(calendarData.nextAvailableDate);
                }
              }}
            >
              <CalendarIcon size={13} />
              Find Next Available Date
            </button>
          )}
        </div>
        {earliestGlobal && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--ub-accent)', fontWeight: 500 }}>
            <Sparkles size={13} />
            <span>
              Earliest: {calendarData?.nextAvailableDate || selectedDate} · {formatTime12h(earliestGlobal.localTime)}
            </span>
          </div>
        )}
      </div>

      {/* Responsive 2-column Calendar + Slots */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20, alignItems: 'start' }}>
        {/* Left: Open Monthly Calendar */}
        <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-md)', padding: 14, background: 'var(--ub-surface)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <button
              type="button"
              className={common.btnGhost}
              style={{ minHeight: 32, padding: 6 }}
              onClick={() => onMonthChange(shiftMonth(visibleMonth, -1))}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>
              {MONTH_NAMES[mon - 1]} {year}
            </div>
            <button
              type="button"
              className={common.btnGhost}
              style={{ minHeight: 32, padding: 6 }}
              onClick={() => onMonthChange(shiftMonth(visibleMonth, 1))}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center', marginBottom: 6 }}>
            {WEEKDAYS.map((w) => (
              <div key={w} style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--ub-text-subtle)', padding: '2px 0' }}>
                {w}
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, opacity: loadingCalendar ? 0.65 : 1 }}>
            {calendarCells.map((dateStr, idx) => {
              if (!dateStr) return <div key={`empty_${idx}`} />;
              const info = calendarData?.days?.[dateStr];
              const isSelected = dateStr === selectedDate;
              const disabled =
                info?.status === 'past' ||
                info?.status === 'closed' ||
                info?.status === 'out_of_window' ||
                dateStr < todayStr;
              const dayNum = Number(dateStr.slice(8, 10));
              const ariaStatus = info?.status === 'available'
                ? `${info.slotCount} slots available`
                : info?.status === 'limited'
                ? `Limited, ${info.slotCount} slots left`
                : info?.status === 'booked'
                ? 'Fully booked'
                : info?.status === 'closed'
                ? 'Closed'
                : info?.status === 'past'
                ? 'Past date'
                : '';
              return (
                <button
                  key={dateStr}
                  type="button"
                  disabled={disabled}
                  aria-label={`${dateStr}${ariaStatus ? `, ${ariaStatus}` : ''}`}
                  aria-pressed={isSelected}
                  style={getCellStyle(dateStr, info, isSelected)}
                  onClick={() => onSelectDate(dateStr)}
                >
                  <span>{dayNum}</span>
                  {!isSelected && info?.status === 'limited' && (
                    <span aria-hidden="true" style={{ width: 4, height: 4, borderRadius: '50%', background: '#d97706', marginTop: 1 }} />
                  )}
                  {!isSelected && info?.status === 'available' && (
                    <span aria-hidden="true" style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--ub-accent)', marginTop: 1 }} />
                  )}
                </button>
              );
            })}
          </div>

          {/* Compact Legend */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--ub-border)', fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'rgba(13, 148, 136, 0.35)' }} /> Available
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'rgba(217, 119, 6, 0.45)' }} /> Limited
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'rgba(220, 38, 38, 0.25)' }} /> Full
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--ub-border)' }} /> Closed
            </span>
          </div>
        </div>

        {/* Right: Categorized Morning / Afternoon / Evening Slots */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{selectedDate}</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--ub-text-muted)' }}>
              {loadingSlots ? 'Loading slots...' : `${slots.length} open ${slots.length === 1 ? 'time' : 'times'}`}
            </div>
          </div>

          {loadingSlots ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className={common.skeleton} style={{ height: 42 }} />
              ))}
            </div>
          ) : slots.length === 0 ? (
            emptySlotContent || (
              <div className={common.emptyBox} style={{ padding: 18 }}>
                No available times on {selectedDate}. Try another date from the calendar.
              </div>
            )
          ) : (
            ['Morning', 'Afternoon', 'Evening'].map((period) => {
              const list = groupedSlots[period];
              if (!list || list.length === 0) return null;
              return (
                <div key={period}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ub-text-subtle)', marginBottom: 8 }}>
                    {period} ({list.length})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(136px, 1fr))', gap: 8 }}>
                    {list.map((sl) => {
                      const isSelected = selectedStartAt === sl.startAt;
                      const startLabel = formatTime12h(sl.localTime);
                      const endLabel = sl.localEndTime
                        ? formatTime12h(sl.localEndTime)
                        : (() => {
                            const endMs = new Date(sl.startAt).getTime() + Number(sl.totalDurationMinutes || durationMinutes || 30) * 60000;
                            const [hh, mm] = String(sl.localTime || '09:00').split(':').map(Number);
                            const totalMin = hh * 60 + mm + Number(sl.totalDurationMinutes || durationMinutes || 30);
                            return formatTime12h(`${String(Math.floor(totalMin / 60) % 24).padStart(2, '0')}:${String(totalMin % 60).padStart(2, '0')}`);
                          })();
                      return (
                        <button
                          key={sl.startAt}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onSelectSlot(sl)}
                          style={{
                            padding: '9px 10px',
                            borderRadius: 8,
                            border: `1px solid ${isSelected ? 'var(--ub-accent)' : 'var(--ub-border)'}`,
                            background: isSelected ? 'var(--ub-accent)' : 'var(--ub-surface)',
                            color: isSelected ? '#fff' : 'var(--ub-text)',
                            cursor: 'pointer',
                            textAlign: 'center',
                            fontSize: '0.8125rem',
                            fontWeight: isSelected ? 600 : 500,
                            transition: 'all 0.12s ease',
                          }}
                        >
                          <div>{startLabel}</div>
                          <div style={{ fontSize: '0.6875rem', opacity: isSelected ? 0.9 : 0.65, marginTop: 1 }}>
                            to {endLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}

          {holdPending && (
            <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)' }}>
              Reserving selected time slot...
            </div>
          )}

          {/* Expandable Together multi-professional schedule breakdown */}
          {isTogetherMode && selectedSlotObj?.assignments?.length > 1 && (
            <div style={{ border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)', padding: '10px 12px', background: 'var(--ub-surface-subtle)' }}>
              <button
                type="button"
                onClick={() => setExpandedSchedule((prev) => (prev === selectedSlotObj.startAt ? null : selectedSlotObj.startAt))}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  cursor: 'pointer',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  color: 'var(--ub-text)',
                }}
              >
                <span>
                  Coordinated Visit ({formatTime12h(selectedSlotObj.localTime)} – {formatTime12h(selectedSlotObj.localEndTime)})
                </span>
                {expandedSchedule === selectedSlotObj.startAt ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {expandedSchedule !== null && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.78rem' }}>
                  {selectedSlotObj.assignments.map((a, idx) => (
                    <div key={`${a.serviceId}_${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>
                        <strong>{formatTime12h(a.localTime)} – {formatTime12h(a.localEndTime)}</strong> · {a.serviceName}
                      </span>
                      <span style={{ color: 'var(--ub-text-muted)' }}>
                        {a.staffName || 'Assigned'}{a.autoAssigned ? ' (Auto)' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
