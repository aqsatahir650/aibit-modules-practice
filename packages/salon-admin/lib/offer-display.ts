import { api, asList, fetchAllPages } from '@/lib/api-client';
import { normalizeStoredTaxInfo } from '@/lib/tax-calculator';
import {
  getRescheduleHints,
  isRescheduleSourceAppointment,
} from '@/lib/payment-status';

export type OfferMeta = {
  id: string;
  title: string;
  subtitle: string | null;
  discount_percent: number;
  total_days: number;
  is_active: boolean | number | string | null;
  starts_at?: string | null;
  ends_at?: string | null;
};

export type DealSibling = {
  id: string;
  offer_id: string | null;
  group_booking_id: string | null;
  appointment_date: string;
  appointment_time: string | null;
  total_amount: number;
  services: unknown;
  reference_id?: string | null;
  status?: string | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  payment_reference_id?: string | null;
  payment_intent_id?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
};

export type DealContext = {
  offersById: Record<string, OfferMeta>;
  siblingsByGroupId: Record<string, DealSibling[]>;
};

export type DealPackagePricing = {
  packagePaidUSD: number;
  packageCatalogUSD: number | null;
  discountPercent: number;
  chargedAppointmentId: string | null;
};

export type DealVisitInfo = {
  offerId: string;
  title: string;
  subtitle: string | null;
  discountPercent: number;
  isActive: boolean;
  day: number | null;
  totalDays: number;
  dayLabel: string | null;
  packageLabel: string;
  visitAmountUSD: number;
  /** @deprecated prefer packageCatalogUSD for money display */
  catalogEstimateUSD: number | null;
  packageCatalogUSD: number | null;
  packagePaidUSD: number;
  packageTotalUSD: number | null;
  visitIncluded: boolean;
  chargedAppointmentId: string | null;
  siblingCount: number;
  siblings: DealSibling[];
  groupKey: string;
};

export type DealDisplayRow<T> =
  | { kind: 'regular'; appointment: T }
  | {
      kind: 'deal-parent';
      groupKey: string;
      appointments: T[];
      primary: T;
      deal: DealVisitInfo;
      pricing: DealPackagePricing;
    }
  | {
      kind: 'deal-visit';
      appointment: T;
      groupKey: string;
      deal: DealVisitInfo;
      pricing: DealPackagePricing;
      included: boolean;
    };

type AppointmentLike = {
  id: string;
  offer_id?: string | null;
  group_booking_id?: string | null;
  package_manage_mode?: 'all' | 'per_day' | null;
  appointment_date?: string | null;
  appointment_time?: string | null;
  total_amount?: number | null;
  services?: unknown;
  professional_data?: unknown;
  reference_id?: string | null;
  status?: string | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  main_id?: string | null;
  main_reference_id?: string | null;
  main_booking_type?: string | null;
  main_booking?: {
    id?: string;
    reference_id?: string | null;
    booking_type?: string | null;
    label?: string | null;
  } | null;
};

export type VisitAmountTaxOptions = {
  /** Salon tax % fallback when appointment has no stored tax_info */
  salonTaxPercent?: number | null;
  salonTaxEnabled?: boolean | null;
  /** Offer discount % for visit-share Amount (list). Falls back to synced pricing. */
  offerDiscountPercent?: number | null;
};

function readProfessionalData(apt: AppointmentLike): Record<string, unknown> | null {
  const raw = apt.professional_data;
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function asArray(services: unknown): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray((services as any).items)) {
    return (services as any).items;
  }
  return [];
}

function pickNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const num = Number(value);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

export type PackageManageMode = 'all' | 'per_day';

/**
 * How a grouped booking is managed.
 * Prefer API `package_manage_mode`; fall back to offer_id / group_booking_id.
 */
export function resolvePackageManageMode(
  apt: AppointmentLike | null | undefined
): PackageManageMode | null {
  if (!apt) return null;
  const explicit = apt.package_manage_mode;
  if (explicit === 'all' || explicit === 'per_day') return explicit;
  if (!apt.group_booking_id) return null;
  return apt.offer_id ? 'all' : 'per_day';
}

export function isOfferPackageManageAll(apt: AppointmentLike | null | undefined): boolean {
  return resolvePackageManageMode(apt) === 'all';
}

export function isPerDayGroupBooking(apt: AppointmentLike | null | undefined): boolean {
  return resolvePackageManageMode(apt) === 'per_day';
}

export function isDealAppointment(apt: AppointmentLike | null | undefined): boolean {
  return isOfferPackageManageAll(apt);
}

/** Offer package group key (package-managed deals only). */
export function getDealGroupKey(apt: AppointmentLike): string | null {
  if (resolvePackageManageMode(apt) !== 'all') return null;
  if (apt.group_booking_id) return `group:${apt.group_booking_id}`;
  return apt.offer_id ? `solo:${apt.id}` : null;
}

/** Any multi-visit checkout group (offer or per-day). */
export function getBookingGroupKey(apt: AppointmentLike): string | null {
  if (!apt.group_booking_id) return null;
  return `group:${apt.group_booking_id}`;
}

/** Day index within a group (1-based), by appointment date/time order. */
export function getGroupVisitDayNumber(
  apt: AppointmentLike,
  siblings: Array<Pick<DealSibling, 'id' | 'appointment_date' | 'appointment_time'>>
): number {
  if (!siblings.length) return 1;
  const ordered = [...siblings].sort((a, b) => {
    const da = `${a.appointment_date || ''}T${a.appointment_time || ''}`;
    const db = `${b.appointment_date || ''}T${b.appointment_time || ''}`;
    return da.localeCompare(db);
  });
  const idx = ordered.findIndex((s) => s.id === apt.id);
  return idx >= 0 ? idx + 1 : 1;
}

/**
 * Live Visit N / total for Admin Notes (and badges): same generation numbering
 * as the appointments list. Ignores stale [Day N]/[Visit N] note tags.
 */
export function resolveLiveMultiDayVisitNumbering(
  apt: AppointmentLike | null | undefined,
  siblings: DealSibling[] | null | undefined
): { visitNumber: number; totalVisits: number; numberingSiblings: DealSibling[] } | null {
  if (!apt?.id) return null;
  const all = Array.isArray(siblings) ? siblings.filter((s) => s?.id) : [];
  if (all.length < 2) return null;

  const aptIsSource = isDealSiblingRescheduleSource(apt);
  const numberingSiblings = aptIsSource
    ? getPackageGenerationVisits(apt, all)
    : getActivePackageSiblings(all);

  if (numberingSiblings.length < 2) return null;

  const visitNumber = getGroupVisitDayNumber(apt, numberingSiblings);
  return {
    visitNumber,
    totalVisits: numberingSiblings.length,
    numberingSiblings,
  };
}

export function getServiceDayNumber(service: any): number | null {
  const day = pickNumber(
    service?.day_number,
    service?.dayNumber,
    service?.day,
    service?.visit_day,
    service?.payload?.day_number,
    service?.service_payload?.day_number,
    service?.metadata?.day_number
  );
  if (day === null || day < 1) return null;
  return Math.floor(day);
}

export function getServiceLinePriceUSD(service: any): number {
  return (
    pickNumber(
      service?.price,
      service?.service_price,
      service?.price_from,
      service?.total,
      service?.total_price,
      service?.total_amount,
      service?.amount,
      service?.line_total,
      service?.line_total_amount
    ) || 0
  );
}

