/**
 * Default salon business hours — matches Admin Salon Profile "Save Hours" shape
 * (long weekday keys + "h:mm AM/PM - h:mm AM/PM" or "OFF").
 * Used when a new branch is created without hours (e.g. "Start fresh").
 */
export const DEFAULT_SALON_BUSINESS_HOURS: Record<string, string> = {
  monday: "9:00 AM - 5:00 PM",
  tuesday: "9:00 AM - 5:00 PM",
  wednesday: "9:00 AM - 5:00 PM",
  thursday: "9:00 AM - 5:00 PM",
  friday: "9:00 AM - 5:00 PM",
  saturday: "10:00 AM - 4:00 PM",
  sunday: "OFF",
};

/** True when stored/payload hours have at least one day entry. */
export function hasUsableSalonBusinessHours(raw: unknown): boolean {
  if (raw == null || raw === "") return false;
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  return Object.keys(parsed as Record<string, unknown>).length > 0;
}
