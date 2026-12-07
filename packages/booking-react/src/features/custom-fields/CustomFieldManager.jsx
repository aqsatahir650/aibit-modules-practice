import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton, BookingInput, BookingModal, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useCustomFields, useServices } from '../../shared/hooks/useBookingHooks.js';

const FIELD_TYPES = ['text', 'textarea', 'email', 'tel', 'number', 'date', 'time', 'select', 'multiselect', 'radio', 'checkbox', 'boolean', 'url'];

export function CustomFieldManager() {
  const { isFeatureEnabled, notify } = useBookingContext();
  const { fields, loading, createField, deleteField } = useCustomFields();
  const { services } = useServices();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    field_key: '',
    label: '',
    field_type: 'text',
    placeholder: '',
    help_text: '',
    field_group: 'Preferences',
    service_id: '',
    is_required: false,
    sort_order: 10,
    optionsText: '',
    minLength: '',
  });

  if (!isFeatureEnabled('customFields')) {
    return <EmptyState title="Custom Fields Disabled" description="Enable customFields in booking.config.json to configure dynamic booking fields." />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const needsOptions = ['select', 'multiselect', 'radio'].includes(form.field_type);
      const options_json = needsOptions
        ? form.optionsText.split(',').map((s) => s.trim()).filter(Boolean)
        : null;
      await createField({
        field_key: form.field_key.trim(),
        label: form.label.trim(),
        field_type: form.field_type,
        placeholder: form.placeholder || null,
        help_text: form.help_text || null,
        field_group: form.field_group || 'Preferences',
        service_id: form.service_id ? Number(form.service_id) : null,
        is_required: form.is_required,
        sort_order: Number(form.sort_order || 0),
        options_json,
        validation_json: form.minLength ? { minLength: Number(form.minLength) } : null,
      });
      notify('Custom field created', 'success');
      setModalOpen(false);
      setForm({ field_key: '', label: '', field_type: 'text', placeholder: '', help_text: '', field_group: 'Preferences', service_id: '', is_required: false, sort_order: 10, optionsText: '', minLength: '' });
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Custom Booking Fields</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Configure dynamic form inputs validated on the server without modifying code.
          </p>
        </div>
        <BookingButton onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          <span>Add Field</span>
        </BookingButton>
      </div>

      {loading ? (
        <SkeletonList rows={4} />
      ) : fields.length === 0 ? (
        <EmptyState title="No custom fields configured" description="Create custom questions or preferences for your booking form." />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Label</th>
                <th className="py-3 px-4 font-medium">Key</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium">Scope</th>
                <th className="py-3 px-4 font-medium">Required</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 font-medium">{f.label}</td>
                  <td className="py-3 px-4 booking-mono text-xs">{f.field_key}</td>
                  <td className="py-3 px-4 capitalize">{f.field_type}</td>
                  <td className="py-3 px-4 text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {f.service_id ? services.find((s) => s.id === f.service_id)?.name || `Service #${f.service_id}` : 'All Services'}
                  </td>
                  <td className="py-3 px-4">{f.is_required ? 'Required' : 'Optional'}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => deleteField(f.id).then(() => notify('Field removed', 'info')).catch((e) => notify(e.message, 'error'))}
                      className="p-1.5 rounded hover:opacity-80"
                      style={{ color: 'var(--booking-danger)' }}
                      aria-label={`Delete ${f.label}`}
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

      <BookingModal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Custom Field">
        <form onSubmit={handleSubmit} className="space-y-4">
          <BookingInput
            id="cf-new-label"
            label="Field Label"
            required
            placeholder="e.g. Meeting Topic"
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
          />
          <BookingInput
            id="cf-new-key"
            label="Field Key (alphanumeric)"
            required
            placeholder="e.g. meetingTopic"
            value={form.field_key}
            onChange={(e) => setForm({ ...form, field_key: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cf-new-type" className="text-sm font-medium">Field Type</label>
              <select
                id="cf-new-type"
                value={form.field_type}
                onChange={(e) => setForm({ ...form, field_type: e.target.value })}
                className="booking-input px-3 py-2 text-sm"
              >
                {FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cf-new-svc" className="text-sm font-medium">Service Scope</label>
              <select
                id="cf-new-svc"
                value={form.service_id}
                onChange={(e) => setForm({ ...form, service_id: e.target.value })}
                className="booking-input px-3 py-2 text-sm"
              >
                <option value="">All Services</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>
          {['select', 'multiselect', 'radio'].includes(form.field_type) && (
            <BookingInput
              id="cf-new-options"
              label="Options (comma-separated)"
              placeholder="Option A, Option B, Option C"
              value={form.optionsText}
              onChange={(e) => setForm({ ...form, optionsText: e.target.value })}
            />
          )}
          <div className="grid grid-cols-2 gap-4">
            <BookingInput
              id="cf-new-group"
              label="Group Name"
              value={form.field_group}
              onChange={(e) => setForm({ ...form, field_group: e.target.value })}
            />
            <BookingInput
              id="cf-new-min"
              label="Min Length (optional)"
              type="number"
              value={form.minLength}
              onChange={(e) => setForm({ ...form, minLength: e.target.value })}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_required}
              onChange={(e) => setForm({ ...form, is_required: e.target.checked })}
            />
            <span>Required field</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <BookingButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</BookingButton>
            <BookingButton type="submit">Save Field</BookingButton>
          </div>
        </form>
      </BookingModal>
    </div>
  );
}
