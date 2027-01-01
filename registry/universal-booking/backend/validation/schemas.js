import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function assert(condition, message, details = null) {
  if (!condition) {
    throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, message, details);
  }
}

export function validateDateStr(val, field = 'date') {
  assert(typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val), `${field} must be YYYY-MM-DD.`);
  return val;
}

export function validateIsoTimestamp(val, field = 'timestamp') {
  assert(typeof val === 'string' && !Number.isNaN(Date.parse(val)), `${field} must be a valid ISO timestamp.`);
  return new Date(val);
}

export function validateEmail(val, field = 'email') {
  assert(typeof val === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim()), `${field} must be a valid email address.`);
  return val.trim().toLowerCase();
}

export function validatePositiveInt(val, field = 'id') {
  const num = Number(val);
  assert(Number.isInteger(num) && num > 0, `${field} must be a positive integer.`);
  return num;
}

export function validateCustomerFields(customer = {}, fieldConfigs = []) {
  const firstName = String(customer.firstName || '').trim();
  const email = validateEmail(customer.email, 'customer.email');
  assert(firstName.length >= 1 && firstName.length <= 120, 'customer.firstName is required.');

  for (const field of fieldConfigs) {
    if (!field.enabled || !field.required) continue;
    const val = customer[field.key] ?? customer.customFields?.[field.key];
    if (field.type === 'checkbox') {
      assert(val === true, `${field.label} is required.`);
    } else if (field.type === 'number') {
      assert(val !== undefined && val !== null && !Number.isNaN(Number(val)), `${field.label} is required.`);
    } else {
      assert(String(val ?? '').trim().length > 0, `${field.label} is required.`);
    }
  }

  return {
    firstName,
    lastName: customer.lastName ? String(customer.lastName).trim().slice(0, 120) : null,
    email,
    phone: customer.phone ? String(customer.phone).trim().slice(0, 48) : null,
    preferredContactMethod: customer.preferredContactMethod || 'Email',
    specialRequests: customer.specialRequests ? String(customer.specialRequests).trim().slice(0, 2000) : null,
    notes: customer.notes ? String(customer.notes).trim().slice(0, 2000) : null,
    customFields: customer.customFields && typeof customer.customFields === 'object' ? customer.customFields : {},
  };
}
