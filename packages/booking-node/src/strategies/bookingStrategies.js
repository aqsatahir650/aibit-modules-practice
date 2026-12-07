import { ValidationError } from '../core/errors/AppError.js';

export const BOOKING_STRATEGIES = {
  appointment: {
    id: 'appointment',
    label: 'Appointment-Based',
    resolveDurationAndCapacity({ service, requestedDuration, resource }) {
      const duration = requestedDuration
        ? Number(requestedDuration)
        : Number(service.duration_minutes || 60);
      if (service.min_duration_minutes && duration < service.min_duration_minutes) {
        throw new ValidationError(`Duration must be at least ${service.min_duration_minutes} minutes.`);
      }
      if (service.max_duration_minutes && duration > service.max_duration_minutes) {
        throw new ValidationError(`Duration cannot exceed ${service.max_duration_minutes} minutes.`);
      }
      return {
        durationMinutes: duration,
        capacity: Math.max(1, Number(resource.capacity || 1)),
      };
    },
  },
  fixed_duration: {
    id: 'fixed_duration',
    label: 'Fixed-Duration',
    resolveDurationAndCapacity({ service, resource }) {
      return {
        durationMinutes: Number(service.duration_minutes || 60),
        capacity: Math.max(1, Number(resource.capacity || 1)),
      };
    },
  },
  capacity: {
    id: 'capacity',
    label: 'Capacity-Based',
    resolveDurationAndCapacity({ service, resource }) {
      return {
        durationMinutes: Number(service.duration_minutes || 60),
        capacity: Math.max(1, Number(resource.capacity || service.capacity || 1)),
      };
    },
  },
};

export function resolveBookingStrategy(mode = 'appointment') {
  return BOOKING_STRATEGIES[mode] || BOOKING_STRATEGIES.appointment;
}
