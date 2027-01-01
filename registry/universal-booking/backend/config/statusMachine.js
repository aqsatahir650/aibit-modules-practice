export const BOOKING_STATUS = {
  DRAFT: 'draft',
  PENDING: 'pending',
  PENDING_APPROVAL: 'pending_approval',
  AWAITING_PAYMENT: 'awaiting_payment',
  CONFIRMED: 'confirmed',
  WAITING: 'waiting',
  CHECKED_IN: 'checked_in',
  IN_PROGRESS: 'in_progress',
  RESCHEDULED: 'rescheduled',
  PARTIALLY_COMPLETED: 'partially_completed',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  REJECTED: 'rejected',
  NO_SHOW: 'no_show',
  EXPIRED: 'expired',
};

export const PAYMENT_STATUS = {
  UNPAID: 'unpaid',
  PENDING: 'pending',
  DEPOSIT_PAID: 'deposit_paid',
  PARTIALLY_PAID: 'partially_paid',
  PAID: 'paid',
  PARTIALLY_REFUNDED: 'partially_refunded',
  REFUNDED: 'refunded',
  FAILED: 'failed',
  PAY_AT_LOCATION: 'pay_at_location',
};

export const QUEUE_STATUS = {
  NONE: 'none',
  WAITING: 'waiting',
  CALLED: 'called',
  IN_SERVICE: 'in_service',
  SERVED: 'served',
  NO_SHOW: 'no_show',
};

export const REFUND_STATUS = {
  NONE: 'none',
  PENDING: 'pending',
  PARTIALLY_REFUNDED: 'partially_refunded',
  REFUNDED: 'refunded',
};

export const BOOKING_SOURCES = [
  'customer_web',
  'customer_mobile',
  'admin_manual',
  'receptionist',
  'staff_created',
  'walk_in',
  'on_demand',
  'pos_desk',
];

export const COMMUNICATION_CHANNELS = [
  'website',
  'walk_in',
  'phone',
  'whatsapp',
  'email',
  'social',
  'referral',
  'partner_api',
];

export const LEDGER_ENTRY_TYPES = {
  CHARGE: 'charge',
  DEPOSIT: 'deposit',
  BALANCE_PAYMENT: 'balance_payment',
  CANCELLATION_FEE: 'cancellation_fee',
  RESCHEDULING_FEE: 'rescheduling_fee',
  NO_SHOW_FEE: 'no_show_fee',
  ADDITIONAL_CHARGE: 'additional_charge',
  REFUND: 'refund',
  CREDIT: 'credit',
  WAIVER: 'waiver',
  TIP: 'tip',
};

export const DEFAULT_ROLE_PERMISSIONS = {
  super_admin: ['*'],
  admin: [
    'booking:admin',
    'booking:front_desk',
    'booking:staff',
    'booking:read_all',
    'catalog:manage',
    'branches:manage',
    'staff:manage',
    'resources:manage',
    'payments:record',
    'payments:refund',
    'dues:waive',
    'policies:manage',
    'reports:view',
    'rbac:manage',
  ],
  branch_admin: [
    'booking:admin',
    'booking:front_desk',
    'booking:staff',
    'booking:read_all',
    'catalog:manage',
    'staff:manage',
    'resources:manage',
    'payments:record',
    'payments:refund',
    'dues:waive',
    'reports:view',
    'policies:manage',
  ],
  branch_manager: [
    'booking:admin',
    'booking:front_desk',
    'booking:staff',
    'booking:read_all',
    'catalog:manage',
    'staff:manage',
    'resources:manage',
    'payments:record',
    'payments:refund',
    'dues:waive',
    'reports:view',
  ],
  receptionist: [
    'booking:front_desk',
    'booking:read_all',
    'payments:record',
  ],
  moderator: [
    'booking:front_desk',
    'booking:read_all',
    'reports:view',
  ],
  staff: [
    'booking:staff',
  ],
};

export const ACTIVE_OCCUPANCY_STATUSES = [
  BOOKING_STATUS.PENDING,
  BOOKING_STATUS.PENDING_APPROVAL,
  BOOKING_STATUS.AWAITING_PAYMENT,
  BOOKING_STATUS.CONFIRMED,
  BOOKING_STATUS.WAITING,
  BOOKING_STATUS.CHECKED_IN,
  BOOKING_STATUS.IN_PROGRESS,
  BOOKING_STATUS.RESCHEDULED,
  BOOKING_STATUS.PARTIALLY_COMPLETED,
];