export type VisitAmountBreakdown = {
  subtotalUSD: number;
  taxAmountUSD: number;
  taxPercentage: number;
  totalUSD: number;
  taxEnabled: boolean;
};

/** Offer multi-day package: one shared bill (Day 1 total, siblings $0). */
export function isOfferPackageAppointment(
  apt: AppointmentLike | null | undefined
): boolean {
  return Boolean(apt?.offer_id && apt?.group_booking_id);
}

/**
 * Per-visit money breakdown for table Amount.
 *
 * Offer packages: that day's services × (1 − offer%) + tax (visit share).
 * Package ledger total ($24,360) belongs in detail / parent package UI — not here.
 *
 * Per-day groups / standalone: prefer `total_amount`, else that day's services + tax.
 */
export function getAppointmentVisitAmountBreakdown(
  apt: AppointmentLike | null | undefined,
  options?: VisitAmountTaxOptions
): VisitAmountBreakdown {
  const empty: VisitAmountBreakdown = {
    subtotalUSD: 0,
    taxAmountUSD: 0,
    taxPercentage: 0,
    totalUSD: 0,
    taxEnabled: false,
  };
  if (!apt) return empty;

  const servicesSum = asArray(apt.services).reduce(
    (sum, service) => sum + getServiceLinePriceUSD(service),
    0
  );
  const totalAmount = Number(apt.total_amount || 0);
  const isGroup = Boolean(apt.group_booking_id);
  const proData = readProfessionalData(apt);
  const taxInfo = normalizeStoredTaxInfo(proData?.tax_info);
  const syncedPricing =
    proData?.pricing && typeof proData.pricing === 'object'
      ? (proData.pricing as Record<string, unknown>)
      : null;

  const resolveTax = (
    subtotal: number
  ): { taxAmount: number; taxPercentage: number; taxEnabled: boolean } => {
    if (subtotal <= 0.009) return { taxAmount: 0, taxPercentage: 0, taxEnabled: false };

    // Prefer package quote tax % (same rate applied to each visit share)
    const quoteTaxPct = Number(syncedPricing?.taxPercent ?? 0);
    if (quoteTaxPct > 0 && quoteTaxPct <= 40) {
      const taxAmount = Number(((subtotal * quoteTaxPct) / 100).toFixed(2));
      return {
        taxAmount,
        taxPercentage: quoteTaxPct,
        taxEnabled: taxAmount > 0.009,
      };
    }

    if (taxInfo?.taxEnabled && taxInfo.taxPercentage > 0 && taxInfo.taxPercentage <= 40) {
      if (
        taxInfo.subtotal > 0.009 &&
        Math.abs(taxInfo.subtotal - subtotal) <= Math.max(0.5, subtotal * 0.15)
      ) {
        return {
          taxAmount: Number(taxInfo.taxAmount.toFixed(2)),
          taxPercentage: taxInfo.taxPercentage,
          taxEnabled: taxInfo.taxAmount > 0.009,
        };
      }
      const taxAmount = Number(((subtotal * taxInfo.taxPercentage) / 100).toFixed(2));
      return {
        taxAmount,
        taxPercentage: taxInfo.taxPercentage,
        taxEnabled: taxAmount > 0.009,
      };
    }

    const salonPct = Number(options?.salonTaxPercent || 0);
    if (options?.salonTaxEnabled && salonPct > 0 && salonPct <= 40) {
      const taxAmount = Number(((subtotal * salonPct) / 100).toFixed(2));
      return {
        taxAmount,
        taxPercentage: salonPct,
        taxEnabled: taxAmount > 0.009,
      };
    }

    return { taxAmount: 0, taxPercentage: 0, taxEnabled: false };
  };

  // Offer package list Amount = visit share (catalog − offer% + tax), not ledger $0 / full package
  if (isOfferPackageAppointment(apt)) {
    if (servicesSum <= 0.009) return empty;
    const discountPct = Math.min(
      100,
      Math.max(
        0,
        Number(
          options?.offerDiscountPercent ??
            syncedPricing?.discountPercent ??
            0
        )
      )
    );
    const afterOffer = Number((servicesSum * (1 - discountPct / 100)).toFixed(2));
    const tax = resolveTax(afterOffer);
    return {
      subtotalUSD: Number(servicesSum.toFixed(2)),
      taxAmountUSD: tax.taxAmount,
      taxPercentage: tax.taxPercentage,
      totalUSD: Number((afterOffer + tax.taxAmount).toFixed(2)),
      taxEnabled: tax.taxEnabled,
    };
  }

  // Per-day group: each visit keeps its own ledger total when present
  if (isGroup && totalAmount > 0.009) {
    if (servicesSum > 0.009 && totalAmount > servicesSum + 0.009) {
      const inferredTax = Number((totalAmount - servicesSum).toFixed(2));
      const inferredPct = (inferredTax / servicesSum) * 100;
      if (inferredPct > 0 && inferredPct <= 40) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: inferredTax,
          taxPercentage: inferredPct,
          totalUSD: totalAmount,
          taxEnabled: true,
        };
      }
    }
    const tax = resolveTax(servicesSum > 0.009 ? servicesSum : totalAmount);
    if (servicesSum > 0.009 && tax.taxEnabled) {
      const rebuilt = Number((servicesSum + tax.taxAmount).toFixed(2));
      const pricingTotal = Number(syncedPricing?.total ?? 0);
      // Snapshot tax-in total matches rebuilt → use it (fixes pre-tax total_amount bugs)
      if (
        pricingTotal > 0.009 &&
        Math.abs(pricingTotal - rebuilt) <= 0.05 &&
        Math.abs(totalAmount - rebuilt) > 0.05
      ) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: pricingTotal,
          taxEnabled: true,
        };
      }
      // total_amount looks like pre-tax subtotal → display tax-in rebuilt total
      if (Math.abs(totalAmount - servicesSum) <= 0.05 && Math.abs(rebuilt - totalAmount) > 0.05) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: rebuilt,
          taxEnabled: true,
        };
      }
      // Server total already tax-in / discounted
      if (Math.abs(rebuilt - totalAmount) <= 0.05) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: totalAmount,
          taxEnabled: true,
        };
      }
      // Cannot reconcile tax with total — show total only (never lie)
      return {
        subtotalUSD: servicesSum > 0.009 ? Number(servicesSum.toFixed(2)) : totalAmount,
        taxAmountUSD: 0,
        taxPercentage: 0,
        totalUSD: totalAmount,
        taxEnabled: false,
      };
    }
    return {
      subtotalUSD: servicesSum > 0.009 ? Number(servicesSum.toFixed(2)) : totalAmount,
      taxAmountUSD: 0,
      taxPercentage: 0,
      totalUSD: totalAmount,
      taxEnabled: false,
    };
  }

  // Empty ledger + services (e.g. unpaid hold): services + tax
  if (totalAmount <= 0.009 && servicesSum > 0.009) {
    const tax = resolveTax(servicesSum);
    return {
      subtotalUSD: Number(servicesSum.toFixed(2)),
      taxAmountUSD: tax.taxAmount,
      taxPercentage: tax.taxPercentage,
      totalUSD: Number((servicesSum + tax.taxAmount).toFixed(2)),
      taxEnabled: tax.taxEnabled,
    };
  }

  // Standalone with server total: prefer total_amount; still derive tax display from services
  if (!isGroup && totalAmount > 0.009) {
    if (servicesSum > 0.009 && totalAmount > servicesSum + 0.009) {
      const inferredTax = Number((totalAmount - servicesSum).toFixed(2));
      const inferredPct = (inferredTax / servicesSum) * 100;
      if (inferredPct > 0 && inferredPct <= 40) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: inferredTax,
          taxPercentage: inferredPct,
          totalUSD: totalAmount,
          taxEnabled: true,
        };
      }
    }
    const tax = resolveTax(servicesSum > 0.009 ? servicesSum : totalAmount);
    if (servicesSum > 0.009 && tax.taxEnabled) {
      const rebuilt = Number((servicesSum + tax.taxAmount).toFixed(2));
      const pricingTotal = Number(syncedPricing?.total ?? 0);
      if (
        pricingTotal > 0.009 &&
        Math.abs(pricingTotal - rebuilt) <= 0.05 &&
        Math.abs(totalAmount - rebuilt) > 0.05
      ) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: pricingTotal,
          taxEnabled: true,
        };
      }
      if (Math.abs(totalAmount - servicesSum) <= 0.05 && Math.abs(rebuilt - totalAmount) > 0.05) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: rebuilt,
          taxEnabled: true,
        };
      }
      if (Math.abs(rebuilt - totalAmount) <= 0.05) {
        return {
          subtotalUSD: Number(servicesSum.toFixed(2)),
          taxAmountUSD: tax.taxAmount,
          taxPercentage: tax.taxPercentage,
          totalUSD: totalAmount,
          taxEnabled: true,
        };
      }
      return {
        subtotalUSD: Number(servicesSum.toFixed(2)),
        taxAmountUSD: 0,
        taxPercentage: 0,
        totalUSD: totalAmount,
        taxEnabled: false,
      };
    }
    return {
      subtotalUSD: servicesSum > 0.009 ? Number(servicesSum.toFixed(2)) : totalAmount,
      taxAmountUSD: 0,
      taxPercentage: 0,
      totalUSD: totalAmount,
      taxEnabled: false,
    };
  }

  if (servicesSum > 0.009) {
    const tax = resolveTax(servicesSum);
    return {
      subtotalUSD: Number(servicesSum.toFixed(2)),
      taxAmountUSD: tax.taxAmount,
      taxPercentage: tax.taxPercentage,
      totalUSD: Number((servicesSum + tax.taxAmount).toFixed(2)),
      taxEnabled: tax.taxEnabled,
    };
  }

  return { ...empty, totalUSD: totalAmount, subtotalUSD: totalAmount };
}

