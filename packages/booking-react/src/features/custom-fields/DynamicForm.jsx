import React from 'react';
import { BookingInput } from '../../shared/components/Primitives.jsx';

export function DynamicForm({ fields = [], values = {}, onChange, errors = {} }) {
  if (!fields || fields.length === 0) return null;

  const visibleFields = fields
    .filter((f) => f.is_visible && !f.is_archived)
    .filter((f) => {
      if (!f.visibility_rule_json) return true;
      const rule = typeof f.visibility_rule_json === 'string'
        ? JSON.parse(f.visibility_rule_json)
        : f.visibility_rule_json;
      if (rule?.dependsOn) {
        return values[rule.dependsOn] === rule.equals;
      }
      return true;
    })
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

  const groups = visibleFields.reduce((acc, f) => {
    const grp = f.field_group || 'Additional Details';
    if (!acc[grp]) acc[grp] = [];
    acc[grp].push(f);
    return acc;
  }, {});

  const handleFieldChange = (key, val) => {
    onChange?.({ ...values, [key]: val });
  };

  return (
    <div className="space-y-5">
      {Object.entries(groups).map(([groupName, groupFields]) => (
        <div key={groupName} className="space-y-3">
          <h4 className="text-xs font-semibold tracking-wide" style={{ color: 'var(--booking-text-secondary)' }}>
            {groupName}
          </h4>
          <div className="grid grid-cols-1 gap-4">
            {groupFields.map((field) => {
              const val = values[field.field_key] ?? field.default_value ?? '';
              const err = errors[`cf_${field.field_key}`];
              const options = Array.isArray(field.options_json)
                ? field.options_json
                : typeof field.options_json === 'string'
                  ? JSON.parse(field.options_json || '[]')
                  : [];

              if (field.field_type === 'textarea') {
                return (
                  <div key={field.field_key} className="flex flex-col gap-1.5">
                    <label htmlFor={`cf-${field.field_key}`} className="text-sm font-medium">
                      {field.label}
                      {Boolean(field.is_required) && <span className="ml-1" style={{ color: 'var(--booking-danger)' }}>*</span>}
                    </label>
                    <textarea
                      id={`cf-${field.field_key}`}
                      rows={3}
                      value={val}
                      placeholder={field.placeholder || ''}
                      onChange={(e) => handleFieldChange(field.field_key, e.target.value)}
                      className="booking-input w-full px-3 py-2 text-sm"
                    />
                    {field.help_text && !err && (
                      <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{field.help_text}</p>
                    )}
                    {err && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{err}</p>}
                  </div>
                );
              }

              if (field.field_type === 'select') {
                return (
                  <div key={field.field_key} className="flex flex-col gap-1.5">
                    <label htmlFor={`cf-${field.field_key}`} className="text-sm font-medium">
                      {field.label}
                      {Boolean(field.is_required) && <span className="ml-1" style={{ color: 'var(--booking-danger)' }}>*</span>}
                    </label>
                    <select
                      id={`cf-${field.field_key}`}
                      value={val}
                      onChange={(e) => handleFieldChange(field.field_key, e.target.value)}
                      className="booking-input w-full px-3 py-2 text-sm"
                    >
                      <option value="">Select an option</option>
                      {options.map((opt) => (
                        <option key={String(opt)} value={String(opt)}>{String(opt)}</option>
                      ))}
                    </select>
                    {field.help_text && !err && (
                      <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{field.help_text}</p>
                    )}
                    {err && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{err}</p>}
                  </div>
                );
              }

              if (field.field_type === 'radio') {
                return (
                  <fieldset key={field.field_key} className="flex flex-col gap-2">
                    <legend className="text-sm font-medium">
                      {field.label}
                      {Boolean(field.is_required) && <span className="ml-1" style={{ color: 'var(--booking-danger)' }}>*</span>}
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      {options.map((opt) => (
                        <label
                          key={String(opt)}
                          className="inline-flex items-center gap-2 px-3 py-2 border text-sm cursor-pointer"
                          style={{
                            borderColor: val === opt ? 'var(--booking-primary)' : 'var(--booking-border)',
                            backgroundColor: val === opt ? 'var(--booking-surface-muted)' : 'var(--booking-surface)',
                            borderRadius: 'var(--booking-input-radius)',
                          }}
                        >
                          <input
                            type="radio"
                            name={`cf-${field.field_key}`}
                            value={String(opt)}
                            checked={val === String(opt)}
                            onChange={(e) => handleFieldChange(field.field_key, e.target.value)}
                          />
                          <span className="capitalize">{String(opt)}</span>
                        </label>
                      ))}
                    </div>
                    {field.help_text && !err && (
                      <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{field.help_text}</p>
                    )}
                    {err && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{err}</p>}
                  </fieldset>
                );
              }

              if (field.field_type === 'checkbox' || field.field_type === 'boolean') {
                return (
                  <div key={field.field_key} className="flex flex-col gap-1">
                    <label className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(val === true || val === 'true' || val === '1')}
                        onChange={(e) => handleFieldChange(field.field_key, e.target.checked)}
                      />
                      <span>{field.label}</span>
                    </label>
                    {err && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{err}</p>}
                  </div>
                );
              }

              if (field.field_type === 'multiselect') {
                const selectedArr = Array.isArray(val) ? val : [];
                return (
                  <div key={field.field_key} className="flex flex-col gap-2">
                    <span className="text-sm font-medium">{field.label}</span>
                    <div className="flex flex-wrap gap-2">
                      {options.map((opt) => {
                        const checked = selectedArr.includes(opt);
                        return (
                          <button
                            key={String(opt)}
                            type="button"
                            onClick={() => {
                              const next = checked
                                ? selectedArr.filter((x) => x !== opt)
                                : [...selectedArr, opt];
                              handleFieldChange(field.field_key, next);
                            }}
                            className="px-3 py-1.5 text-xs font-medium border"
                            style={{
                              borderColor: checked ? 'var(--booking-primary)' : 'var(--booking-border)',
                              backgroundColor: checked ? 'var(--booking-primary)' : 'var(--booking-surface)',
                              color: checked ? '#ffffff' : 'var(--booking-text)',
                              borderRadius: 'var(--booking-button-radius)',
                            }}
                          >
                            {String(opt)}
                          </button>
                        );
                      })}
                    </div>
                    {err && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{err}</p>}
                  </div>
                );
              }

              return (
                <BookingInput
                  key={field.field_key}
                  id={`cf-${field.field_key}`}
                  type={field.field_type === 'tel' ? 'tel' : field.field_type === 'number' ? 'number' : field.field_type === 'date' ? 'date' : field.field_type === 'time' ? 'time' : field.field_type === 'email' ? 'email' : field.field_type === 'url' ? 'url' : 'text'}
                  label={field.label}
                  placeholder={field.placeholder || ''}
                  helpText={field.help_text}
                  required={Boolean(field.is_required)}
                  value={val}
                  onChange={(e) => handleFieldChange(field.field_key, e.target.value)}
                  error={err}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
