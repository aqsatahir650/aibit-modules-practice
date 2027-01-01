/** Cart validation / checkout error codes (frontend targeted edit). */
export const CART_ERROR_CODES = [
  "SERVICE_INACTIVE",
  "PROFESSIONAL_INACTIVE",
  "SLOT_TAKEN",
  "SLOT_OUTSIDE_HOURS",
  "OFFER_EXPIRED",
  "OFFER_INACTIVE",
  "PRICE_CHANGED",
  "SALON_MISMATCH",
  "INVALID_CART_ITEM",
  "CART_INTERNAL_CONFLICT",
] as const;

export type CartErrorCode = (typeof CART_ERROR_CODES)[number];

export type CartBookingType = "normal" | "multi_day" | "offer";
export type CartSchedulingMode = "continuous" | "per_service";
export type CartPackageManageMode = "all" | "per_day" | null;

export type CartServiceLine = {
  serviceId: string;
  professionalId: string | null;
  allowAnyProfessional: boolean;
  date: string;
  startTime: string;
  endTime: string;
  dayNumber: number;
  durationMinutes: number;
  priceSnapshot: number;
};

export type CartDaySelection = {
  dayNumber: number;
  date: string;
  startTime: string;
  endTime: string;
};

export type CartPricingSnapshot = {
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
};

export type CartOfferPolicySnapshot = {
  allowCancel: boolean;
  allowReschedule: boolean;
  paymentMethods: Array<"cash" | "card">;
};

export type CartItemPayload = {
  bookingType: CartBookingType;
  salonId: string;
  offerId?: string | null;
  schedulingMode?: CartSchedulingMode;
  packageManageMode?: CartPackageManageMode;
  services: CartServiceLine[];
  daySelections?: CartDaySelection[] | null;
  pricingSnapshot?: CartPricingSnapshot | null;
  offerPolicySnapshot?: CartOfferPolicySnapshot | null;
};

export type CartItemView = CartItemPayload & {
  id: string;
  createdAt: string;
  updatedAt: string;
};

export type CartView = {
  id: string;
  salonId: string;
  userId: string | null;
  guestToken: string | null;
  items: CartItemView[];
  createdAt: string;
  updatedAt: string;
};

export type CartItemError = {
  code: CartErrorCode;
  field?: string | null;
  serviceId?: string | null;
  dayNumber?: number | null;
  message: string;
  oldPrice?: number;
  newPrice?: number;
};

export type CartValidateItemResult = {
  cartItemId: string;
  ok: boolean;
  errors: CartItemError[];
  pricing?: { total: number; currency: string; subtotal?: number; discount?: number; tax?: number };
};

export type CartTimeBlock = {
  cartItemId: string;
  date: string;
  startTime: string;
  endTime: string;
  professionalId: string | null;
};