/** Amount to show for one appointment row (one visit/day). */
export function getAppointmentVisitAmountUSD(
  apt: AppointmentLike | null | undefined,
  options?: VisitAmountTaxOptions
): number {
  return getAppointmentVisitAmountBreakdown(apt, options).totalUSD;
}

function sortSiblings(a: DealSibling, b: DealSibling): number {
  const dateCmp = String(a.appointment_date || '').localeCompare(String(b.appointment_date || ''));
  if (dateCmp !== 0) return dateCmp;
  return String(a.appointment_time || '').localeCompare(String(b.appointment_time || ''));
}

function toSibling(apt: AppointmentLike): DealSibling {
  return {
    id: apt.id,
    offer_id: apt.offer_id || null,
    group_booking_id: apt.group_booking_id || null,
    appointment_date: String(apt.appointment_date || ''),
    appointment_time: apt.appointment_time || null,
    total_amount: Number(apt.total_amount || 0),
    services: apt.services,
    reference_id: apt.reference_id || null,
    status: apt.status || null,
    notes: (apt as any).notes ?? null,
    rescheduled_from_id: apt.rescheduled_from_id || null,
    rescheduled_to_id: apt.rescheduled_to_id || null,
    cancellation_reason: apt.cancellation_reason || null,
    payment_reference_id: (apt as any).payment_reference_id || null,
    payment_intent_id: (apt as any).payment_intent_id || null,
    payment_status: (apt as any).payment_status || null,
    payment_method: (apt as any).payment_method || null,
  };
}

/** True when this sibling is a closed-for-reschedule source (moved), not a live package visit. */
export function isDealSiblingRescheduleSource(
  sibling: Pick<
    DealSibling,
    'status' | 'notes' | 'rescheduled_to_id' | 'rescheduled_from_id' | 'cancellation_reason'
  > | null | undefined
): boolean {
  if (!sibling) return false;
  return isRescheduleSourceAppointment(sibling.notes, sibling.status, getRescheduleHints(sibling));
}

/**
 * Active package / multi-day visits only — excludes closed reschedule sources so
 * "Visit X of N" is not inflated by replaced rows that share group_booking_id.
 */
export function getActivePackageSiblings<T extends DealSibling>(siblings: T[]): T[] {
  const active = (siblings || []).filter((s) => !isDealSiblingRescheduleSource(s));
  return active.length > 0 ? active : [...(siblings || [])];
}

type GenerationSiblingLike = Pick<
  DealSibling,
  'id' | 'status' | 'notes' | 'rescheduled_to_id' | 'rescheduled_from_id' | 'cancellation_reason'
>;

/**
 * Related package peers for Linked popover — same reschedule generation only.
 * Sources ↔ other closed sources; live visits ↔ other live visits.
 * Never mix original days with replacement days just because group_booking_id matches.
 */
export function getSameGenerationPackageSiblings<T extends DealSibling>(
  current: GenerationSiblingLike | null | undefined,
  siblings: T[]
): T[] {
  if (!current?.id) return [];
  const others = (siblings || []).filter((s) => s?.id && s.id !== current.id);
  if (others.length === 0) return [];
  const currentIsSource = isDealSiblingRescheduleSource(current);
  return others.filter((s) => isDealSiblingRescheduleSource(s) === currentIsSource);
}

/**
 * Package detail tabs / generation slice: current visit + same-generation peers.
 * If `current` is omitted, defaults to live (non-source) visits when any exist.
 */
export function getPackageGenerationVisits<T extends DealSibling>(
  current: GenerationSiblingLike | null | undefined,
  siblings: T[]
): T[] {
  const all = siblings || [];
  if (all.length <= 1) return [...all];

  const anchor =
    current && all.some((s) => s.id === current.id)
      ? current
      : getActivePackageSiblings(all)[0] || all[0];

  const self = all.find((s) => s.id === anchor.id);
  const peers = getSameGenerationPackageSiblings(anchor, all);
  const merged = self ? [self, ...peers] : peers;
  const seen = new Set<string>();
  const unique = merged.filter((s) => {
    if (!s?.id || seen.has(s.id)) return false;
    seen.add(s.id);
    return true;
  });

  return unique.sort((a, b) => {
    const da = `${a.appointment_date || ''}T${a.appointment_time || ''}`;
    const db = `${b.appointment_date || ''}T${b.appointment_time || ''}`;
    return da.localeCompare(db);
  });
}

