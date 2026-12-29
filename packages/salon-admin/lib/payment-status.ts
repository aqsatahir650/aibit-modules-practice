/**
 * Payment Status Constants and Utilities
 * 
 * This file defines the internal payment state model and UI label mappings.
 * Internal states are system-level and should NOT be shown directly to admins.
 * Use getPaymentStatusLabel() to get user-friendly labels.
 */

// Internal Payment State Enum (system-level, NOT UI text)
export type PaymentState = 
  | 'NOT_COLLECTED'
  | 'COLLECTED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'NO_PAYMENT_REQUIRED'
  | 'VOIDED';

// Payment Method types
export type PaymentMethod = 'cash' | 'card' | 'other';

// Appointment Status types (standardized)
export type AppointmentStatus = 'confirmed' | 'completed' | 'cancelled' | 'missed';

/**
 * Maps internal payment state to UI label based on payment method
 * 
 * This function accepts either:
 * - Internal PaymentState (e.g., 'COLLECTED')
 * - DB payment_status (e.g., 'paid') - will be derived first
 * 
 * If appointmentStatus is provided, it will derive the state from DB values.
 */
export function getPaymentStatusLabel(
  paymentState: string | null | undefined,
  paymentMethod: string | null | undefined,
  appointmentStatus?: string | null
): string {
  const method = (paymentMethod || 'cash').toLowerCase();
  const apptStatus = (appointmentStatus || '').toLowerCase();

  // Derive internal state from DB values if appointmentStatus is provided
  let normalizedState: PaymentState;
  let legacyState: PaymentState | null = null;
  if (appointmentStatus !== undefined && appointmentStatus !== null) {
    // If appointmentStatus is provided, derive from DB values
    normalizedState = derivePaymentState(appointmentStatus, paymentState, paymentMethod);
  } else {
    // Otherwise, treat paymentState as internal PaymentState or legacy DB value
    const state = (paymentState || '').toUpperCase();
    // Check if it's already a valid PaymentState
    const validPaymentStates: PaymentState[] = ['NOT_COLLECTED', 'COLLECTED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'NO_PAYMENT_REQUIRED', 'VOIDED'];
    if (validPaymentStates.includes(state as PaymentState)) {
      normalizedState = state as PaymentState;
    } else {
      // Try to map legacy DB values
      legacyState = mapLegacyPaymentStatus(paymentState);
      normalizedState = legacyState || (state as PaymentState);
    }
  }

  // Cash payment labels
  if (method === 'cash') {
    switch (normalizedState) {
      case 'NOT_COLLECTED':
        return 'Cash Pending';
      case 'COLLECTED':
        return 'Cash Collected';
      case 'REFUNDED':
        return 'Refunded (Cash)';
      case 'PARTIALLY_REFUNDED':
        return 'Partially Refunded (Cash)';
      case 'NO_PAYMENT_REQUIRED':
        // Determine reason from appointment status
        if (apptStatus === 'cancelled') {
          return 'No Payment (Cancelled)';
        } else if (apptStatus === 'missed' || apptStatus === 'no_show') {
          return 'No Payment (No-Show)';
        }
        return 'No Payment Required';
      case 'VOIDED':
        return 'Voided';
      default:
        // Fallback for unexpected states
        return 'Unknown';
    }
  }

  // Card payment labels
  if (method === 'card') {
    switch (normalizedState) {
      case 'COLLECTED':
        return 'Paid (Card)';
      case 'REFUNDED':
        return 'Refunded (Card)';
      case 'PARTIALLY_REFUNDED':
        return 'Partially Refunded (Card)';
      case 'NOT_COLLECTED':
        // Card payments should be collected upfront, but handle edge cases
        return 'Pending (Card)';
      default:
        // Fallback for unexpected states
        return 'Unknown';
    }
  }

  // Other payment methods
  if (method === 'other') {
    switch (normalizedState) {
      case 'COLLECTED':
        return 'Paid (Other)';
      case 'REFUNDED':
        return 'Refunded (Other)';
      case 'PARTIALLY_REFUNDED':
        return 'Partially Refunded (Other)';
      case 'NOT_COLLECTED':
        return 'Pending (Other)';
      default:
        return 'Unknown';
    }
  }

  // Fallback
  return 'Unknown';
}

/**
 * DERIVATION RULES (FROM EXISTING DB FIELDS)
 * 
 * This function derives the internal payment state from database values.
 * It implements the business rules without modifying the database.
 * 
 * CASH APPOINTMENTS (payment_method = cash):
 * - confirmed + unpaid → NOT_COLLECTED
 * - confirmed + paid → COLLECTED (desk collect / Collect Cash)
 * - completed + unpaid → NOT_COLLECTED (Completed ≠ Collected)
 * - completed + paid → COLLECTED
 * - cancelled + paid → COLLECTED
 * - cancelled + unpaid/pending → VOIDED (cancelled/rescheduled before collection)
 * - no_show + any → NO_PAYMENT_REQUIRED (visit total; policy fees are separate dues)
 * 
 * CARD APPOINTMENTS (payment_method = card):
 * - confirmed + paid → COLLECTED
 * - completed + paid → COLLECTED
 * - cancelled + paid → REFUNDED (if payment_status = refunded)
 * - cancelled + partial → PARTIALLY_REFUNDED
 * - no_show + paid → REFUNDED (if payment_status = refunded)
 * - no_show + partial → PARTIALLY_REFUNDED
 */
export function wasPaymentPendingNeverCollected(
  dbPaymentStatus: string | null | undefined
): boolean {
  const dbStatus = (dbPaymentStatus || '').toLowerCase().trim();
  if (!dbStatus) return true;
  if (['paid', 'refunded', 'partial', 'collected'].includes(dbStatus)) {
    return false;
  }
  return (
    dbStatus === 'unpaid' ||
    dbStatus === 'not_collected' ||
    dbStatus === 'pending' ||
    dbStatus === 'no_payment_required'
  );
}

export function derivePaymentState(
  appointmentStatus: string | null | undefined,
  dbPaymentStatus: string | null | undefined,
  paymentMethod: string | null | undefined
): PaymentState {
  const status = normalizeAppointmentStatus(appointmentStatus || '');
  const dbStatus = (dbPaymentStatus || '').toLowerCase().trim();
  const method = (paymentMethod || 'cash').toLowerCase();

  // CASH APPOINTMENTS
  if (method === 'cash') {
    if (status === 'cancelled') {
      if (dbStatus === 'paid') {
        return 'COLLECTED';
      }
      if (wasPaymentPendingNeverCollected(dbPaymentStatus)) {
        return 'VOIDED';
      }
      return 'NO_PAYMENT_REQUIRED';
    }

    // Missed cash appointments never require payment of the visit total
    // (policy missed fees are tracked separately as outstanding dues).
    if (status === 'missed') {
      return 'NO_PAYMENT_REQUIRED';
    }

    // Completed cash can stay Outstanding until admin marks paid (visit share / booking total).
    if (status === 'completed' || status === 'confirmed') {
      if (dbStatus === 'paid') {
        return 'COLLECTED';
      }
      return 'NOT_COLLECTED';
    }
    
    // Default for cash: unpaid or no payment_status
    return 'NOT_COLLECTED';
  }

  // CARD APPOINTMENTS
  if (method === 'card' || method === 'other') {
    if (status === 'cancelled') {
      if (wasPaymentPendingNeverCollected(dbPaymentStatus)) {
        return 'VOIDED';
      }
      if (dbStatus === 'partial') {
        return 'PARTIALLY_REFUNDED';
      }
      if (dbStatus === 'refunded') {
        return 'REFUNDED';
      }
      if (dbStatus === 'paid') {
        return 'COLLECTED';
      }
      return 'REFUNDED';
    }

    if (status === 'missed') {
      if (dbStatus === 'partial') {
        return 'PARTIALLY_REFUNDED';
      }
      if (dbStatus === 'refunded') {
        return 'REFUNDED';
      }
      if (dbStatus === 'paid') {
        return 'COLLECTED';
      }
      return 'REFUNDED';
    }

    if (status === 'confirmed' || status === 'completed') {
      if (dbStatus === 'paid') {
        return 'COLLECTED';
      }
      if (dbStatus === 'refunded') {
        return 'REFUNDED';
      }
      if (dbStatus === 'partial') {
        return 'PARTIALLY_REFUNDED';
      }
      return 'COLLECTED';
    }
  }

  // Safe fallback for legacy/invalid combinations
  return 'NOT_COLLECTED';
}

/**
 * Maps legacy payment status values to new internal states
 * This ensures backward compatibility with existing database records
 */
function mapLegacyPaymentStatus(legacyStatus: string | null | undefined): PaymentState | null {
  if (!legacyStatus) return null;
  
  const normalized = legacyStatus.toLowerCase().trim();
  
  switch (normalized) {
    case 'unpaid':
      return 'NOT_COLLECTED';
    case 'paid':
      return 'COLLECTED';
    case 'refunded':
      return 'REFUNDED';
    case 'partial':
      return 'PARTIALLY_REFUNDED';
    case 'voided':
      return 'VOIDED';
    default:
      return null;
  }
}

/**
 * Determines the appropriate payment state based on appointment status and payment method
 * This implements the business rules:
 * 
 * CASH APPOINTMENTS:
 * - confirmed  -> NOT_COLLECTED
 * - completed  -> COLLECTED
 * - cancelled  -> NO_PAYMENT_REQUIRED
 * - missed     -> NO_PAYMENT_REQUIRED
 * 
 * CARD APPOINTMENTS:
 * - confirmed  -> COLLECTED
 * - completed  -> COLLECTED
 * - cancelled  -> REFUNDED or PARTIALLY_REFUNDED (based on policy)
 * - missed     -> REFUNDED or PARTIALLY_REFUNDED (based on policy)
 */
export function calculatePaymentState(
  appointmentStatus: string,
  paymentMethod: string,
  isFullRefund: boolean = true
): PaymentState {
  const status = (appointmentStatus || '').toLowerCase();
  const method = (paymentMethod || 'cash').toLowerCase();

  // Normalize appointment status (map pending -> confirmed, no_show -> missed)
  const normalizedStatus = normalizeAppointmentStatus(status);

  // Cash payment rules
  if (method === 'cash') {
    switch (normalizedStatus) {
      case 'confirmed':
        return 'NOT_COLLECTED';
      case 'completed':
        return 'COLLECTED';
      case 'cancelled':
      case 'missed':
        return 'NO_PAYMENT_REQUIRED';
      default:
        return 'NOT_COLLECTED';
    }
  }

  // Card payment rules
  if (method === 'card') {
    switch (normalizedStatus) {
      case 'confirmed':
      case 'completed':
        return 'COLLECTED';
      case 'cancelled':
      case 'missed':
        // For card payments, cancelled/missed means refund
        return isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      default:
        return 'COLLECTED'; // Card payments are typically collected upfront
    }
  }

  // Other payment methods - similar to card
  if (method === 'other') {
    switch (normalizedStatus) {
      case 'confirmed':
      case 'completed':
        return 'COLLECTED';
      case 'cancelled':
      case 'missed':
        return isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      default:
        return 'COLLECTED';
    }
  }

  // Default fallback
  return 'NOT_COLLECTED';
}

/**
 * Normalizes appointment status values
 * Maps: pending -> confirmed, no_show -> missed
 */
export function normalizeAppointmentStatus(status: string): AppointmentStatus {
  const normalized = (status || '').toLowerCase().trim();
  
  switch (normalized) {
    case 'pending':
      return 'confirmed';
    case 'no_show':
      return 'missed';
    case 'confirmed':
    case 'completed':
    case 'cancelled':
    case 'missed':
      return normalized as AppointmentStatus;
    default:
      return 'confirmed'; // Default fallback
  }
}

/**
 * Checks if a payment state should be included in revenue calculations
 * Only COLLECTED and PARTIALLY_REFUNDED (partial amount) should be included
 */
export function isRevenueEligible(paymentState: string | null | undefined): boolean {
  const state = (paymentState || '').toUpperCase();
  return state === 'COLLECTED' || state === 'PARTIALLY_REFUNDED';
}

/**
 * Gets the revenue amount for an appointment
 * For PARTIALLY_REFUNDED, this should return the net amount (total - refund)
 * For COLLECTED, this returns the full amount
 * For others, returns 0
 * 
 * This function accepts either:
 * - Internal PaymentState (e.g., 'COLLECTED')
 * - DB payment_status (e.g., 'paid') - will be derived first
 */
export function getRevenueAmount(
  totalAmount: number,
  paymentState: string | null | undefined,
  refundAmount?: number,
  appointmentStatus?: string | null,
  paymentMethod?: string | null
): number {
  let normalizedState: PaymentState;
  
  // If we have all parameters, derive the state from DB values
  if (appointmentStatus !== undefined && paymentMethod !== undefined) {
    normalizedState = derivePaymentState(appointmentStatus, paymentState, paymentMethod);
  } else {
    // Otherwise, treat as internal state or map legacy
  const state = (paymentState || '').toUpperCase();
  const legacyState = mapLegacyPaymentStatus(paymentState);
    normalizedState = legacyState || (state as PaymentState);
  }

  switch (normalizedState) {
    case 'COLLECTED':
      return totalAmount;
    case 'PARTIALLY_REFUNDED':
      return Math.max(0, totalAmount - (refundAmount || 0));
    case 'REFUNDED':
    case 'VOIDED':
    case 'NOT_COLLECTED':
    case 'NO_PAYMENT_REQUIRED':
    default:
      return 0;
  }
}

/**
 * Gets badge color classes for payment status display
 */
export function getPaymentStatusBadgeClasses(
  paymentState: string | null | undefined,
  paymentMethod: string | null | undefined
): string {
  const state = (paymentState || '').toUpperCase();
  
  // Map legacy statuses
  const legacyState = mapLegacyPaymentStatus(paymentState);
  const normalizedState = legacyState || state;

  switch (normalizedState) {
    case 'COLLECTED':
      return 'border-transparent bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/70';
    case 'NOT_COLLECTED':
      return 'border-transparent bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/70';
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED':
      return 'border-transparent bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70';
    case 'NO_PAYMENT_REQUIRED':
      return 'border-transparent bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200/70';
    case 'VOIDED':
      return 'border-transparent bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200';
    default:
      return 'border-transparent bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-200/70';
  }
}

/**
 * Payment method only (Card / Cash / Other). Does not include status.
 */
export function getPaymentMethodLabel(
  paymentMethod: string | null | undefined
): string {
  const method = (paymentMethod || '').toLowerCase().trim();
  if (!method || method === 'n/a') return '—';
  if (method === 'card') return 'Card';
  if (method === 'cash') return 'Cash';
  if (method === 'other') return 'Other';
  return method.charAt(0).toUpperCase() + method.slice(1);
}

/**
 * Payment status only (Paid / Pending / Refunded / Partially refunded / Collected).
 * Does not include payment method or appointment status.
 */
export function getPaymentStatusOnlyLabel(
  paymentState: string | null | undefined,
  paymentMethod?: string | null
): string {
  const method = (paymentMethod || '').toLowerCase().trim();
  if (!method || method === 'n/a') return '—';

  const legacyState = mapLegacyPaymentStatus(paymentState);
  const state = (legacyState || (paymentState || '').toUpperCase()).toString();

  switch (state) {
    case 'COLLECTED':
      return method === 'cash' ? 'Collected' : 'Paid';
    case 'NOT_COLLECTED':
      return 'Pending';
    case 'REFUNDED':
      return 'Refunded';
    case 'PARTIALLY_REFUNDED':
      return 'Partially refunded';
    case 'VOIDED':
      return 'Voided';
    case 'NO_PAYMENT_REQUIRED':
    default:
      return '—';
  }
}

/**
 * Short hover explanation for payment status badges (admin UI).
 */
export function getPaymentStatusTooltip(
  paymentState: string | null | undefined,
  paymentMethod?: string | null
): string | null {
  const legacyState = mapLegacyPaymentStatus(paymentState);
  const state = (legacyState || (paymentState || '').toUpperCase()).toString();

  switch (state) {
    case 'PARTIALLY_REFUNDED':
      return 'Customer was refunded after the cancellation fee was deducted. The salon kept the fee; the rest went back to the card.';
    case 'REFUNDED':
      return 'Full refund was issued to the customer (no cancellation fee kept).';
    case 'COLLECTED':
      return (paymentMethod || '').toLowerCase() === 'cash'
        ? 'Cash was collected for this appointment.'
        : 'Card payment was collected successfully.';
    case 'NOT_COLLECTED':
      return 'Payment has not been collected yet.';
    case 'VOIDED':
      return 'Appointment was cancelled before payment was collected.';
    default:
      return null;
  }
}

/** Optional DB link fields from mobile/backend reschedule (in addition to notes tags). */
export type RescheduleLinkHints = {
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

function hasRescheduledFromLink(
  notes: string | null | undefined,
  hints?: RescheduleLinkHints | null
): boolean {
  if (hints?.rescheduled_from_id) return true;
  if (!notes || typeof notes !== 'string') return false;
  return notes.toLowerCase().includes('[rescheduled_from');
}

/**
 * Checks if an appointment should be styled as "rescheduled" (purple badge).
 *
 * - Source (cancelled + fee tag / rescheduled_to_id / reason): always true — status is locked.
 * - Target (notes RESCHEDULED_FROM or rescheduled_from_id): true ONLY while still confirmed/pending.
 *   Once completed or missed, it graduates to its real status colour.
 */
export function isRescheduledAppointment(
  notes: string | null | undefined,
  status: string | null | undefined,
  hints?: RescheduleLinkHints | null
): boolean {
  const normalizedStatus = (status || '').toLowerCase();
  const normalizedNotes = typeof notes === 'string' ? notes.toLowerCase() : '';

  // Source (closed old visit): Status is Cancelled — not the purple "Rescheduled" badge.
  // Target: only purple while still confirmed/pending
  if (hasRescheduledFromLink(notes, hints)) {
    return normalizedStatus === 'confirmed' || normalizedStatus === 'pending';
  }

  return false;
}

/** Notes tag written when a visit is closed because it was moved (not a true cancel). */
export function notesIndicateClosedForReschedule(
  notes: string | null | undefined
): boolean {
  if (!notes || typeof notes !== 'string') return false;
  const n = notes.toLowerCase();
  return n.includes('[closed_for_reschedule]') || n.includes('[reschedule_fee_paid');
}

/**
 * Returns true for the ORIGINAL appointment that was rescheduled FROM.
 * Notes close/fee markers OR backend columns (rescheduled_to_id / cancellation_reason=rescheduled).
 * Business rule: status should NOT be changeable anymore.
 */
export function isRescheduleSourceAppointment(
  notes: string | null | undefined,
  status: string | null | undefined,
  hints?: RescheduleLinkHints | null
): boolean {
  if ((status || '').toLowerCase() !== 'cancelled') return false;

  if (hints?.rescheduled_to_id) return true;
  if (String(hints?.cancellation_reason || '').toLowerCase() === 'rescheduled') return true;

  return notesIndicateClosedForReschedule(notes);
}

/**
 * Returns true for the NEW appointment that was rescheduled TO.
 * Notes [RESCHEDULED_FROM:…] OR backend rescheduled_from_id.
 * Business rule: can only be changed to completed / missed (no confirmed/cancelled again).
 */
export function isRescheduleTargetAppointment(
  notes: string | null | undefined,
  hints?: RescheduleLinkHints | null
): boolean {
  return hasRescheduledFromLink(notes, hints);
}

/**
 * Extracts the original appointment ID from notes [RESCHEDULED_FROM:UUID]
 * or from backend rescheduled_from_id when provided.
 */
export function getRescheduledFromId(
  notes: string | null | undefined,
  hints?: RescheduleLinkHints | null
): string | null {
  if (hints?.rescheduled_from_id) {
    const id = String(hints.rescheduled_from_id).trim();
    if (id) return id;
  }
  if (!notes || typeof notes !== 'string') return null;
  const match = notes.match(/\[RESCHEDULED_FROM:([^\]]+)\]/i);
  return match ? match[1].trim() : null;
}

/**
 * Gets the display status label for an appointment.
 *
 * Rules:
 * - Source appointment (closed for reschedule): use real DB status (almost always Cancelled).
 *   Linkage is shown via Linked / Rescheduled-to UI, not by overriding Status.
 * - Target appointment (RESCHEDULED_FROM / rescheduled_from_id): "Rescheduled" ONLY while still
 *   confirmed/pending. Once marked completed or missed the real status is shown.
 * - All others: normal label mapping.
 */
export function getAppointmentStatusLabel(
  status: string | null | undefined,
  notes: string | null | undefined,
  hints?: RescheduleLinkHints | null
): string {
  const normalizedStatus = (status || '').toLowerCase();

  // Source (old visit closed because it moved): show Cancelled / real status — not "Rescheduled".
  if (isRescheduleSourceAppointment(notes, status, hints)) {
    if (normalizedStatus === 'no_show' || normalizedStatus === 'missed') return 'Missed';
    if (normalizedStatus === 'completed') return 'Completed';
    if (normalizedStatus === 'cancelled' || !normalizedStatus) return 'Cancelled';
    // Unexpected non-final source status — still prefer Cancelled for admin clarity.
    return 'Cancelled';
  }

  // Target appointment — only show "Rescheduled" while it is still confirmed/pending.
  // Once the admin marks it completed or missed, show the real status.
  if (isRescheduleTargetAppointment(notes, hints)) {
    if (normalizedStatus === 'confirmed' || normalizedStatus === 'pending') {
      return 'Rescheduled';
    }
    // Fall through — status has been finalised (completed / no_show)
  }

  // Standard label mapping (title case for consistent UI badges)
  if (normalizedStatus === 'no_show' || normalizedStatus === 'missed') {
    return 'Missed';
  }
  if (normalizedStatus === 'confirmed') return 'Confirmed';
  if (normalizedStatus === 'pending') return 'Pending';
  if (normalizedStatus === 'completed') return 'Completed';
  if (normalizedStatus === 'partially_completed') return 'Partially Completed';
  if (normalizedStatus === 'cancelled') return 'Cancelled';

  const raw = (status || '').replace(/_/g, ' ').trim();
  if (!raw) return 'Unknown';
  return raw.replace(/\b\w/g, (l) => l.toUpperCase());
}

/** Build hints from an appointment row (web notes and/or mobile DB columns). */
export function getRescheduleHints(apt: {
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
} | null | undefined): RescheduleLinkHints {
  if (!apt) return {};
  return {
    rescheduled_from_id: (apt as any).rescheduled_from_id ?? null,
    rescheduled_to_id: (apt as any).rescheduled_to_id ?? null,
    cancellation_reason: (apt as any).cancellation_reason ?? null,
  };
}

export type ActionByParty = 'Customer' | 'Admin' | 'System';

export type CancelOrRescheduleByInfo = {
  /** Field label in details UI */
  label: 'Cancelled By' | 'Rescheduled By';
  by: ActionByParty;
  /** Admin-provided reason when by === Admin (cancel / status change). */
  adminReason?: string | null;
};

const SYSTEM_CANCEL_REASONS = new Set([
  'hold_expired',
  'payment_abandoned',
]);

function resolveAdminActionReason(appt: {
  cancellation_reason?: string | null;
  admin_cancellation_reason?: string | null;
}): string | null {
  const admin = String(appt.admin_cancellation_reason || '').trim();
  if (admin) return admin;
  const reason = String(appt.cancellation_reason || '').trim();
  if (!reason) return null;
  const lower = reason.toLowerCase();
  // Codes / system markers — not human admin copy
  if (SYSTEM_CANCEL_REASONS.has(lower) || lower === 'rescheduled') return null;
  return reason;
}

/** Notes tag written when a visit is closed for reschedule (admin or customer). */
export function parseRescheduledByFromNotes(
  notes: string | null | undefined
): 'customer' | 'admin' | null {
  if (!notes || typeof notes !== 'string') return null;
  const match = notes.match(/\[RESCHEDULED_BY:(customer|admin)\]/i);
  if (!match) return null;
  return match[1].toLowerCase() === 'admin' ? 'admin' : 'customer';
}

function partyFromBookingSource(source: unknown): ActionByParty | null {
  const raw = String(source || '')
    .trim()
    .toLowerCase();
  if (raw === 'customer') return 'Customer';
  // POS / admin desk are salon-side actions
  if (raw === 'admin' || raw === 'pos') return 'Admin';
  return null;
}

function partyFromRoleTag(role: string | null | undefined): ActionByParty | null {
  const raw = String(role || '')
    .trim()
    .toLowerCase();
  if (raw === 'customer') return 'Customer';
  if (raw === 'admin' || raw === 'pos') return 'Admin';
  return null;
}

/**
 * Who cancelled or rescheduled this visit — display-only, no flow changes.
 *
 * Cancelled By:
 * - admin_cancellation_reason set → Admin
 * - system reasons (hold_expired / payment_abandoned) → System
 * - otherwise cancelled (non-reschedule) → Customer
 *
 * Rescheduled By (source closed for reschedule, or target still "Rescheduled"):
 * - [RESCHEDULED_BY:…] on the source notes (preferred)
 * - else linked replacement booking_source (admin/pos definitive; customer best-effort)
 * - else own booking_source on the reschedule target
 */
export function resolveCancelOrRescheduleBy(
  appt: {
    status?: string | null;
    notes?: string | null;
    cancellation_reason?: string | null;
    admin_cancellation_reason?: string | null;
    booking_source?: string | null;
    rescheduled_from_id?: string | null;
    rescheduled_to_id?: string | null;
  } | null | undefined,
  opts?: {
    linkedAppointment?: {
      notes?: string | null;
      booking_source?: string | null;
      status?: string | null;
      rescheduled_from_id?: string | null;
      rescheduled_to_id?: string | null;
      cancellation_reason?: string | null;
    } | null;
  }
): CancelOrRescheduleByInfo | null {
  if (!appt) return null;

  const notes = appt.notes ?? null;
  const hints = getRescheduleHints(appt);
  const isSource = isRescheduleSourceAppointment(notes, appt.status, hints);
  const isTarget = isRescheduleTargetAppointment(notes, hints);
  const status = String(appt.status || '').toLowerCase();
  const linked = opts?.linkedAppointment || null;

  // --- Rescheduled ---
  if (isSource) {
    const fromSourceNotes = partyFromRoleTag(parseRescheduledByFromNotes(notes));
    const fromLinkedNotes = partyFromRoleTag(parseRescheduledByFromNotes(linked?.notes));
    // Prefer salon-side booking_source on the replacement when present (never inherited as admin).
    const fromLinkedSource = partyFromBookingSource(linked?.booking_source);
    const by =
      fromSourceNotes ||
      fromLinkedNotes ||
      (fromLinkedSource === 'Admin' ? 'Admin' : null) ||
      fromLinkedSource ||
      null;
    if (!by) return null;
    return {
      label: 'Rescheduled By',
      by,
      adminReason: by === 'Admin' ? resolveAdminActionReason(appt) : null,
    };
  }

  if (isTarget && (status === 'confirmed' || status === 'pending')) {
    const fromOwnNotes = partyFromRoleTag(parseRescheduledByFromNotes(notes));
    // Source row (linked) may carry the RESCHEDULED_BY tag
    const fromLinkedNotes = partyFromRoleTag(parseRescheduledByFromNotes(linked?.notes));
    const fromOwnSource = partyFromBookingSource(appt.booking_source);
    const by =
      fromOwnNotes ||
      fromLinkedNotes ||
      (fromOwnSource === 'Admin' ? 'Admin' : null) ||
      fromOwnSource ||
      null;
    if (!by) return null;
    // Reason lives on the closed source when admin rescheduled
    const reasonAppt = linked || appt;
    return {
      label: 'Rescheduled By',
      by,
      adminReason: by === 'Admin' ? resolveAdminActionReason(reasonAppt as any) : null,
    };
  }

  // --- Cancelled (true cancel, not closed-for-reschedule) ---
  if (status !== 'cancelled') return null;

  const reason = String(appt.cancellation_reason || '')
    .trim()
    .toLowerCase();
  if (SYSTEM_CANCEL_REASONS.has(reason)) {
    return { label: 'Cancelled By', by: 'System', adminReason: null };
  }

  if (String(appt.admin_cancellation_reason || '').trim()) {
    return {
      label: 'Cancelled By',
      by: 'Admin',
      adminReason: resolveAdminActionReason(appt),
    };
  }

  return { label: 'Cancelled By', by: 'Customer', adminReason: null };
}