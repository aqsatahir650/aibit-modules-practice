import { ValidationError } from '../errors/AppError.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

export function assertValidEmail(value, field = 'email') {
  if (typeof value !== 'string' || !EMAIL_RE.test(value.trim())) {
    throw new ValidationError(`Invalid ${field} address.`);
  }
  return value.trim().toLowerCase();
}

export function assertValidDateStr(value, field = 'date') {
  if (typeof value !== 'string' || !DATE_RE.test(value.trim())) {
    throw new ValidationError(`Invalid ${field}; expected YYYY-MM-DD.`);
  }
  return value.trim();
}

export function assertValidTimeStr(value, field = 'time') {
  if (typeof value !== 'string' || !TIME_RE.test(value.trim())) {
    throw new ValidationError(`Invalid ${field}; expected HH:MM.`);
  }
  return value.trim().slice(0, 5);
}

export function assertPositiveInt(value, field) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ValidationError(`${field} must be a positive integer.`);
  }
  return num;
}

export function validateCustomFieldValues(fieldDefs = [], submittedValues = {}) {
  const errors = [];
  const sanitized = [];

  for (const def of fieldDefs) {
    if (!def.is_visible || def.is_archived) continue;

    // Check conditional visibility rule if present
    if (def.visibility_rule_json) {
      const rule = typeof def.visibility_rule_json === 'string'
        ? JSON.parse(def.visibility_rule_json)
        : def.visibility_rule_json;
      if (rule && rule.dependsOn) {
        const depVal = submittedValues[rule.dependsOn];
        if (depVal !== rule.equals) {
          continue; // hidden by condition, skip required check
        }
      }
    }

    const raw = submittedValues[def.field_key];
    const hasValue = raw !== undefined && raw !== null && String(raw).trim() !== '' && !(Array.isArray(raw) && raw.length === 0);

    if (def.is_required && !hasValue) {
      errors.push(`${def.label} is required.`);
      continue;
    }

    if (!hasValue) {
      continue;
    }

    const rules = def.validation_json
      ? typeof def.validation_json === 'string'
        ? JSON.parse(def.validation_json)
        : def.validation_json
      : {};

    const strVal = Array.isArray(raw) ? JSON.stringify(raw) : String(raw).trim();

    if (def.field_type === 'email' && !EMAIL_RE.test(strVal)) {
      errors.push(`${def.label} must be a valid email address.`);
    }
    if (def.field_type === 'url') {
      try {
        const u = new URL(strVal);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          errors.push(`${def.label} must be an http or https URL.`);
        }
      } catch {
        errors.push(`${def.label} must be a valid URL.`);
      }
    }
    if (def.field_type === 'number') {
      const n = Number(strVal);
      if (Number.isNaN(n)) {
        errors.push(`${def.label} must be a number.`);
      } else {
        if (rules.min !== undefined && n < Number(rules.min)) {
          errors.push(`${def.label} must be at least ${rules.min}.`);
        }
        if (rules.max !== undefined && n > Number(rules.max)) {
          errors.push(`${def.label} must be at most ${rules.max}.`);
        }
      }
    }
    if (rules.minLength !== undefined && strVal.length < Number(rules.minLength)) {
      errors.push(`${def.label} must be at least ${rules.minLength} characters.`);
    }
    if (rules.maxLength !== undefined && strVal.length > Number(rules.maxLength)) {
      errors.push(`${def.label} must be at most ${rules.maxLength} characters.`);
    }

    sanitized.push({
      custom_field_id: def.id,
      field_key: def.field_key,
      field_label_snapshot: def.label,
      value_text: strVal,
    });
  }

  if (errors.length > 0) {
    throw new ValidationError(errors[0], errors);
  }

  return sanitized;
}