export function resolveDealVisitDay(
  apt: AppointmentLike,
  siblings: DealSibling[],
  offer?: OfferMeta | null
): { day: number | null; totalDays: number } {
  const services = asArray(apt.services);
  const fromServices = services
    .map(getServiceDayNumber)
    .filter((d): d is number => d !== null);
  const explicitDay = fromServices.length > 0 ? Math.min(...fromServices) : null;

  const totalFromOffer = Math.max(1, Number(offer?.total_days) || 1);
  const totalFromSiblings = Math.max(siblings.length, 1);
  const totalDays = Math.max(totalFromOffer, totalFromSiblings, explicitDay || 1);

  if (explicitDay !== null) {
    return { day: Math.min(explicitDay, totalDays), totalDays };
  }

  if (siblings.length > 1) {
    const ordered = [...siblings].sort(sortSiblings);
    const idx = ordered.findIndex((s) => s.id === apt.id);
    if (idx >= 0) {
      return { day: idx + 1, totalDays: Math.max(totalDays, ordered.length) };
    }
  }

  if (totalDays === 1) {
    return { day: 1, totalDays: 1 };
  }

  return { day: null, totalDays };
}

/**
 * Package money lives once for multi-day deals (often all on Day 1, later days $0).
 * Catalog = sum of service lines (use `catalogSiblings` when set — same reschedule
 * generation only — so rescheduled packages don't double-count old + new days).
 * Paid / charged id still come from `siblings` (full group) so a fee on a closed
 * source visit is still found when viewing the live replacement package.
 */
export function getDealPackagePricing(
  siblings: DealSibling[],
  offer?: OfferMeta | null,
  catalogSiblings?: DealSibling[] | null
): DealPackagePricing {
  const discountPercent = Number(offer?.discount_percent) || 0;
  const amounts = siblings.map((s) => Number(s.total_amount || 0));
  const sumPaid = amounts.reduce((a, b) => a + b, 0);
  const maxPaid = amounts.length ? Math.max(...amounts) : 0;
  const hasZeroAndPaid = amounts.some((a) => a <= 0.009) && amounts.some((a) => a > 0.009);

  // If some visits are $0, payment is concentrated on one visit — use max (or sum, same when others 0)
  const packagePaidUSD = hasZeroAndPaid ? maxPaid : sumPaid > 0 ? sumPaid : maxPaid;

  const charged = [...siblings]
    .sort(sortSiblings)
    .find((s) => Number(s.total_amount || 0) > 0.009);

  const catalogRows =
    catalogSiblings && catalogSiblings.length > 0 ? catalogSiblings : siblings;
  const catalogFromServices = catalogRows.reduce((sum, sibling) => {
    return (
      sum +
      asArray(sibling.services).reduce(
        (lineSum, service) => lineSum + getServiceLinePriceUSD(service),
        0
      )
    );
  }, 0);

  const pct = Math.min(100, Math.max(0, discountPercent));
  let packageCatalogUSD: number | null = null;
  if (catalogFromServices > packagePaidUSD + 0.009) {
    packageCatalogUSD = catalogFromServices;
  } else if (pct > 0 && pct < 100 && packagePaidUSD > 0) {
    packageCatalogUSD = packagePaidUSD / (1 - pct / 100);
  }

  return {
    packagePaidUSD,
    packageCatalogUSD,
    discountPercent,
    chargedAppointmentId: charged?.id || null,
  };
}

export function estimateCatalogUSD(
  apt: AppointmentLike,
  discountPercent: number
): number | null {
  const visitAmount = Number(apt.total_amount || 0);
  const serviceSum = asArray(apt.services).reduce(
    (sum, service) => sum + getServiceLinePriceUSD(service),
    0
  );

  if (serviceSum > visitAmount + 0.009) {
    return serviceSum;
  }

  const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  if (pct > 0 && pct < 100 && visitAmount > 0) {
    return visitAmount / (1 - pct / 100);
  }

  return null;
}

export function getDealVisitInfo(
  apt: AppointmentLike | null | undefined,
  context: DealContext | null | undefined
): DealVisitInfo | null {
  if (!apt?.offer_id || !context) return null;

  const offer = context.offersById[apt.offer_id];
  const groupId = apt.group_booking_id || null;
  const siblings =
    groupId && context.siblingsByGroupId[groupId]
      ? [...context.siblingsByGroupId[groupId]].sort(sortSiblings)
      : [toSibling(apt)];

  // UI membership: same reschedule generation only (never mix closed + replacement days).
  const generationVisits = getPackageGenerationVisits(apt, siblings);
  // Paid/charged: full group (charge may sit on a closed source). Catalog: this generation only.
  const pricing = getDealPackagePricing(siblings, offer, generationVisits);
  const activeSiblings = getActivePackageSiblings(siblings);
  const aptIsSource = isRescheduleSourceAppointment(
    apt.notes,
    apt.status,
    getRescheduleHints(apt)
  );

  // Number Visit X of N within this generation (live package OR closed previous package).
  const numberingSiblings = aptIsSource ? generationVisits : activeSiblings;
  const resolved = resolveDealVisitDay(apt, numberingSiblings, offer);
  let day = resolved.day;
  let totalDays = Math.max(
    1,
    Number(offer?.total_days) || 1,
    numberingSiblings.length || 1,
    resolved.day || 1
  );
  let dayLabel: string | null = null;
  if (totalDays > 1 && day !== null) {
    dayLabel = `Visit ${day} of ${totalDays}`;
  } else if (totalDays > 1) {
    dayLabel = `${totalDays}-visit package`;
  }

  // Ledger often stores full package on Day 1 and $0 on siblings — never use that
  // as the per-visit display amount. Use services × offer% + tax (visit share).
  const ledgerVisitAmount = Number(apt.total_amount || 0);
  const visitShare = getAppointmentVisitAmountBreakdown(apt, {
    offerDiscountPercent: pricing.discountPercent,
  });
  const visitAmountUSD =
    visitShare.totalUSD > 0.009 ? visitShare.totalUSD : ledgerVisitAmount;
  const visitIncluded =
    totalDays > 1 &&
    !aptIsSource &&
    ledgerVisitAmount <= 0.009 &&
    pricing.packagePaidUSD > 0.009 &&
    pricing.chargedAppointmentId !== apt.id;

  const title = offer?.title?.trim() || 'Deal package';
  const packageLabel =
    totalDays > 1 ? `Multi-visit package · ${totalDays} visits` : 'Deal package';

  const groupKey = getDealGroupKey(apt) || `solo:${apt.id}`;

  return {
    offerId: apt.offer_id,
    title,
    subtitle: offer?.subtitle || null,
    discountPercent: pricing.discountPercent,
    isActive: offer?.is_active !== false && offer?.is_active !== 0 && offer?.is_active !== '0',
    day,
    totalDays,
    dayLabel,
    packageLabel,
    visitAmountUSD,
    catalogEstimateUSD: pricing.packageCatalogUSD,
    packageCatalogUSD: pricing.packageCatalogUSD,
    packagePaidUSD: pricing.packagePaidUSD,
    packageTotalUSD: pricing.packagePaidUSD,
    visitIncluded,
    chargedAppointmentId: pricing.chargedAppointmentId,
    siblingCount: Math.max(generationVisits.length, 1),
    // Same-generation visits for tabs / deal UI / catalog (paid still searched on full group).
    siblings: generationVisits,
    groupKey,
  };
}

