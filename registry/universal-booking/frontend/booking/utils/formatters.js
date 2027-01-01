export function formatMoney(amountMinor, currency = 'USD', locale = 'en-US') {
  const val = Number(amountMinor || 0) / 100;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(val);
  } catch {
    return `${currency} ${val.toFixed(2)}`;
  }
}

export function formatDateTime(isoStr, timeZone = 'UTC', locale = 'en-US') {
  if (!isoStr) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(isoStr));
  } catch {
    return new Date(isoStr).toLocaleString();
  }
}

export function formatDateOnly(dateStr) {
  if (!dateStr) return '—';
  return String(dateStr).slice(0, 10);
}

export function statusDisplay(status) {
  const map = {
    draft: { label: 'Draft', tone: 'neutral' },
    pending: { label: 'Pending', tone: 'pending' },
    pending_approval: { label: 'Pending Approval', tone: 'pending' },
    awaiting_payment: { label: 'Awaiting Payment', tone: 'pending' },
    confirmed: { label: 'Confirmed', tone: 'confirmed' },
    waiting: { label: 'Waiting', tone: 'pending' },
    checked_in: { label: 'Checked In', tone: 'confirmed' },
    in_progress: { label: 'In Progress', tone: 'confirmed' },
    rescheduled: { label: 'Rescheduled', tone: 'pending' },
    completed: { label: 'Completed', tone: 'neutral' },
    cancelled: { label: 'Cancelled', tone: 'cancelled' },
    rejected: { label: 'Rejected', tone: 'cancelled' },
    no_show: { label: 'No-show', tone: 'cancelled' },
    expired: { label: 'Expired', tone: 'neutral' },
    active: { label: 'Active', tone: 'confirmed' },
    inactive: { label: 'Paused', tone: 'pending' },
    archived: { label: 'Archived', tone: 'neutral' },
  };
  return map[status] || { label: humanizeToken(status), tone: 'neutral' };
}

export function paymentStatusDisplay(status) {
  const map = {
    unpaid: { label: 'Unpaid', tone: 'pending' },
    pending: { label: 'Pending', tone: 'pending' },
    pay_at_location: { label: 'Pay at Location', tone: 'neutral' },
    card_online: { label: 'Card / Online', tone: 'info' },
    pay_later: { label: 'Legacy Unpaid', tone: 'neutral' },
    deposit_paid: { label: 'Deposit Paid', tone: 'confirmed' },
    partially_paid: { label: 'Partially Paid', tone: 'pending' },
    paid: { label: 'Paid', tone: 'confirmed' },
    partially_refunded: { label: 'Partially Refunded', tone: 'pending' },
    refunded: { label: 'Refunded', tone: 'neutral' },
    failed: { label: 'Payment Failed', tone: 'cancelled' },
    succeeded: { label: 'Completed', tone: 'confirmed' },
    manual: { label: 'Recorded Manually', tone: 'neutral' },
    completed: { label: 'Completed', tone: 'confirmed' },
    processed: { label: 'Completed', tone: 'confirmed' },
  };
  return map[status] || { label: humanizeToken(status), tone: 'neutral' };
}

export function bookingSourceDisplay(source) {
  const map = {
    customer_web: 'Online Booking',
    online: 'Online Booking',
    admin_manual: 'Manual Booking',
    receptionist: 'Receptionist Booking',
    staff_created: 'Staff Booking',
    walk_in: 'Walk-in',
    on_demand: 'On-Demand Request',
    external: 'External Integration',
  };
  return map[source] || humanizeToken(source || 'customer_web');
}

export function bookingFormatDisplay(formatOrMode) {
  const map = {
    appointment: 'Individual Appointment',
    individual: 'Individual Appointment',
    staff: 'Individual Appointment',
    resource: 'Resource Reservation',
    group: 'Group Session / Class',
    group_session: 'Group Session / Class',
    event: 'Event Reservation',
    overnight: 'Date-Range Stay',
    date_range: 'Date-Range Reservation',
    flexible: 'Flexible Duration',
    consultation: 'Online Consultation',
  };
  return map[formatOrMode] || humanizeToken(formatOrMode || 'individual');
}

export function pricingUnitDisplay(unit) {
  const map = {
    appointment: 'Per appointment',
    session: 'Per session',
    hour: 'Per hour',
    day: 'Per day',
    night: 'Per night',
    ticket: 'Per ticket',
    person: 'Per person',
    package: 'Per package',
  };
  return map[unit] || `Per ${humanizeToken(unit || 'appointment').toLowerCase()}`;
}

export function deliveryMethodDisplay(method) {
  const map = {
    physical: 'In Person',
    in_person: 'In Person',
    in_branch: 'In Person',
    online: 'Online',
    mobile: 'At Customer Location',
    customer_location: 'At Customer Location',
    hybrid: 'In Person or Online',
  };
  return map[method] || humanizeToken(method || 'in_person');
}

export function paymentMethodDisplay(method) {
  const map = {
    cash: 'Cash',
    card: 'Card',
    online: 'Online Payment',
    card_online: 'Card / Online Payment',
    pay_at_location: 'Cash / Pay at Location',
    pay_later: 'Legacy Unpaid',
    bank_transfer: 'Bank Transfer',
    deposit: 'Deposit',
    full: 'Full Payment',
    package_credit: 'Package Credit',
    membership_credit: 'Membership Credit',
    manual: 'Manual Adjustment',
  };
  return map[method] || humanizeToken(method || 'cash');
}

export function humanizeToken(val) {
  if (!val) return '—';
  return String(val)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function initialsOf(name = '') {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
