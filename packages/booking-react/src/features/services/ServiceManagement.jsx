import React, { useState } from 'react';
import { Plus, Edit2, Power } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency } from '../../core/localization/formatters.js';
import { BookingButton, BookingInput, BookingModal, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useResources, useServices } from '../../shared/hooks/useBookingHooks.js';

export function ServiceManagement() {
  const { labels, regional, notify } = useBookingContext();
  const { services, categories, loading, createService, updateService, removeService } = useServices({ includeInactive: true });
  const { resources } = useResources({ includeInactive: false });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '', category_id: '', description: '', duration_minutes: 60,
    price_major: 5000, buffer_before_minutes: 0, buffer_after_minutes: 15,
    booking_mode: 'appointment', resource_ids: [],
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '', category_id: categories[0]?.id || '', description: '', duration_minutes: 60,
      price_major: 5000, buffer_before_minutes: 0, buffer_after_minutes: 15,
      booking_mode: 'appointment', resource_ids: resources.map((r) => r.id),
    });
    setModalOpen(true);
  };

  const openEdit = (svc) => {
    setEditing(svc);
    setForm({
      name: svc.name,
      category_id: svc.category_id || '',
      description: svc.description || '',
      duration_minutes: svc.duration_minutes,
      price_major: (svc.price_minor_units || 0) / 100,
      buffer_before_minutes: svc.buffer_before_minutes ?? 0,
      buffer_after_minutes: svc.buffer_after_minutes ?? 15,
      booking_mode: svc.booking_mode || 'appointment',
      resource_ids: svc.resource_ids || [],
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        name: form.name,
        category_id: form.category_id ? Number(form.category_id) : null,
        description: form.description,
        duration_minutes: Number(form.duration_minutes),
        price_minor_units: Math.round(Number(form.price_major) * 100),
        currency: regional.currency || 'PKR',
        buffer_before_minutes: Number(form.buffer_before_minutes || 0),
        buffer_after_minutes: Number(form.buffer_after_minutes || 0),
        booking_mode: form.booking_mode,
        resource_ids: form.resource_ids,
      };
      if (editing) {
        await updateService(editing.id, payload);
        notify(`${labels.service} updated`, 'success');
      } else {
        await createService(payload);
        notify(`${labels.service} created`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const toggleResource = (id) => {
    setForm((prev) => ({
      ...prev,
      resource_ids: prev.resource_ids.includes(id)
        ? prev.resource_ids.filter((x) => x !== id)
        : [...prev.resource_ids, id],
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{labels.services}</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Configure offerings, pricing, durations, buffer windows, and eligible {labels.resources?.toLowerCase()}.
          </p>
        </div>
        <BookingButton onClick={openCreate}>
          <Plus className="w-4 h-4" />
          <span>Add {labels.service}</span>
        </BookingButton>
      </div>

      {loading ? (
        <SkeletonList rows={4} />
      ) : services.length === 0 ? (
        <EmptyState title={`No ${labels.services?.toLowerCase()} yet`} description={`Create your first ${labels.service?.toLowerCase()} to start accepting bookings.`} />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">{labels.service}</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium">Duration</th>
                <th className="py-3 px-4 font-medium">Buffer</th>
                <th className="py-3 px-4 font-medium text-right">Price</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4">
                    <div className="font-medium">{s.name}</div>
                    <div className="text-xs truncate max-w-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                      {s.description}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{s.category_name || 'General'}</td>
                  <td className="py-3 px-4 booking-tabular">{s.duration_minutes} min</td>
                  <td className="py-3 px-4 booking-tabular text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {s.buffer_before_minutes || 0}m / {s.buffer_after_minutes || 0}m
                  </td>
                  <td className="py-3 px-4 text-right booking-tabular font-medium">
                    {formatCurrency(s.price_minor_units, s.currency || regional.currency, regional.locale)}
                  </td>
                  <td className="py-3 px-4">
                    <span className="text-xs font-medium" style={{ color: s.is_active ? 'var(--booking-success)' : 'var(--booking-text-secondary)' }}>
                      {s.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button type="button" onClick={() => openEdit(s)} className="p-1.5 rounded hover:opacity-80" aria-label={`Edit ${s.name}`}>
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => (s.is_active ? removeService(s.id) : updateService(s.id, { is_active: true }))
                          .then(() => notify(s.is_active ? 'Service deactivated' : 'Service activated', 'info'))
                          .catch((e) => notify(e.message, 'error'))}
                        className="p-1.5 rounded hover:opacity-80"
                        aria-label={`Toggle ${s.name}`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <BookingModal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${labels.service}` : `New ${labels.service}`}>
        <form onSubmit={handleSave} className="space-y-4">
          <BookingInput id="svc-name" label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="svc-cat" className="text-sm font-medium">Category</label>
              <select id="svc-cat" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="booking-input px-3 py-2 text-sm">
                <option value="">Uncategorized</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="svc-mode" className="text-sm font-medium">Booking Strategy</label>
              <select id="svc-mode" value={form.booking_mode} onChange={(e) => setForm({ ...form, booking_mode: e.target.value })} className="booking-input px-3 py-2 text-sm">
                <option value="appointment">Appointment-based</option>
                <option value="fixed_duration">Fixed-duration</option>
                <option value="capacity">Capacity-based</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="svc-desc" className="text-sm font-medium">Description</label>
            <textarea id="svc-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="booking-input px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="svc-dur" label="Duration (min)" type="number" min={5} required value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })} />
            <BookingInput id="svc-price" label={`Price (${regional.currency})`} type="number" min={0} value={form.price_major} onChange={(e) => setForm({ ...form, price_major: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <BookingInput id="svc-buf-b" label="Buffer Before (min)" type="number" min={0} value={form.buffer_before_minutes} onChange={(e) => setForm({ ...form, buffer_before_minutes: e.target.value })} />
            <BookingInput id="svc-buf-a" label="Buffer After (min)" type="number" min={0} value={form.buffer_after_minutes} onChange={(e) => setForm({ ...form, buffer_after_minutes: e.target.value })} />
          </div>
          <div className="space-y-2">
            <span className="text-sm font-medium">Eligible {labels.resources}</span>
            <div className="flex flex-wrap gap-2">
              {resources.map((r) => {
                const active = form.resource_ids.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleResource(r.id)}
                    className="px-3 py-1.5 text-xs font-medium border"
                    style={{
                      borderColor: active ? 'var(--booking-primary)' : 'var(--booking-border)',
                      backgroundColor: active ? 'var(--booking-primary)' : 'var(--booking-surface)',
                      color: active ? '#ffffff' : 'var(--booking-text)',
                      borderRadius: 'var(--booking-button-radius)',
                    }}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save {labels.service}</BookingButton>
          </div>
        </form>
      </BookingModal>
    </div>
  );
}
