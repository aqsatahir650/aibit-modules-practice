import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatTimeStr } from '../../core/localization/formatters.js';
import { BookingButton, BookingInput, BookingModal, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useAvailability, useResources } from '../../shared/hooks/useBookingHooks.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function AvailabilityManager() {
  const { regional, labels, notify } = useBookingContext();
  const { windows, breaks, loading, addWindow, updateWindow, addBreak, removeBreak } = useAvailability();
  const { resources } = useResources();
  const [winModal, setWinModal] = useState(false);
  const [brkModal, setBrkModal] = useState(false);
  const [winForm, setWinForm] = useState({ resource_id: '', day_of_week: 1, start_time: '09:00', end_time: '17:00' });
  const [brkForm, setBrkForm] = useState({ resource_id: '', day_of_week: 1, start_time: '13:00', end_time: '14:00', label: 'Lunch Break' });

  const handleAddWindow = async (e) => {
    e.preventDefault();
    try {
      await addWindow({
        resource_id: winForm.resource_id ? Number(winForm.resource_id) : null,
        day_of_week: Number(winForm.day_of_week),
        start_time: winForm.start_time,
        end_time: winForm.end_time,
      });
      notify('Working schedule added', 'success');
      setWinModal(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleAddBreak = async (e) => {
    e.preventDefault();
    try {
      await addBreak({
        resource_id: brkForm.resource_id ? Number(brkForm.resource_id) : null,
        day_of_week: Number(brkForm.day_of_week),
        start_time: brkForm.start_time,
        end_time: brkForm.end_time,
        label: brkForm.label,
      });
      notify('Break period added', 'success');
      setBrkModal(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  if (loading) return <SkeletonList rows={5} />;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Working Hours & Breaks</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Time slots are generated automatically from these schedules ({regional.timezone}).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <BookingButton variant="secondary" onClick={() => setBrkModal(true)}>
            <Plus className="w-4 h-4" />
            <span>Add Break</span>
          </BookingButton>
          <BookingButton onClick={() => setWinModal(true)}>
            <Plus className="w-4 h-4" />
            <span>Add Working Window</span>
          </BookingButton>
        </div>
      </div>

      <div className="booking-card overflow-x-auto">
        <div className="px-4 py-3 border-b font-semibold text-sm" style={{ borderColor: 'var(--booking-border)' }}>
          Weekly Working Schedules
        </div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
              <th className="py-3 px-4 font-medium">Scope</th>
              <th className="py-3 px-4 font-medium">Day</th>
              <th className="py-3 px-4 font-medium">Hours</th>
              <th className="py-3 px-4 font-medium">Active</th>
            </tr>
          </thead>
          <tbody>
            {windows.map((w) => {
              const resName = w.resource_id ? resources.find((r) => r.id === w.resource_id)?.name || `#${w.resource_id}` : 'Business-Wide Default';
              return (
                <tr key={w.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 font-medium">{resName}</td>
                  <td className="py-3 px-4">{DAYS[w.day_of_week]}</td>
                  <td className="py-3 px-4 booking-tabular">
                    {formatTimeStr(w.start_time, regional.timeFormat)} – {formatTimeStr(w.end_time, regional.timeFormat)}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => updateWindow(w.id, { is_available: !w.is_available }).then(() => notify('Schedule updated', 'info'))}
                      className="text-xs font-medium underline"
                      style={{ color: w.is_available ? 'var(--booking-success)' : 'var(--booking-text-secondary)' }}
                    >
                      {w.is_available ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="booking-card overflow-x-auto">
        <div className="px-4 py-3 border-b font-semibold text-sm" style={{ borderColor: 'var(--booking-border)' }}>
          Scheduled Breaks
        </div>
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
              <th className="py-3 px-4 font-medium">Label</th>
              <th className="py-3 px-4 font-medium">Scope</th>
              <th className="py-3 px-4 font-medium">Day</th>
              <th className="py-3 px-4 font-medium">Window</th>
              <th className="py-3 px-4 font-medium text-right">Remove</th>
            </tr>
          </thead>
          <tbody>
            {breaks.map((b) => (
              <tr key={b.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                <td className="py-3 px-4 font-medium">{b.label || 'Break'}</td>
                <td className="py-3 px-4 text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                  {b.resource_id ? resources.find((r) => r.id === b.resource_id)?.name : 'All Resources'}
                </td>
                <td className="py-3 px-4">{DAYS[b.day_of_week]}</td>
                <td className="py-3 px-4 booking-tabular">
                  {formatTimeStr(b.start_time, regional.timeFormat)} – {formatTimeStr(b.end_time, regional.timeFormat)}
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => removeBreak(b.id).then(() => notify('Break removed', 'info'))}
                    className="p-1.5 rounded hover:opacity-80"
                    style={{ color: 'var(--booking-danger)' }}
                    aria-label="Remove break"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BookingModal open={winModal} onClose={() => setWinModal(false)} title="Add Working Hours">
        <form onSubmit={handleAddWindow} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="win-res" className="text-sm font-medium">{labels.resource} Scope</label>
            <select id="win-res" value={winForm.resource_id} onChange={(e) => setWinForm({ ...winForm, resource_id: e.target.value })} className="booking-input px-3 py-2 text-sm">
              <option value="">Business-Wide Default</option>
              {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="win-day" className="text-sm font-medium">Day of Week</label>
            <select id="win-day" value={winForm.day_of_week} onChange={(e) => setWinForm({ ...winForm, day_of_week: e.target.value })} className="booking-input px-3 py-2 text-sm">
              {DAYS.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="win-s" label="Start Time" type="time" required value={winForm.start_time} onChange={(e) => setWinForm({ ...winForm, start_time: e.target.value })} />
            <BookingInput id="win-e" label="End Time" type="time" required value={winForm.end_time} onChange={(e) => setWinForm({ ...winForm, end_time: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setWinModal(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save Window</BookingButton>
          </div>
        </form>
      </BookingModal>

      <BookingModal open={brkModal} onClose={() => setBrkModal(false)} title="Add Break Period">
        <form onSubmit={handleAddBreak} className="space-y-4">
          <BookingInput id="brk-lbl" label="Label" required value={brkForm.label} onChange={(e) => setBrkForm({ ...brkForm, label: e.target.value })} />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="brk-res" className="text-sm font-medium">{labels.resource}</label>
              <select id="brk-res" value={brkForm.resource_id} onChange={(e) => setBrkForm({ ...brkForm, resource_id: e.target.value })} className="booking-input px-3 py-2 text-sm">
                <option value="">All Resources</option>
                {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="brk-day" className="text-sm font-medium">Day</label>
              <select id="brk-day" value={brkForm.day_of_week} onChange={(e) => setBrkForm({ ...brkForm, day_of_week: e.target.value })} className="booking-input px-3 py-2 text-sm">
                {DAYS.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="brk-s" label="Start Time" type="time" required value={brkForm.start_time} onChange={(e) => setBrkForm({ ...brkForm, start_time: e.target.value })} />
            <BookingInput id="brk-e" label="End Time" type="time" required value={brkForm.end_time} onChange={(e) => setBrkForm({ ...brkForm, end_time: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setBrkModal(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save Break</BookingButton>
          </div>
        </form>
      </BookingModal>
    </div>
  );
}
