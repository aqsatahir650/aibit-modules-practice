import React, { useState } from 'react';
import { Plus, Edit2, Power } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton, BookingInput, BookingModal, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useResources, useServices } from '../../shared/hooks/useBookingHooks.js';

export function ResourceManagement() {
  const { labels, notify } = useBookingContext();
  const { resources, resourceTypes, loading, createResource, updateResource, removeResource } = useResources({ includeInactive: true });
  const { services } = useServices();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', resource_type_id: '', email: '', description: '', capacity: 1, service_ids: [] });

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', resource_type_id: resourceTypes[0]?.id || '', email: '', description: '', capacity: 1, service_ids: services.map((s) => s.id) });
    setModalOpen(true);
  };

  const openEdit = (r) => {
    setEditing(r);
    setForm({
      name: r.name,
      resource_type_id: r.resource_type_id || '',
      email: r.email || '',
      description: r.description || '',
      capacity: r.capacity || 1,
      service_ids: r.service_ids || [],
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        resource_type_id: form.resource_type_id ? Number(form.resource_type_id) : null,
        capacity: Math.max(1, Number(form.capacity || 1)),
      };
      if (editing) {
        await updateResource(editing.id, payload);
        notify(`${labels.resource} updated`, 'success');
      } else {
        await createResource(payload);
        notify(`${labels.resource} created`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{labels.resources}</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Manage staff, consultants, rooms, or equipment and assign eligible {labels.services?.toLowerCase()}.
          </p>
        </div>
        <BookingButton onClick={openCreate}>
          <Plus className="w-4 h-4" />
          <span>Add {labels.resource}</span>
        </BookingButton>
      </div>

      {loading ? (
        <SkeletonList rows={4} />
      ) : resources.length === 0 ? (
        <EmptyState title={`No ${labels.resources?.toLowerCase()} yet`} description={`Add a ${labels.resource?.toLowerCase()} to enable scheduling.`} />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium">Capacity</th>
                <th className="py-3 px-4 font-medium">Assigned {labels.services}</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {resources.map((r) => (
                <tr key={r.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4">
                    <div className="font-medium">{r.name}</div>
                    {r.email && <div className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{r.email}</div>}
                  </td>
                  <td className="py-3 px-4 text-xs">{r.resource_type_label || 'General'}</td>
                  <td className="py-3 px-4 booking-tabular">{r.capacity}</td>
                  <td className="py-3 px-4 booking-tabular text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {(r.service_ids || []).length} assigned
                  </td>
                  <td className="py-3 px-4">
                    <span className="text-xs font-medium" style={{ color: r.is_active ? 'var(--booking-success)' : 'var(--booking-text-secondary)' }}>
                      {r.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button type="button" onClick={() => openEdit(r)} className="p-1.5 rounded hover:opacity-80" aria-label={`Edit ${r.name}`}>
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => (r.is_active ? removeResource(r.id) : updateResource(r.id, { is_active: true }))
                          .then(() => notify(r.is_active ? 'Resource deactivated' : 'Resource activated', 'info'))
                          .catch((e) => notify(e.message, 'error'))}
                        className="p-1.5 rounded hover:opacity-80"
                        aria-label={`Toggle ${r.name}`}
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

      <BookingModal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit ${labels.resource}` : `New ${labels.resource}`}>
        <form onSubmit={handleSave} className="space-y-4">
          <BookingInput id="res-name" label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="res-type" className="text-sm font-medium">Resource Type</label>
              <select id="res-type" value={form.resource_type_id} onChange={(e) => setForm({ ...form, resource_type_id: e.target.value })} className="booking-input px-3 py-2 text-sm">
                <option value="">General</option>
                {resourceTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.label}</option>)}
              </select>
            </div>
            <BookingInput id="res-cap" label="Concurrent Capacity" type="number" min={1} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          </div>
          <BookingInput id="res-email" label="Email (optional)" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="res-desc" className="text-sm font-medium">Description</label>
            <textarea id="res-desc" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="booking-input px-3 py-2 text-sm" />
          </div>
          <div className="space-y-2">
            <span className="text-sm font-medium">Assigned {labels.services}</span>
            <div className="flex flex-wrap gap-2">
              {services.map((s) => {
                const active = form.service_ids.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setForm((p) => ({
                      ...p,
                      service_ids: active ? p.service_ids.filter((x) => x !== s.id) : [...p.service_ids, s.id],
                    }))}
                    className="px-3 py-1.5 text-xs font-medium border"
                    style={{
                      borderColor: active ? 'var(--booking-primary)' : 'var(--booking-border)',
                      backgroundColor: active ? 'var(--booking-primary)' : 'var(--booking-surface)',
                      color: active ? '#ffffff' : 'var(--booking-text)',
                      borderRadius: 'var(--booking-button-radius)',
                    }}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save {labels.resource}</BookingButton>
          </div>
        </form>
      </BookingModal>
    </div>
  );
}