/**
 * Pull every linked package visit from the catalog whenever any visit is visible.
 * Keeps multi-day deals connected even when dates are far apart / split by filters.
 */
export function collectDealPackageMembers<T extends AppointmentLike>(
  visible: T[],
  catalog: T[] | undefined,
  context: DealContext | null | undefined
): { expanded: T[]; packageMemberIds: Set<string> } {
  const byId = new Map<string, T>();
  for (const apt of catalog || []) byId.set(apt.id, apt);
  for (const apt of visible) byId.set(apt.id, apt);

  const packageMemberIds = new Set<string>();
  const expandedIds = new Set(visible.map((a) => a.id));

  if (context) {
    for (const apt of visible) {
      const groupId = apt.group_booking_id;
      // Offer packages AND Multi-visit groups (shared group_booking_id, 2+ visits)
      if (!groupId) continue;
      const siblings = context.siblingsByGroupId[groupId] || [];
      const isGrouped = Boolean(apt.offer_id) || siblings.length >= 2;
      if (!isGrouped) continue;
      if (siblings.length) {
        for (const sibling of siblings) {
          packageMemberIds.add(sibling.id);
          if (byId.has(sibling.id)) expandedIds.add(sibling.id);
        }
      } else {
        packageMemberIds.add(apt.id);
      }
    }

    for (const apt of byId.values()) {
      if (!apt.group_booking_id) continue;
      const siblings = context.siblingsByGroupId[apt.group_booking_id] || [];
      if (!apt.offer_id && siblings.length < 2) continue;
      const touchesVisible = visible.some(
        (v) => v.group_booking_id && v.group_booking_id === apt.group_booking_id
      );
      if (touchesVisible) {
        packageMemberIds.add(apt.id);
        expandedIds.add(apt.id);
      }
    }
  }

  const expanded = Array.from(expandedIds)
    .map((id) => byId.get(id))
    .filter((item): item is T => Boolean(item));

  return { expanded, packageMemberIds };
}

function appointmentTimelineKey(apt: AppointmentLike): string {
  return `${String(apt.appointment_date || '')}T${String(apt.appointment_time || '')}|${apt.id}`;
}

function sortAppointmentsByTimeline<T extends AppointmentLike>(list: T[]): T[] {
  return [...list].sort((a, b) => appointmentTimelineKey(a).localeCompare(appointmentTimelineKey(b)));
}

/**
 * Pull deal siblings into one consecutive block anchored at Day 1's date,
 * even when later days are far apart or outside the current tab filter.
 * Pass `catalog` (full loaded list) so missing days can be attached.
 */
export function groupDealPackagesInList<T extends AppointmentLike>(
  sorted: T[],
  context: DealContext | null | undefined,
  catalog?: T[]
): T[] {
  if (!context || sorted.length === 0) return sorted;

  const { expanded } = collectDealPackageMembers(sorted, catalog, context);
  const byId = new Map(expanded.map((apt) => [apt.id, apt]));
  const emitted = new Set<string>();
  const result: T[] = [];

  const groupToMembers = new Map<string, T[]>();
  for (const apt of expanded) {
    const groupKey = getDealGroupKey(apt) || getBookingGroupKey(apt);
    if (!groupKey) continue;
    const groupId = apt.group_booking_id;
    const siblings = groupId ? context.siblingsByGroupId[groupId] || [] : [];
    const isPackage = Boolean(apt.offer_id && getDealGroupKey(apt));
    const isMultiVisit = !apt.offer_id && siblings.length >= 2;
    if (!isPackage && !isMultiVisit) continue;
    if (groupToMembers.has(groupKey)) continue;

    let members: T[] = [];
    if (groupId && siblings.length) {
      members = siblings
        .map((s) => byId.get(s.id))
        .filter((item): item is T => Boolean(item));
    }
    if (members.length === 0) {
      members = expanded.filter(
        (other) => (getDealGroupKey(other) || getBookingGroupKey(other)) === groupKey
      );
    }
    // Visits inside a package/multi-visit stay day-ordered; placement follows caller sort.
    groupToMembers.set(groupKey, sortAppointmentsByTimeline(members));
  }

  type Block =
    | { type: 'package'; groupKey: string; members: T[] }
    | { type: 'regular'; apt: T };

  const blocks: Block[] = [];
  const emittedGroups = new Set<string>();
  const visibleIds = new Set(sorted.map((a) => a.id));

  // Preserve the caller's sort order (do not re-sort by timeline).
  for (const apt of sorted) {
    const groupKey = getDealGroupKey(apt) || getBookingGroupKey(apt);
    if (groupKey && groupToMembers.has(groupKey)) {
      if (emittedGroups.has(groupKey)) continue;
      emittedGroups.add(groupKey);
      const members = groupToMembers.get(groupKey)!;
      if (!members.some((m) => visibleIds.has(m.id))) continue;
      blocks.push({
        type: 'package',
        groupKey,
        members,
      });
      continue;
    }

    let inPackage = false;
    for (const members of groupToMembers.values()) {
      if (members.some((m) => m.id === apt.id)) {
        inPackage = true;
        break;
      }
    }
    if (inPackage) continue;
    blocks.push({ type: 'regular', apt });
  }

  for (const block of blocks) {
    if (block.type === 'regular') {
      if (emitted.has(block.apt.id)) continue;
      result.push(block.apt);
      emitted.add(block.apt.id);
    } else {
      for (const member of block.members) {
        if (emitted.has(member.id)) continue;
        result.push(member);
        emitted.add(member.id);
      }
    }
  }

  return result;
}

/**
 * Build parent package row + visit child rows.
 * Always nests every linked day under the package, ordered from Day 1.
 * Pass `catalog` so siblings outside the current tab/filter still attach.
 */
/** Synthetic deal info for Multi-visit (no offer) so list can collapse under one parent. */
export function getMultiVisitDealInfo(
  apt: AppointmentLike,
  context: DealContext | null | undefined
): DealVisitInfo | null {
  const groupId = apt.group_booking_id || null;
  if (!groupId) return null;
  const siblings =
    context?.siblingsByGroupId?.[groupId]
      ? [...context.siblingsByGroupId[groupId]].sort(sortSiblings)
      : [toSibling(apt)];
  if (siblings.length < 2) return null;

  const generationVisits = getPackageGenerationVisits(apt, siblings);
  const activeSiblings = getActivePackageSiblings(siblings);
  const aptIsSource = isDealSiblingRescheduleSource(apt);
  const numberingSiblings = aptIsSource ? generationVisits : activeSiblings;
  if (numberingSiblings.length < 2 && generationVisits.length < 2) return null;

  const day = getGroupVisitDayNumber(apt, numberingSiblings.length > 1 ? numberingSiblings : generationVisits);
  const totalDays = Math.max(numberingSiblings.length, generationVisits.length, 2);
  const amounts = siblings.map((s) => Number(s.total_amount || 0));
  const sumPaid = amounts.reduce((a, b) => a + b, 0);
  const maxPaid = amounts.length ? Math.max(...amounts) : 0;
  const hasZeroAndPaid = amounts.some((a) => a <= 0.009) && amounts.some((a) => a > 0.009);
  const packagePaidUSD = hasZeroAndPaid ? maxPaid : sumPaid;
  const charged = [...siblings].sort(sortSiblings).find((s) => Number(s.total_amount || 0) > 0.009);

  return {
    offerId: '',
    title: 'Multi-visit',
    subtitle: null,
    discountPercent: 0,
    isActive: true,
    day,
    totalDays,
    dayLabel: `Visit ${day} of ${totalDays}`,
    packageLabel: `Multi-visit · ${totalDays} visits`,
    visitAmountUSD: Number(apt.total_amount || 0),
    catalogEstimateUSD: null,
    packageCatalogUSD: null,
    packagePaidUSD,
    packageTotalUSD: packagePaidUSD,
    visitIncluded: false,
    chargedAppointmentId: charged?.id || null,
    siblingCount: Math.max(generationVisits.length, numberingSiblings.length, 1),
    siblings: generationVisits,
    groupKey: `group:${groupId}`,
  };
}

