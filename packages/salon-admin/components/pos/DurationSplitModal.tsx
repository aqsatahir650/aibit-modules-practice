'use client';

import { useMemo, useState } from 'react';
import { formatMinutesAsDuration } from '@/lib/offer-booking-rules';
import {
  DEFAULT_OPEN_MINUTES,
  packLinesIntoDays,
  type PackedServiceLine,
} from '@/lib/pos/openHoursOverflow';
import type { OrderLine } from '@/lib/pos/types';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  lines: OrderLine[];
  initialTotalDays?: number;
  openMinutes?: number;
  onConfirm: (result: { lines: PackedServiceLine[]; totalDays: number }) => void;
};

/**
 * Split planner UI — website DurationSplitModal parity for POS free-form overflow.
 */
export function DurationSplitModal({
  isOpen,
  onClose,
  lines: initialLines = [],
  initialTotalDays = 2,
  openMinutes: openMinutesProp,
  onConfirm,
}: Props) {
  const openMinutes = Math.max(1, Math.floor(Number(openMinutesProp) || DEFAULT_OPEN_MINUTES));
  const [totalDays, setTotalDays] = useState(() => Math.max(2, Math.min(7, initialTotalDays || 2)));
  const [services, setServices] = useState<PackedServiceLine[]>(() => {
    const list = Array.isArray(initialLines) ? initialLines : [];
    const packed = packLinesIntoDays(list, openMinutes);
    return packed.lines.map((s) => ({
      ...s,
      day_number: Math.max(1, Math.min(Math.max(2, packed.totalDays), Number(s.day_number) || 1)),
    }));
  });
  const [moveError, setMoveError] = useState('');

  const dayStats = useMemo(
    () =>
      Array.from({ length: totalDays }).map((_, i) => {
        const dayNum = i + 1;
        const dayServices = services.filter((s) => (Number(s.day_number) || 1) === dayNum);
        const usedMinutes = dayServices.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
        const leftMinutes = Math.max(0, openMinutes - usedMinutes);
        return {
          dayNum,
          services: dayServices,
          usedMinutes,
          leftMinutes,
          isOver: usedMinutes > openMinutes,
          isEmpty: dayServices.length === 0,
        };
      }),
    [services, totalDays, openMinutes]
  );

  if (!isOpen) return null;

  const anyOverCapacity = dayStats.some((d) => d.isOver);
  const anyEmptyDay = dayStats.some((d) => d.isEmpty);
  const canContinue = !anyOverCapacity && !anyEmptyDay;

  const handleChipClick = (serviceId: string, targetDayNum: number) => {
    const service = services.find((s) => s.serviceId === serviceId);
    if (!service) return;
    const currentDay = Number(service.day_number) || 1;
    if (currentDay === targetDayNum) return;

    const serviceDuration = service.durationMinutes || 0;
    const targetDayStat = dayStats.find((d) => d.dayNum === targetDayNum);
    const targetUsed = targetDayStat ? targetDayStat.usedMinutes : 0;
    const projectedUsed = targetUsed + serviceDuration;

    if (projectedUsed > openMinutes) {
      setMoveError(
        `This day needs ${formatMinutesAsDuration(projectedUsed)}, but the open window is only ${formatMinutesAsDuration(openMinutes)}. Move a service to another day.`
      );
      return;
    }

    setMoveError('');
    setServices((prev) =>
      prev.map((s) => (s.serviceId === serviceId ? { ...s, day_number: targetDayNum } : s))
    );
  };

  const handleAddDay = () => {
    if (totalDays >= 7) return;
    setTotalDays((prev) => prev + 1);
    setMoveError('');
  };

  const handleRemoveDay = (dayNumToRemove: number) => {
    if (totalDays <= 2) return;
    setServices((prev) =>
      prev.map((s) => {
        const d = Number(s.day_number) || 1;
        if (d === dayNumToRemove) return { ...s, day_number: 1 };
        if (d > dayNumToRemove) return { ...s, day_number: d - 1 };
        return s;
      })
    );
    setTotalDays((prev) => prev - 1);
    setMoveError('');
  };

  const handleContinue = () => {
    if (!canContinue) return;
    onConfirm({ lines: services, totalDays });
  };

  return (
    <div className="pos-split-overlay" role="dialog" aria-modal="true" aria-labelledby="pos-split-title">
      <button type="button" className="pos-split-backdrop" aria-label="Close" onClick={onClose} />
      <div className="pos-split-modal">
        <header className="pos-split-header">
          <div>
            <h2 id="pos-split-title">Split across days</h2>
            <p>Choose which services go on each day. You will pick dates and times next.</p>
          </div>
          <button type="button" className="pos-split-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="pos-split-banner">
          Salon open window used for checks: <strong>{formatMinutesAsDuration(openMinutes)}</strong>
        </div>

        {moveError ? (
          <div className="pos-split-error" role="alert">
            {moveError}
          </div>
        ) : null}

        <div className="pos-split-body">
          {dayStats.map((day) => {
            const pct =
              openMinutes > 0 ? Math.min(100, Math.round((day.usedMinutes / openMinutes) * 100)) : 100;
            return (
              <div
                key={day.dayNum}
                className={`pos-split-day ${day.isOver ? 'over' : ''} ${day.isEmpty ? 'empty' : ''}`}
              >
                <div className="pos-split-day-head">
                  <strong>Day {day.dayNum}</strong>
                  {totalDays > 2 ? (
                    <button type="button" className="pos-split-remove-day" onClick={() => handleRemoveDay(day.dayNum)}>
                      − Remove day
                    </button>
                  ) : null}
                </div>
                <div className="pos-split-day-meta">
                  <span>
                    {formatMinutesAsDuration(day.usedMinutes)} used · {formatMinutesAsDuration(openMinutes)} open ·{' '}
                    {formatMinutesAsDuration(day.leftMinutes)} left
                  </span>
                  {day.isOver ? (
                    <span className="over-label">
                      Over by {formatMinutesAsDuration(day.usedMinutes - openMinutes)}
                    </span>
                  ) : null}
                </div>
                <div className="pos-split-bar">
                  <div
                    className={`pos-split-bar-fill ${day.isOver ? 'over' : pct > 85 ? 'warn' : 'ok'}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="pos-split-services">
                  {day.services.length === 0 ? (
                    <div className="pos-split-empty-day">
                      Day {day.dayNum} is empty. Move a service here or remove the day.
                    </div>
                  ) : (
                    day.services.map((service) => {
                      const currentDay = Number(service.day_number) || 1;
                      return (
                        <div key={service.serviceId} className="pos-split-service">
                          <div>
                            <b>{service.name}</b>
                            <small>{formatMinutesAsDuration(service.durationMinutes)}</small>
                          </div>
                          <div className="pos-split-chips">
                            {Array.from({ length: totalDays }).map((_, dIdx) => {
                              const targetDNum = dIdx + 1;
                              const isActive = currentDay === targetDNum;
                              return (
                                <button
                                  key={targetDNum}
                                  type="button"
                                  className={`pos-split-chip ${isActive ? 'active' : ''}`}
                                  onClick={() => handleChipClick(service.serviceId, targetDNum)}
                                >
                                  D{targetDNum}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}

          {totalDays < 7 ? (
            <button type="button" className="pos-split-add-day" onClick={handleAddDay}>
              + Add day
            </button>
          ) : null}
        </div>

        <footer className="pos-split-footer">
          {anyEmptyDay ? (
            <div className="pos-split-footer-warn">Every day must have at least one service assigned.</div>
          ) : null}
          {anyOverCapacity ? (
            <div className="pos-split-footer-warn">
              One or more days exceed the salon open window. Move services to balance the schedule.
            </div>
          ) : null}
          <button type="button" className="primary-btn" disabled={!canContinue} onClick={handleContinue}>
            Continue to pick times
          </button>
        </footer>
      </div>
    </div>
  );
}
