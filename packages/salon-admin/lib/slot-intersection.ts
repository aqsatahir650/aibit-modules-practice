/**
 * Utility functions for calculating time slot intersections
 * across multiple professionals
 */

export interface TimeSlot {
  start: string; // HH:mm format
  end: string; // HH:mm format
  display: string;
}

export interface ProfessionalAvailability {
  professionalId: string;
  slots: TimeSlot[];
}

/**
 * Check if two time ranges overlap
 */
function timeRangesOverlap(
  start1: Date,
  end1: Date,
  start2: Date,
  end2: Date
): boolean {
  return start1 < end2 && start2 < end1;
}

/**
 * Check if a time slot is available (not blocked by booked times or breaks)
 */
function isSlotAvailable(
  slotStart: Date,
  slotEnd: Date,
  blockedRanges: Array<{ start: Date; end: Date }>,
  appointmentDate: string
): boolean {
  for (const blocked of blockedRanges) {
    if (timeRangesOverlap(slotStart, slotEnd, blocked.start, blocked.end)) {
      return false;
    }
  }
  return true;
}

/**
 * Convert time string (HH:mm) to Date object for a specific date
 */
function timeToDate(timeStr: string, dateStr: string): Date {
  return new Date(`${dateStr}T${timeStr}`);
}

/**
 * Calculate the intersection of available time slots across multiple professionals
 * 
 * @param professionalAvailabilities Array of availability data for each professional
 * @param appointmentDate The date for the appointment (YYYY-MM-DD)
 * @param totalDuration Total duration in minutes for all services combined
 * @param slotInterval Interval between slots in minutes (default: 15)
 * @returns Array of time slots where ALL professionals are available
 */
export function calculateSlotIntersection(
  professionalAvailabilities: ProfessionalAvailability[],
  appointmentDate: string,
  totalDuration: number,
  slotInterval: number = 15
): TimeSlot[] {
  if (professionalAvailabilities.length === 0) {
    return [];
  }

  // If only one professional, return their slots directly
  if (professionalAvailabilities.length === 1) {
    return professionalAvailabilities[0].slots;
  }

  // Find the common time range (intersection of all working hours)
  const allSlots: TimeSlot[] = [];
  
  // Get all unique start times from all professionals
  const allStartTimes = new Set<string>();
  professionalAvailabilities.forEach((pro) => {
    pro.slots.forEach((slot) => {
      allStartTimes.add(slot.start);
    });
  });

  // For each potential start time, check if all professionals are available
  const sortedStartTimes = Array.from(allStartTimes).sort();
  
  for (const startTime of sortedStartTimes) {
    const slotStart = timeToDate(startTime, appointmentDate);
    const slotEnd = new Date(slotStart.getTime() + totalDuration * 60000);
    const endTimeStr = `${String(slotEnd.getHours()).padStart(2, '0')}:${String(slotEnd.getMinutes()).padStart(2, '0')}`;

    // Check if this slot is available for ALL professionals
    let isAvailableForAll = true;
    
    for (const pro of professionalAvailabilities) {
      // Check if this professional has a slot that covers this time
      const hasMatchingSlot = pro.slots.some((slot) => {
        const slotStartDate = timeToDate(slot.start, appointmentDate);
        const slotEndDate = timeToDate(slot.end, appointmentDate);
        
        // The slot must start at or before our start time
        // and end at or after our end time
        // This ensures the entire appointment duration fits within the professional's available slot
        return slotStartDate.getTime() <= slotStart.getTime() && slotEndDate.getTime() >= slotEnd.getTime();
      });

      if (!hasMatchingSlot) {
        isAvailableForAll = false;
        break;
      }
    }

    if (isAvailableForAll) {
      const startDisplay = formatTimeDisplay(slotStart);
      const endDisplay = formatTimeDisplay(slotEnd);
      allSlots.push({
        start: startTime,
        end: endTimeStr,
        display: `${startDisplay} - ${endDisplay}`,
      });
    }
  }

  // Remove duplicate slots and sort
  const uniqueSlots = Array.from(
    new Map(allSlots.map((slot) => [slot.start, slot])).values()
  ).sort((a, b) => a.start.localeCompare(b.start));

  return uniqueSlots;
}

/**
 * Format time for display (h:mm AM/PM)
 */
function formatTimeDisplay(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  const displayMinutes = minutes.toString().padStart(2, '0');
  return `${displayHours}:${displayMinutes} ${ampm}`;
}

/**
 * Group slots into morning, afternoon, and evening
 */
export function groupSlotsByTimeOfDay(slots: TimeSlot[]): {
  morning: TimeSlot[];
  afternoon: TimeSlot[];
  evening: TimeSlot[];
} {
  const morning: TimeSlot[] = [];
  const afternoon: TimeSlot[] = [];
  const evening: TimeSlot[] = [];

  slots.forEach((slot) => {
    const [hour] = slot.start.split(':').map(Number);
    if (hour < 12) {
      morning.push(slot);
    } else if (hour < 17) {
      afternoon.push(slot);
    } else {
      evening.push(slot);
    }
  });

  return { morning, afternoon, evening };
}

