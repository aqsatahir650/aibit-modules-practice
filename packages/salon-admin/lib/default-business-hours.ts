/**
 * Default salon business hours — same shape Salon Profile persists via "Save Hours"
 * (long weekday keys + 12h range strings or "OFF").
 * Keep in sync with Backend/src/common/salon-business-hours.ts.
 */
export const DEFAULT_SALON_BUSINESS_HOURS: Record<string, string> = {
  monday: '9:00 AM - 5:00 PM',
  tuesday: '9:00 AM - 5:00 PM',
  wednesday: '9:00 AM - 5:00 PM',
  thursday: '9:00 AM - 5:00 PM',
  friday: '9:00 AM - 5:00 PM',
  saturday: '10:00 AM - 4:00 PM',
  sunday: 'OFF',
};
