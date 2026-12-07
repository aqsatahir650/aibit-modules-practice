import { EventEmitter } from 'events';

export const BOOKING_EVENTS = {
  CREATED: 'booking.created',
  CONFIRMED: 'booking.confirmed',
  CANCELLED: 'booking.cancelled',
  RESCHEDULED: 'booking.rescheduled',
  COMPLETED: 'booking.completed',
  REJECTED: 'booking.rejected',
  NO_SHOW: 'booking.noShow',
  STATUS_CHANGED: 'booking.statusChanged',
  AVAILABILITY_CHANGED: 'availability.changed',
};

const HOOK_MAP = {
  [BOOKING_EVENTS.CREATED]: 'onBookingCreated',
  [BOOKING_EVENTS.CONFIRMED]: 'onBookingConfirmed',
  [BOOKING_EVENTS.CANCELLED]: 'onBookingCancelled',
  [BOOKING_EVENTS.RESCHEDULED]: 'onBookingRescheduled',
  [BOOKING_EVENTS.COMPLETED]: 'onBookingCompleted',
  [BOOKING_EVENTS.REJECTED]: 'onBookingRejected',
  [BOOKING_EVENTS.NO_SHOW]: 'onBookingNoShow',
  [BOOKING_EVENTS.STATUS_CHANGED]: 'onBookingStatusChanged',
  [BOOKING_EVENTS.AVAILABILITY_CHANGED]: 'onAvailabilityChanged',
};

export function createBookingEventBus(hooks = {}) {
  const emitter = new EventEmitter();

  async function recordOutbox(tx, tenantId, eventName, payload) {
    await tx.query(
      `INSERT INTO booking_event_outbox (tenant_id, event_name, payload_json, status)
       VALUES (?, ?, ?, 'pending')`,
      [tenantId, eventName, JSON.stringify(payload)]
    );
  }

  async function emitAfterCommit(eventName, payload) {
    emitter.emit(eventName, payload);
    const hookName = HOOK_MAP[eventName];
    if (hookName && typeof hooks[hookName] === 'function') {
      try {
        await hooks[hookName](payload);
      } catch (err) {
        // Isolate extension hook failures from already-committed booking transactions
        console.error(`[BookingEventHook Error] ${hookName}:`, err?.message || err);
      }
    }
  }

  return {
    emitter,
    recordOutbox,
    emitAfterCommit,
    on: (eventName, listener) => emitter.on(eventName, listener),
    off: (eventName, listener) => emitter.off(eventName, listener),
  };
}
