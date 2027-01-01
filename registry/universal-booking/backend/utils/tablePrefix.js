import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

const PREFIX_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{0,24}$/;

export function validateTablePrefix(prefix = 'booking_') {
  if (typeof prefix !== 'string' || !PREFIX_REGEX.test(prefix)) {
    throw new BookingError(
      500,
      ERROR_CODES.VALIDATION_ERROR,
      `Invalid database table prefix "${prefix}". Must start with a letter and contain only alphanumeric characters or underscores (max 25 chars).`
    );
  }
  return prefix;
}

export function tbl(prefix, tableName) {
  const safePrefix = validateTablePrefix(prefix);
  if (!/^[a-zA-Z0-9_]+$/.test(tableName)) {
    throw new Error(`Invalid table name: ${tableName}`);
  }
  return `\`${safePrefix}${tableName}\``;
}
