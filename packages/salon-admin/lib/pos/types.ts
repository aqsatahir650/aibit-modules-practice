export type PreferenceMode = 'required' | 'preferred' | null;
export type ScheduleMode = 'sequential' | 'parallel';
/** Free-form same-day: Together (chain) vs By service (independent starts). */
export type ServiceSchedulingMode = 'continuous' | 'per_service';
export type SettlementMethod = 'refund' | 'credit' | 'future' | 'split' | null;

export interface PosClient {
  id: number | string;
  name: string;
  phone: string;
  email: string;
  visits: number;
  points: number;
  membership: string;
  notes: string;
  last: string;
  /** CRM / demo portrait URL when available */
  imageUrl?: string | null;
  /** CRM account status — POS client picker only lists active customers */
  isActive?: boolean;
}

export interface GuestProfile {
  id: string;
  type: 'guest';
  name: string;
  phone: string;
  email: string;
  createdAt: string;
}

export interface PosService {
  id: string;
  name: string;
  cat: string;
  duration: number;
  price: number;
  skills: string[];
  /** False when CRM service is inactive — show in POS but not selectable. */
  isActive?: boolean;
  /** False when no active pro at this branch can perform it — show but not selectable. */
  hasPro?: boolean;
}

export interface PosStaff {
  id: string;
  name: string;
  skills: string[];
  branch: string[];
  /** Professional portrait URL when available */
  imageUrl?: string | null;
}

export interface PosOfferServiceLink {
  serviceId: string;
  dayNumber: number;
  name?: string;
  duration?: number;
  price?: number;
}

export interface PosOffer {
  id: string;
  name: string;
  desc: string;
  type: 'none' | 'percent' | 'fixed';
  value: number;
  /** Live package metadata (website offers with linked services) */
  isPackage?: boolean;
  totalDays?: number;
  startsAt?: string | null;
  endsAt?: string | null;
  paymentMethods?: 'cash' | 'card' | 'both';
  services?: PosOfferServiceLink[];
  pricing?: {
    original?: number;
    discounted?: number;
    total?: number;
    savings?: number;
    discountPercent?: number;
  } | null;
}

export interface OrderLine {
  serviceId: string;
  proId: string | null;
  preferenceMode: PreferenceMode;
  preferredProId: string | null;
  /** HH:mm start when PosOrderState.serviceSchedulingMode is per_service */
  scheduledTime?: string | null;
}

/** One package visit — mirrors website daySelections (date + time + services/pros). */
export interface PosPackageVisit {
  dayNumber: number;
  date: string;
  time: string | null;
  lines: OrderLine[];
}

export interface PosOrderState {
  orderId: string;
  branch: string;
  step: number;
  source: string | null;
  client: PosClient | null;
  guest: boolean;
  guestProfile: GuestProfile | null;
  category: string;
  /** Services step: free-form services vs one live package */
  catalogMode: 'services' | 'packages';
  lines: OrderLine[];
  date: string;
  dateValue: string;
  /**
   * Package visits (website daySelections parity).
   * When set, lines/dateValue/time mirror the activePackageDay visit.
   * Also used for free-form duration splits (isDurationSplit).
   */
  packageVisits: PosPackageVisit[];
  /** 1-based visit being scheduled / assigned (packages + duration splits) */
  activePackageDay: number;
  /** @deprecated derived from packageVisits — kept for held-order migration */
  packageVisitDates: Record<number, string>;
  /**
   * Free-form multi-day schedule when cart duration exceeds open hours
   * (website isDurationSplit parity — no offerId on create).
   */
  isDurationSplit: boolean;
  time: string | null;
  scheduleMode: ScheduleMode;
  /**
   * Free-form same-day scheduling (website / Appointments parity).
   * continuous = Together; per_service = By service (gaps allowed).
   * Ignored for packages and Multi-visit duration splits.
   */
  serviceSchedulingMode: ServiceSchedulingMode;
  offer: string;
  /** @deprecated kept for held-order drafts; payment UI uses manualDiscount* */
  voucher: number;
  /** @deprecated kept for held-order drafts; payment UI no longer collects tips */
  tip: number;
  referral: string;
  notes: string;
  /** Desk manual discount on Payment step: percent (0–100) or fixed currency amount */
  manualDiscountMode: 'percent' | 'fixed';
  manualDiscountValue: number;
  payment: string;
  paymentTreatment: string;
  status: string;
  changeMode: boolean;
  originalOrder: ExistingOrder | null;
  originalPaidAmount: number;
  changeReason: string;
  settlementMethod: SettlementMethod;
  settlementRefund: number;
  settlementCredit: number;
  settlementFutureDeposit: number;
  settlementProcessed: boolean;
  settlementReference: string | null;
  settlementProcessedAt: string | null;
  heldAt?: string;
  completedAt?: string;
  total?: number;
  appointmentHoursAway?: number;
}

export interface ExistingOrder {
  orderId: string;
  status: string;
  branch: string;
  source: string;
  /** API booking channel: pos | customer | admin */
  bookingSource?: string | null;
  client: PosClient;
  guest: boolean;
  guestProfile: GuestProfile | null;
  date: string;
  dateValue: string;
  time: string;
  scheduleMode: ScheduleMode;
  lines: { serviceId: string; proId: string }[];
  offer: string;
  voucher: number;
  tip: number;
  payment: string;
  paymentTreatment: string;
  /** Stored booking total from API (`appointments.total_amount`) — source of truth for Existing Orders. */
  totalAmount: number;
  /** Amount collected so far (full total when payment_status is paid). */
  paidAmount: number;
  createdAt: string;
  appointmentHoursAway: number;
}

export interface ChangeFinancials {
  originalTotal: number;
  revisedTotal: number;
  delta: number;
  paid: number;
  reduction: number;
  cancellationFee: number;
  settlementBalance: number;
  remainingDue: number;
  policyBand: { minHours: number; feePercent: number; label: string } | null;
  gatewayFeePercent: number;
  action: string;
}

export interface SettlementPreview {
  refundGross: number;
  gatewayFee: number;
  refundNet: number;
  credit: number;
  futureDeposit: number;
  resolved: number;
  unallocated: number;
}

export interface PreferredPending {
  lineIndex: number;
  proId: string;
  serviceStart: number;
  mode: 'required' | 'preferred';
}
