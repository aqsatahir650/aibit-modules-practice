export const AUDIENCES = ["admin", "customer_web", "customer_mobile"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const CUSTOMER_ROLES = ["customer", "web_customer"] as const;
export const ADMIN_TYPES = ["super_admin", "admin", "moderator"] as const;

export const APPOINTMENT_STATUSES = ["pending", "confirmed", "completed", "cancelled", "no_show"] as const;
export const PAYMENT_STATUSES = ["unpaid", "paid", "partial", "refunded"] as const;
export const PAYMENT_METHODS = ["cash", "card", "other"] as const;

export const SUPPORT_STATUSES = ["pending", "in_progress", "resolved", "closed"] as const;

export const REFERENCE_PREFIX: Record<string, string> = {
  appointment: "APT",
  payment: "PAY",
  customer: "CUS",
  professional: "PRO",
  salon: "SAL",
  service: "SVC",
  category: "CAT",
  review: "REV",
  support: "SUP",
  /** Parent Single booking (1 visit) — SING-YYYYMM-#### */
  booking_single: "SING",
  /** Parent Multi-visit / Package bundle — BUN-YYYYMM-#### */
  booking_bundle: "BUN",
  /** @deprecated kept for lookup of legacy MAIN- rows during transition */
  main_booking: "MAIN",
};

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 500;

/** Booking / availability */
export const SLOT_STEP_MINUTES = 15;
export const SAME_DAY_LEAD_MINUTES = 30;
export const MAX_OFFER_WINDOW_DAYS = 31;
export const DEFAULT_OPEN_MINUTES = 8 * 60;
export const PAYMENT_HOLD_TTL_MINUTES = 30;
/** Share of total charged online when customer chooses pay-now split */
export const PAY_NOW_PERCENT = 30;

/** Account rules — enforced on register / reset / change only (not login). */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 16;
export const DOB_MIN_AGE_YEARS = 0;
export const ALLOWED_GENDERS = ["male", "female", "other", "prefer_not_to_say"] as const;

/** Terminal appointment statuses (cannot transition out) */
export const TERMINAL_APPOINTMENT_STATUSES = ["completed", "cancelled", "no_show"] as const;

/** Hardcoded promo catalog (replace with DB table later if needed) */
export const PROMO_CODES = [
  { code: "SAVE30", amountUsd: 30 },
  { code: "FIRST20", amountUsd: 20 },
] as const;

/** Admin module permission keys */
export const ADMIN_PERMISSION_KEYS = [
  "appointments",
  "customers",
  "payments",
  "services",
  "professionals",
  "offers",
  "reports",
  "settings",
  "support",
] as const;

export type AdminPermissionKey = (typeof ADMIN_PERMISSION_KEYS)[number];

/** Upload buckets and who may write to them */
export const UPLOAD_BUCKETS = {
  "profile-images": ["customer", "admin"],
  "admin-profile-img": ["admin"],
  "salon-images": ["admin"],
  "professional-images": ["admin"],
  "service-images": ["admin"],
} as const;

export type UploadBucket = keyof typeof UPLOAD_BUCKETS;