export const VALID_TRANSITIONS = {
  [BOOKING_STATUS.DRAFT]: [
    BOOKING_STATUS.PENDING,
    BOOKING_STATUS.PENDING_APPROVAL,
    BOOKING_STATUS.AWAITING_PAYMENT,
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.EXPIRED,
  ],
  [BOOKING_STATUS.PENDING]: [
    BOOKING_STATUS.PENDING_APPROVAL,
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.WAITING,
    BOOKING_STATUS.AWAITING_PAYMENT,
    BOOKING_STATUS.REJECTED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.EXPIRED,
  ],
  [BOOKING_STATUS.PENDING_APPROVAL]: [
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.AWAITING_PAYMENT,
    BOOKING_STATUS.WAITING,
    BOOKING_STATUS.REJECTED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.EXPIRED,
  ],
  [BOOKING_STATUS.AWAITING_PAYMENT]: [
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.PENDING_APPROVAL,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.EXPIRED,
  ],
  [BOOKING_STATUS.CONFIRMED]: [
    BOOKING_STATUS.WAITING,
    BOOKING_STATUS.CHECKED_IN,
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.RESCHEDULED,
    BOOKING_STATUS.PARTIALLY_COMPLETED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.NO_SHOW,
  ],
  [BOOKING_STATUS.WAITING]: [
    BOOKING_STATUS.CHECKED_IN,
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.RESCHEDULED,
    BOOKING_STATUS.PARTIALLY_COMPLETED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.NO_SHOW,
  ],
  [BOOKING_STATUS.CHECKED_IN]: [
    BOOKING_STATUS.WAITING,
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.RESCHEDULED,
    BOOKING_STATUS.PARTIALLY_COMPLETED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.NO_SHOW,
  ],
  [BOOKING_STATUS.IN_PROGRESS]: [
    BOOKING_STATUS.PARTIALLY_COMPLETED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
  ],
  [BOOKING_STATUS.PARTIALLY_COMPLETED]: [
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.NO_SHOW,
  ],
  [BOOKING_STATUS.RESCHEDULED]: [
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.WAITING,
    BOOKING_STATUS.CHECKED_IN,
    BOOKING_STATUS.IN_PROGRESS,
    BOOKING_STATUS.RESCHEDULED,
    BOOKING_STATUS.PARTIALLY_COMPLETED,
    BOOKING_STATUS.COMPLETED,
    BOOKING_STATUS.CANCELLED,
    BOOKING_STATUS.NO_SHOW,
  ],
  [BOOKING_STATUS.COMPLETED]: [],
  [BOOKING_STATUS.CANCELLED]: [],
  [BOOKING_STATUS.REJECTED]: [],
  [BOOKING_STATUS.NO_SHOW]: [],
  [BOOKING_STATUS.EXPIRED]: [],
};

export function canTransitionStatus(fromStatus, toStatus) {
  if (!fromStatus || !toStatus) return false;
  if (fromStatus === toStatus) return false;
  const allowed = VALID_TRANSITIONS[fromStatus];
  return Array.isArray(allowed) && allowed.includes(toStatus);
}

/**
 * Derive aggregate parent booking status from child visits/items without auto-marking payment.
 */
export function computeAggregateBookingStatus(items = [], currentStatus = BOOKING_STATUS.CONFIRMED) {
  if (!Array.isArray(items) || items.length === 0) return currentStatus;
  const statuses = items.map((i) => i.status || 'confirmed');
  const active = statuses.filter((s) => s !== 'cancelled' && s !== 'no_show');
  if (active.length === 0) {
    return statuses.some((s) => s === 'no_show') && !statuses.some((s) => s === 'cancelled')
      ? BOOKING_STATUS.NO_SHOW
      : BOOKING_STATUS.CANCELLED;
  }
  const completedCount = active.filter((s) => s === 'completed').length;
  if (completedCount === active.length) {
    return BOOKING_STATUS.COMPLETED;
  }
  if (completedCount > 0) {
    return BOOKING_STATUS.PARTIALLY_COMPLETED;
  }
  if (active.some((s) => s === 'in_progress')) {
    return BOOKING_STATUS.IN_PROGRESS;
  }
  return currentStatus;
}
