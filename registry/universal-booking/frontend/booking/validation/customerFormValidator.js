export function validateCustomerForm(values = {}, fields = []) {
  const errors = {};
  for (const field of fields) {
    if (!field.enabled) continue;
    const val = values[field.key];
    if (field.required) {
      if (field.type === 'checkbox') {
        if (val !== true) errors[field.key] = `${field.label} is required.`;
      } else if (field.type === 'number') {
        if (val === undefined || val === null || val === '' || Number.isNaN(Number(val))) {
          errors[field.key] = `${field.label} is required.`;
        }
      } else if (!String(val || '').trim()) {
        errors[field.key] = `${field.label} is required.`;
      }
    }
    if (field.key === 'email' && val) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val).trim())) {
        errors[field.key] = 'Enter a valid email address.';
      }
    }
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