export function buildDealDisplayRows<T extends AppointmentLike>(
  sortedVisible: T[],
  context: DealContext | null | undefined,
  catalog?: T[]
): DealDisplayRow<T>[] {
  const ordered = groupDealPackagesInList(sortedVisible, context, catalog);
  const rows: DealDisplayRow<T>[] = [];
  const emittedGroups = new Set<string>();

  for (let i = 0; i < ordered.length; i += 1) {
    const apt = ordered[i];
    // Package (offer) OR Multi-visit (shared group, 2+ days)
    const groupKey = getDealGroupKey(apt) || getBookingGroupKey(apt);

    if (!groupKey || !context) {
      rows.push({ kind: 'regular', appointment: apt });
      continue;
    }

    const siblingsInContext =
      apt.group_booking_id && context.siblingsByGroupId[apt.group_booking_id]
        ? context.siblingsByGroupId[apt.group_booking_id]
        : [];
    const isPackageGroup = Boolean(apt.offer_id) && Boolean(getDealGroupKey(apt));
    const isMultiVisitGroup = !apt.offer_id && siblingsInContext.length >= 2;
    if (!isPackageGroup && !isMultiVisitGroup) {
      rows.push({ kind: 'regular', appointment: apt });
      continue;
    }

    if (emittedGroups.has(groupKey)) continue;
    emittedGroups.add(groupKey);

    const visits: T[] = [];
    for (let j = i; j < ordered.length; j += 1) {
      const otherKey =
        getDealGroupKey(ordered[j]) || getBookingGroupKey(ordered[j]);
      if (otherKey === groupKey) visits.push(ordered[j]);
      else if (visits.length > 0) break;
    }

    // Prefer same-generation live visits for parent membership when possible.
    const primary = visits[0];
    const deal =
      getDealVisitInfo(primary, context) || getMultiVisitDealInfo(primary, context);
    if (!deal || visits.length < 2) {
      for (const visit of visits) rows.push({ kind: 'regular', appointment: visit });
      continue;
    }

    const pricing: DealPackagePricing = {
      packagePaidUSD: deal.packagePaidUSD,
      packageCatalogUSD: deal.packageCatalogUSD,
      discountPercent: deal.discountPercent,
      chargedAppointmentId: deal.chargedAppointmentId,
    };

    rows.push({
      kind: 'deal-parent',
      groupKey,
      appointments: visits,
      primary,
      deal,
      pricing,
    });

    for (const visit of visits) {
      const visitDeal =
        getDealVisitInfo(visit, context) ||
        getMultiVisitDealInfo(visit, context) ||
        deal;
      rows.push({
        kind: 'deal-visit',
        appointment: visit,
        groupKey,
        deal: visitDeal,
        pricing,
        included: true,
      });
    }
  }

  return rows;
}

/** List UIs: one row per package (hide per-visit children). */
export function collapseDealVisitsForList<T>(
  rows: DealDisplayRow<T>[]
): DealDisplayRow<T>[] {
  return rows.filter((row) => row.kind !== 'deal-visit');
}

/**
 * Appointments table: keep BUN package / multi-visit as one parent row.
 * Child visit rows are toggled in the UI via expand — not flattened here.
 */
export function expandMultiDayDealsForAppointmentsList<T extends AppointmentLike>(
  rows: DealDisplayRow<T>[],
  catalog?: T[]
): DealDisplayRow<T>[] {
  const collapsed = collapseDealVisitsForList(rows);
  return collapseSingParentsInDisplayRows(collapsed, catalog);
}

function isSingParentAppointment(apt: AppointmentLike): boolean {
  const type = String(
    apt.main_booking?.booking_type || apt.main_booking_type || ''
  )
    .toLowerCase()
    .trim();
  if (type === 'single') return true;
  const ref = String(
    apt.main_booking?.reference_id || apt.main_reference_id || ''
  ).trim();
  return ref.startsWith('SING-');
}

function getSingMainId(apt: AppointmentLike): string | null {
  const id = String(apt.main_id || apt.main_booking?.id || '').trim();
  return id || null;
}

function pickSingPrimary<T extends AppointmentLike>(members: T[]): T {
  const live = members.filter((m) => !isDealSiblingRescheduleSource(m));
  const pool = live.length ? live : members;
  const withFrom = pool.find((m) => Boolean(m.rescheduled_from_id));
  if (withFrom) return withFrom;
  return pool[pool.length - 1] || members[0];
}

/** Synthetic deal info for a SING parent (incl. reschedule history under one SING). */
export function getSingleBookingDealInfo<T extends AppointmentLike>(
  primary: T,
  members: T[]
): DealVisitInfo {
  const visits = [...members].sort((a, b) => {
    const da = `${a.appointment_date || ''}T${a.appointment_time || ''}`;
    const db = `${b.appointment_date || ''}T${b.appointment_time || ''}`;
    return da.localeCompare(db);
  });
  const amounts = visits.map((v) => Number(v.total_amount || 0));
  const live = visits.filter((v) => !isDealSiblingRescheduleSource(v));
  const amountPool = live.length ? live.map((v) => Number(v.total_amount || 0)) : amounts;
  const packagePaidUSD = amountPool.reduce((a, b) => a + b, 0);
  const charged =
    live.find((v) => Number(v.total_amount || 0) > 0.009) ||
    visits.find((v) => Number(v.total_amount || 0) > 0.009) ||
    primary;
  const mainRef =
    String(primary.main_reference_id || primary.main_booking?.reference_id || '').trim() ||
    'Single';
  const n = Math.max(visits.length, 1);
  return {
    offerId: '',
    title: 'Single',
    subtitle: null,
    discountPercent: 0,
    isActive: true,
    day: 1,
    totalDays: n,
    // Not a multi-visit/package — never show "Visit X of N".
    dayLabel: null,
    packageLabel: 'Single',
    visitAmountUSD: Number(primary.total_amount || 0),
    catalogEstimateUSD: null,
    packageCatalogUSD: null,
    packagePaidUSD,
    packageTotalUSD: packagePaidUSD,
    visitIncluded: false,
    chargedAppointmentId: charged?.id || null,
    siblingCount: n,
    siblings: visits.map((v) => toSibling(v)),
    groupKey: `sing:${getSingMainId(primary) || primary.id}`,
  };
}

/**
 * Collapse multiple APT rows that share one SING-… parent into a single deal-parent.
 * (Reschedule chain under one SING.)
 */
