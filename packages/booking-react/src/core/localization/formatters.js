export function formatCurrency(minorUnits, currency = 'PKR', locale = 'en') {
  const major = Number(minorUnits || 0) / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

export function formatDateInZone(utcIso, regional = {}) {
  if (!utcIso) return '—';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return String(utcIso);
  const timeZone = regional.timezone || 'UTC';
  const locale = regional.locale || 'en-GB';
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatTimeInZone(utcIso, regional = {}) {
  if (!utcIso) return '—';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return String(utcIso);
  const timeZone = regional.timezone || 'UTC';
  const hour12 = regional.timeFormat !== '24-hour';
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12,
  }).format(date);
}

export function formatTimeStr(hhmm, timeFormat = '12-hour') {
  if (!hhmm) return '';
  const [hStr, mStr] = String(hhmm).slice(0, 5).split(':');
  const h = Number(hStr);
  if (timeFormat === '24-hour') {
    return `${String(h).padStart(2, '0')}:${mStr}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

export function getDateInputStrInZone(date = new Date(), timeZone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const m = {};
  for (const p of parts) {
    if (p.type !== 'literal') m[p.type] = p.value;
  }
  return `${m.year}-${m.month}-${m.day}`;
}

export function interpolateLabel(template, vars = {}) {
  if (!template) return '';
  return String(template).replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
}
