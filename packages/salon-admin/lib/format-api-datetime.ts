import { format, isValid } from 'date-fns';

/**
 * Format API/MySQL timestamps for display.
 * Backend stores UTC DATETIME (knex timezone Z) and preferably returns ISO with Z;
 * bare "YYYY-MM-DD HH:mm:ss" strings are still treated as UTC for correctness.
 */
export function parseApiDateTime(value: unknown): Date | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return isValid(value) ? value : null;

  const raw = String(value).trim();
  if (!raw) return null;

  if (/[zZ]$/.test(raw) || /[+-]\d{2}:\d{2}$/.test(raw)) {
    const parsed = new Date(raw);
    return isValid(parsed) ? parsed : null;
  }

  // Date-only: keep calendar day stable in local TZ
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-').map(Number);
    const parsed = new Date(y, m - 1, d);
    return isValid(parsed) ? parsed : null;
  }

  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const parsed = new Date(`${normalized}Z`);
  return isValid(parsed) ? parsed : null;
}

export function formatApiDateTime(
  value: unknown,
  pattern = 'MMM d, yyyy h:mm a'
): string {
  const date = parseApiDateTime(value);
  if (!date) return '—';
  return format(date, pattern);
}