export function collapseSingParentsInDisplayRows<T extends AppointmentLike>(
  rows: DealDisplayRow<T>[],
  catalog?: T[]
): DealDisplayRow<T>[] {
  const pool = catalog?.length ? catalog : [];
  const byMain = new Map<string, T[]>();
  for (const apt of pool) {
    if (!isSingParentAppointment(apt)) continue;
    const mid = getSingMainId(apt);
    if (!mid) continue;
    if (!byMain.has(mid)) byMain.set(mid, []);
    byMain.get(mid)!.push(apt);
  }
  for (const [, list] of byMain) {
    list.sort((a, b) => {
      const da = `${a.appointment_date || ''}T${a.appointment_time || ''}`;
      const db = `${b.appointment_date || ''}T${b.appointment_time || ''}`;
      return da.localeCompare(db);
    });
  }

  const out: DealDisplayRow<T>[] = [];
  const emitted = new Set<string>();

  for (const row of rows) {
    if (row.kind !== 'regular') {
      out.push(row);
      continue;
    }
    const apt = row.appointment;
    if (!isSingParentAppointment(apt)) {
      out.push(row);
      continue;
    }
    const mid = getSingMainId(apt);
    if (!mid) {
      out.push(row);
      continue;
    }
    const members = byMain.get(mid) || [apt];
    // One APT under SING → keep regular row (existing SING expand UX).
    if (members.length <= 1) {
      out.push(row);
      continue;
    }
    if (emitted.has(mid)) continue;
    emitted.add(mid);

    const primary = pickSingPrimary(members);
    const deal = getSingleBookingDealInfo(primary, members);
    const pricing: DealPackagePricing = {
      packagePaidUSD: deal.packagePaidUSD,
      packageCatalogUSD: deal.packageCatalogUSD,
      discountPercent: deal.discountPercent,
      chargedAppointmentId: deal.chargedAppointmentId,
    };
    out.push({
      kind: 'deal-parent',
      groupKey: deal.groupKey,
      appointments: members,
      primary,
      deal,
      pricing,
    });
  }

  return out;
}

/** Representative appointment used for sorting a collapsed list row. */
export function getDealDisplayRowAppointment<T>(row: DealDisplayRow<T>): T {
  if (row.kind === 'deal-parent') return row.primary;
  return row.appointment;
}

export function compareSortableValues(
  aValue: string | number,
  bValue: string | number,
  direction: 'asc' | 'desc'
): number {
  const dir = direction === 'asc' ? 1 : -1;
  if (typeof aValue === 'number' && typeof bValue === 'number') {
    if (Number.isNaN(aValue) && Number.isNaN(bValue)) return 0;
    if (Number.isNaN(aValue)) return 1;
    if (Number.isNaN(bValue)) return -1;
    if (aValue === bValue) return 0;
    return aValue > bValue ? dir : -dir;
  }
  const aStr = String(aValue);
  const bStr = String(bValue);
  if (aStr === bStr) return 0;
  return aStr > bStr ? dir : -dir;
}

/** Sort collapsed list rows (after package collapse) so column sort stays visible. */
export function sortDealDisplayRows<T>(
  rows: DealDisplayRow<T>[],
  compare: (a: DealDisplayRow<T>, b: DealDisplayRow<T>) => number
): DealDisplayRow<T>[] {
  return [...rows].sort(compare);
}

/** Count collapsed package rows (one row per multi-day package). */
export function countCollapsedDealListRows<T extends AppointmentLike>(
  appointments: T[],
  context: DealContext | null | undefined,
  catalog?: T[]
): number {
  return collapseDealVisitsForList(buildDealDisplayRows(appointments, context, catalog))
    .length;
}

/**
 * Count rows the same way the Appointments table renders:
 * multi-day packages expand to one row per visit/day.
 */
export function countAppointmentsTableRows<T extends AppointmentLike>(
  appointments: T[],
  context: DealContext | null | undefined,
  catalog?: T[]
): number {
  return expandMultiDayDealsForAppointmentsList(
    buildDealDisplayRows(appointments, context, catalog)
  ).length;
}

/** Merge fetched appointments with deal siblings so packages collapse across date filters. */
export function buildDealCatalogFromContext<T extends AppointmentLike>(
  appointments: T[],
  context: DealContext | null | undefined
): AppointmentLike[] {
  const byId = new Map<string, AppointmentLike>();
  for (const apt of appointments) byId.set(apt.id, apt);
  if (context) {
    for (const siblings of Object.values(context.siblingsByGroupId)) {
      for (const sibling of siblings) {
        if (!byId.has(sibling.id)) byId.set(sibling.id, sibling);
      }
    }
  }
  return Array.from(byId.values());
}

export type CollapsedDealRepresentative<T extends AppointmentLike = AppointmentLike> = {
  appointment: T;
  packageVisits: T[] | null;
};

/** One representative per list row (package primary or regular appointment). */
export function listCollapsedDealRepresentatives<T extends AppointmentLike>(
  appointments: T[],
  context: DealContext | null | undefined,
  catalog?: AppointmentLike[]
): CollapsedDealRepresentative<T>[] {
  const rows = collapseDealVisitsForList(
    buildDealDisplayRows(appointments, context, catalog as T[] | undefined)
  );
  return rows.map((row) => {
    if (row.kind === 'deal-parent') {
      return {
        appointment: row.primary,
        packageVisits: row.appointments,
      };
    }
    return {
      appointment: row.appointment,
      packageVisits: null,
    };
  });
}

/** Paginate by top-level blocks (regular OR deal parent+visits) so packages never split. */
export function paginateDealDisplayRows<T>(
  rows: DealDisplayRow<T>[],
  page: number,
  pageSize: number
): { pageRows: DealDisplayRow<T>[]; totalBlocks: number } {
  const blocks: DealDisplayRow<T>[][] = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (row.kind === 'deal-parent') {
      const block: DealDisplayRow<T>[] = [row];
      const groupKey = row.groupKey;
      i += 1;
      while (i < rows.length) {
        const next = rows[i];
        if (next.kind !== 'deal-visit' || next.groupKey !== groupKey) break;
        block.push(next);
        i += 1;
      }
      blocks.push(block);
    } else if (row.kind === 'regular') {
      blocks.push([row]);
      i += 1;
    } else {
      // orphan visit — treat alone
      blocks.push([row]);
      i += 1;
    }
  }

  const totalBlocks = blocks.length;
  const start = Math.max(0, (page - 1) * pageSize);
  const pageBlocks = blocks.slice(start, start + pageSize);
  return { pageRows: pageBlocks.flat(), totalBlocks };
}

export type DealContextBundle = {
  context: DealContext;
  /** Full appointment rows for every sibling in the loaded groups (all statuses). */
  siblingAppointments: AppointmentLike[];
};

/** Merge appointment rows by id (later rows win). */
export function mergeAppointmentsById<T extends { id: string }>(
  ...lists: Array<T[] | null | undefined>
): T[] {
  const byId = new Map<string, T>();
  for (const list of lists) {
    for (const row of list || []) {
      if (!row?.id) continue;
      byId.set(String(row.id), row);
    }
  }
  return Array.from(byId.values());
}

