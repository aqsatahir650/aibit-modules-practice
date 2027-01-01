/**
 * RFC 5545 iCalendar (.ics) generator for single bookings and schedule exports.
 */

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtc(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    return formatIcsUtc(new Date());
  }
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

function foldLine(line) {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  let pos = 75;
  while (pos < line.length) {
    parts.push(` ${line.slice(pos, pos + 73)}`);
    pos += 73;
  }
  return parts.join('\r\n');
}

export function buildBookingVEvent(booking, { businessName = 'Universal Booking', domain = 'universal-booking.local' } = {}) {
  const items = Array.isArray(booking.items) ? booking.items : [];
  const ref = booking.reference_code || booking.booking_number || booking.id;
  const startUtc = booking.start_at || booking.start_utc || booking.startUtc || items[0]?.start_at || items[0]?.start_utc || new Date().toISOString();
  const endUtc = booking.end_at || booking.end_utc || booking.endUtc || items[items.length - 1]?.end_at || items[items.length - 1]?.end_utc || new Date(new Date(startUtc).getTime() + 60 * 60000).toISOString();
  const summaryTitle = items.length
    ? items.map((i) => i.service_name_snapshot || i.service_name || i.title || 'Booking').join(', ')
    : `Booking ${ref}`;
  const customerName =
    booking.customer_name ||
    [booking.customer_first_name, booking.customer_last_name].filter(Boolean).join(' ') ||
    '';
  const notes = booking.notes || booking.customer_notes || '';
  const location = booking.service_address || booking.branch_name || booking.location_name || '';
  const descriptionLines = [
    `Reference: ${ref}`,
    `Status: ${booking.status || 'confirmed'}`,
    booking.variant_label ? `Option: ${booking.variant_label}` : null,
    booking.service_mode ? `Mode: ${booking.service_mode}` : null,
    customerName ? `Customer: ${customerName}` : null,
    notes ? `Notes: ${notes}` : null,
  ].filter(Boolean);

  const lines = [
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(`${ref}@${domain}`)}`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(startUtc)}`,
    `DTEND:${formatIcsUtc(endUtc)}`,
    `SUMMARY:${escapeIcsText(`${businessName} — ${summaryTitle}`)}`,
    location ? `LOCATION:${escapeIcsText(location)}` : null,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
    `STATUS:${booking.status === 'cancelled' || booking.status === 'rejected' ? 'CANCELLED' : booking.status === 'pending' || booking.status === 'pending_approval' ? 'TENTATIVE' : 'CONFIRMED'}`,
    'END:VEVENT',
  ].filter(Boolean);

  return lines.map(foldLine).join('\r\n');
}

export function generateIcsCalendar(bookings = [], { calendarName = 'Universal Bookings', businessName = 'Universal Booking' } = {}) {
  const events = bookings.map((b) => buildBookingVEvent(b, { businessName }));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AiBit//Universal Booking Engine//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
