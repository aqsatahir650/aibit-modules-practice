import React, { useState } from 'react';
import { Plus, Trash2, AlertTriangle } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton, BookingInput, BookingModal, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useAvailability, useResources } from '../../shared/hooks/useBookingHooks.js';

export function HolidayManager() {
  const { labels, notify } = useBookingContext();
  const { holidays, loading, addHoliday, removeHoliday } = useAvailability();
  const { resources } = useResources();
  const [modalOpen, setModalOpen] = useState(false);
  const [conflictAlert, setConflictAlert] = useState([]);
  const [form, setForm] = useState({ title: '', block_date: '', resource_id: '', start_time: '', end_time: '', reason: '' });

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const res = await addHoliday({
        title: form.title,
        block_date: form.block_date,
        resource_id: form.resource_id ? Number(form.resource_id) : null,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        reason: form.reason || null,
      });
      setConflictAlert(res?.affectedBookings || []);
      notify('Holiday / closure added', 'success');
      setModalOpen(false);
      setForm({ title: '', block_date: '', resource_id: '', start_time: '', end_time: '', reason: '' });
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Holidays & Blocked Dates</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Configure business closures or resource-specific unavailable dates.
          </p>
        </div>
        <BookingButton onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>Add Closure</span>
        </BookingButton>
      </div>

      {conflictAlert.length > 0 && (
        <div
          className="p-4 border flex items-start gap-3 text-sm"
          style={{
            borderColor: 'var(--booking-warning)',
            backgroundColor: 'var(--booking-surface)',
            borderRadius: 'var(--booking-card-radius)',
          }}
        >
          <AlertTriangle className="w-5 h-5 shrink-0" style={{ color: 'var(--booking-warning)' }} />
          <div>
            <p className="font-semibold">Existing Confirmed Bookings Affected</p>
            <p className="text-xs mt-1" style={{ color: 'var(--booking-text-secondary)' }}>
              {conflictAlert.length} active booking(s) overlap this closure:{' '}
              {conflictAlert.map((b) => b.booking_reference).join(', ')}. Review and reschedule them if necessary.
            </p>
          </div>
        </div>
      )}

      {loading ? (
        <SkeletonList rows={3} />
      ) : holidays.length === 0 ? (
        <EmptyState title="No holidays or blocked dates" description="Add public holidays or maintenance windows to automatically block affected slots." />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Title</th>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Scope</th>
                <th className="py-3 px-4 font-medium">Window</th>
                <th className="py-3 px-4 font-medium text-right">Remove</th>
              </tr>
            </thead>
            <tbody>
              {holidays.map((h) => (
                <tr key={h.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 font-medium">{h.title}</td>
                  <td className="py-3 px-4 booking-tabular">{String(h.block_date).slice(0, 10)}</td>
                  <td className="py-3 px-4 text-xs">{h.resource_name || 'Business-Wide'}</td>
                  <td className="py-3 px-4 booking-tabular text-xs">
                    {h.start_time ? `${String(h.start_time).slice(0, 5)} – ${String(h.end_time).slice(0, 5)}` : 'Full Day'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => removeHoliday(h.id).then(() => notify('Closure removed', 'info'))}
                      className="p-1.5 rounded hover:opacity-80"
                      style={{ color: 'var(--booking-danger)' }}
                      aria-label={`Delete ${h.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BookingModal open={modalOpen} onClose={() => setModalOpen(false)} title="Add Holiday / Blocked Date">
        <form onSubmit={handleSave} className="space-y-4">
          <BookingInput id="hol-title" label="Title" required placeholder="e.g. Public Holiday" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="hol-date" label="Date" type="date" required value={form.block_date} onChange={(e) => setForm({ ...form, block_date: e.target.value })} />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="hol-res" className="text-sm font-medium">{labels.resource} Scope</label>
              <select id="hol-res" value={form.resource_id} onChange={(e) => setForm({ ...form, resource_id: e.target.value })} className="booking-input px-3 py-2 text-sm">
                <option value="">Business-Wide Closure</option>
                {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="hol-s" label="Start Time (optional)" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            <BookingInput id="hol-e" label="End Time (optional)" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save Closure</BookingButton>
          </div>
        </form>
      </BookingModal>
    </div>
  );
}