/**
 * Resolve every visit in a package / multi-visit group for Payment Detail.
 * Never filters by status (cancelled / completed / confirmed all included).
 * Hydrates missing siblings from dealContext + API when the local catalog is incomplete
 * (e.g. Payments 90-day window missing Visit 2+).
 */
export async function hydratePackageVisitAppointments<T extends AppointmentLike>(options: {
  appointment: T | null | undefined;
  packageVisits?: T[] | null;
  catalog?: T[] | null;
  dealContext?: DealContext | null;
}): Promise<T[]> {
  const seed = options.appointment;
  if (!seed?.id) return [];

  const byId = new Map<string, T>();
  const remember = (row: T | null | undefined) => {
    if (!row?.id) return;
    byId.set(String(row.id), row);
  };
  for (const row of options.catalog || []) remember(row);
  for (const row of options.packageVisits || []) remember(row);
  remember(seed);

  const groupId = String(seed.group_booking_id || '').trim();
  const contextSiblings =
    groupId && options.dealContext?.siblingsByGroupId?.[groupId]
      ? options.dealContext.siblingsByGroupId[groupId]
      : [];

  const siblingIds = new Set<string>();
  siblingIds.add(String(seed.id));
  for (const sibling of contextSiblings) {
    if (sibling?.id) siblingIds.add(String(sibling.id));
  }
  if (siblingIds.size < 2 && groupId) {
    for (const row of byId.values()) {
      if (String(row.group_booking_id || '') === groupId) siblingIds.add(String(row.id));
    }
  }
  for (const row of options.packageVisits || []) {
    if (row?.id) siblingIds.add(String(row.id));
  }

  const missingIds = [...siblingIds].filter((id) => !byId.has(id));
  if ((missingIds.length > 0 || (groupId && siblingIds.size < 2)) && groupId) {
    try {
      const fetched = await fetchAllPages<any>(
        (page, pageSize) =>
          api.appointments({
            page,
            pageSize,
            groupBookingIds: groupId,
          }),
        100
      );
      for (const row of fetched) remember(row as T);
    } catch {
      // Fall through — return whatever we already have
    }
  }

  const stillMissing = [...siblingIds].filter((id) => !byId.has(id));
  if (stillMissing.length) {
    const fetched = (
      await Promise.all(stillMissing.map((id) => api.appointment(id).catch(() => null)))
    ).filter(Boolean) as T[];
    for (const row of fetched) remember(row);
  }

  for (const sibling of contextSiblings) {
    if (!sibling?.id || byId.has(String(sibling.id))) continue;
    remember({
      ...(seed as T),
      id: sibling.id,
      offer_id: sibling.offer_id,
      group_booking_id: sibling.group_booking_id,
      appointment_date: sibling.appointment_date,
      appointment_time: sibling.appointment_time,
      total_amount: sibling.total_amount,
      services: sibling.services,
      reference_id: sibling.reference_id ?? null,
      status: sibling.status ?? null,
      notes: sibling.notes ?? null,
      rescheduled_from_id: sibling.rescheduled_from_id ?? null,
      rescheduled_to_id: sibling.rescheduled_to_id ?? null,
      cancellation_reason: sibling.cancellation_reason ?? null,
      payment_reference_id: sibling.payment_reference_id ?? null,
      payment_intent_id: sibling.payment_intent_id ?? null,
      payment_status: sibling.payment_status ?? null,
      payment_method: sibling.payment_method ?? null,
    } as T);
  }

  const visits = [...siblingIds]
    .map((id) => byId.get(id))
    .filter((row): row is T => Boolean(row))
    .sort((a, b) => appointmentTimelineKey(a).localeCompare(appointmentTimelineKey(b)));

  if (visits.length >= 2) return visits;
  if (options.packageVisits && options.packageVisits.length >= 2) {
    return [...options.packageVisits].sort((a, b) =>
      appointmentTimelineKey(a).localeCompare(appointmentTimelineKey(b))
    );
  }
  return visits.length ? visits : [seed];
}

export async function fetchDealContextBundle(
  appointments: AppointmentLike[]
): Promise<DealContextBundle> {
  const empty: DealContextBundle = {
    context: { offersById: {}, siblingsByGroupId: {} },
    siblingAppointments: [],
  };
  if (!appointments?.length) return empty;

  const offerIds = Array.from(
    new Set(
      appointments
        .map((a) => a.offer_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const groupIds = Array.from(
    new Set(
      appointments
        .map((a) => a.group_booking_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  // Need siblings for offer packages AND per-day multi-day / by-service groups
  if (offerIds.length === 0 && groupIds.length === 0) return empty;

  const siblingsByGroupId: Record<string, DealSibling[]> = {};

  for (const apt of appointments) {
    const groupId = apt.group_booking_id;
    if (!groupId) continue;
    if (!siblingsByGroupId[groupId]) siblingsByGroupId[groupId] = [];
    if (!siblingsByGroupId[groupId].some((s) => s.id === apt.id)) {
      siblingsByGroupId[groupId].push(toSibling(apt));
    }
  }

  const [offersRes, siblingsRes] = await Promise.all([
    offerIds.length > 0
      ? (async () => {
          try {
            const rows = asList<any>(await api.offers());
            return { data: rows.filter((row: any) => offerIds.includes(row.id)), error: null };
          } catch (error) {
            return { data: [], error };
          }
        })()
      : Promise.resolve({ data: [] as any[], error: null }),
    groupIds.length > 0
      ? (async () => {
          try {
            // Fetch siblings for offer + per-day groups (not the entire appointments table)
            const rows = await fetchAllPages<any>(
              (page, pageSize) =>
                api.appointments({
                  page,
                  pageSize,
                  groupBookingIds: groupIds.join(","),
                }),
              100
            );
            return { data: rows, error: null };
          } catch (error) {
            return { data: [], error };
          }
        })()
      : Promise.resolve({ data: [] as any[], error: null }),
  ]);

  const offersById: Record<string, OfferMeta> = {};
  for (const row of offersRes.data || []) {
    offersById[row.id] = {
      id: row.id,
      title: row.title || 'Deal package',
      subtitle: row.subtitle || null,
      discount_percent: Number(row.discount_percent) || 0,
      total_days: Math.max(1, Number(row.total_days) || 1),
      is_active: row.is_active !== false && row.is_active !== 0 && row.is_active !== '0',
      starts_at: row.starts_at || null,
      ends_at: row.ends_at || null,
    };
  }

  const siblingAppointments: AppointmentLike[] = [];
  for (const row of siblingsRes.data || []) {
    const groupId = row.group_booking_id as string | null;
    if (!groupId) continue;
    siblingAppointments.push(row);
    if (!siblingsByGroupId[groupId]) siblingsByGroupId[groupId] = [];
    if (!siblingsByGroupId[groupId].some((s) => s.id === row.id)) {
      siblingsByGroupId[groupId].push(toSibling(row));
    }
  }

  for (const groupId of Object.keys(siblingsByGroupId)) {
    siblingsByGroupId[groupId].sort(sortSiblings);
  }

  return {
    context: { offersById, siblingsByGroupId },
    siblingAppointments,
  };
}

export async function fetchDealContext(
  appointments: AppointmentLike[]
): Promise<DealContext> {
  const { context } = await fetchDealContextBundle(appointments);
  return context;
}
