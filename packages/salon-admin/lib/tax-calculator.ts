/**
 * Tax display helpers — prefer api.quoteBooking for new totals.
 * Stored tax_info on appointments is read-only display of what the server already charged.
 */

import { api } from './api-client';
import { getAdminSalonId } from './salon-scope';

export type TaxPolicy = {
  id: string;
  salon_id: string;
  tax_enabled: boolean | null;
  tax_percentage: number | null;
  created_at: string | null;
  updated_at: string | null;
};

export type TaxCalculation = {
  subtotal: number;
  taxAmount: number;
  total: number;
  taxPercentage: number;
  taxEnabled: boolean;
};

export async function fetchTaxPolicy(): Promise<TaxPolicy | null> {
  try {
    const selectedId = getAdminSalonId();
    const policies = (await api.policies(selectedId || undefined)) as { tax?: TaxPolicy | null };
    return policies?.tax || null;
  } catch (error) {
    console.error('Error fetching tax policy:', error);
    return null;
  }
}

/** @deprecated Prefer api.quoteBooking — never invent tax client-side. */
export function calculateTax(subtotal: number, _policy: TaxPolicy | null): TaxCalculation {
  return {
    subtotal,
    taxAmount: 0,
    total: subtotal,
    taxPercentage: 0,
    taxEnabled: false,
  };
}

/** Quote-backed tax for a salon + services list. */
export async function calculateTaxForAppointment(
  subtotal: number,
  options?: { salonId?: string; serviceIds?: string[] }
): Promise<TaxCalculation> {
  const salonId = options?.salonId || getAdminSalonId() || undefined;
  const serviceIds = (options?.serviceIds || []).filter(Boolean);
  if (salonId && serviceIds.length > 0) {
    try {
      const quote = (await api.quoteBooking({ salonId, serviceIds })) as {
        subtotal?: number;
        taxAmount?: number;
        taxPercent?: number;
        total?: number;
      };
      return {
        subtotal: Number(quote?.subtotal ?? subtotal) || 0,
        taxAmount: Number(quote?.taxAmount) || 0,
        taxPercentage: Number(quote?.taxPercent) || 0,
        total: Number(quote?.total ?? subtotal) || 0,
        taxEnabled: Number(quote?.taxAmount) > 0.009,
      };
    } catch (error) {
      console.warn('quoteBooking failed for tax display:', error);
    }
  }
  // Fail closed — no invented tax when quote unavailable
  return {
    subtotal,
    taxAmount: 0,
    total: subtotal,
    taxPercentage: 0,
    taxEnabled: false,
  };
}

const MAX_PLAUSIBLE_TAX_PERCENT = 40;

/** Accept camelCase or snake_case tax_info blobs from appointments.professional_data. */
export function normalizeStoredTaxInfo(raw: unknown): TaxCalculation | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const subtotal = Number(row.subtotal ?? row.sub_total ?? 0);
  const taxAmount = Number(row.taxAmount ?? row.tax_amount ?? 0);
  const taxPercentage = Number(row.taxPercentage ?? row.tax_percentage ?? 0);
  const total = Number(row.total ?? 0);
  const taxEnabled = Boolean(
    row.taxEnabled ?? row.tax_enabled ?? (taxAmount > 0.009 && taxPercentage > 0)
  );
  if (!Number.isFinite(subtotal) && !Number.isFinite(taxAmount)) return null;
  if (!taxEnabled && taxAmount <= 0.009) return null;
  return {
    subtotal: Number.isFinite(subtotal) ? subtotal : 0,
    taxAmount: Number.isFinite(taxAmount) ? taxAmount : 0,
    taxPercentage: Number.isFinite(taxPercentage) ? taxPercentage : 0,
    total: Number.isFinite(total) ? total : 0,
    taxEnabled,
  };
}

/**
 * Rejects “tax” that is actually leftover package price
 * (e.g. $836 package − $300 visit services = $536 → 178.7%).
 */
export function isPlausibleVisitTax(
  tax: TaxCalculation,
  visitServicesSubtotal: number,
  appointmentTotal: number,
  options?: { isMultiDayDeal?: boolean }
): boolean {
  if (!tax.taxEnabled || tax.taxAmount <= 0.009) return false;
  if (tax.taxPercentage <= 0 || tax.taxPercentage > MAX_PLAUSIBLE_TAX_PERCENT) return false;
  if (visitServicesSubtotal > 0.009 && tax.taxAmount > visitServicesSubtotal + 0.05) return false;
  if (options?.isMultiDayDeal && visitServicesSubtotal > 0.009 && tax.subtotal > 0.009) {
    const mismatch = Math.abs(tax.subtotal - visitServicesSubtotal);
    if (mismatch > Math.max(0.5, visitServicesSubtotal * 0.15)) return false;
  }
  if (options?.isMultiDayDeal && appointmentTotal > visitServicesSubtotal + 0.05) {
    const remainder = appointmentTotal - visitServicesSubtotal;
    if (Math.abs(tax.taxAmount - remainder) < 0.05) return false;
  }
  return true;
}

export type PackagePriceBreakdown = {
  catalogUSD: number | null;
  discountPercent: number;
  discountUSD: number;
  subtotalUSD: number;
  taxAmountUSD: number;
  taxPercentage: number;
  taxEnabled: boolean;
  totalUSD: number;
};

export function findStoredTaxInfo(records: unknown[]): TaxCalculation | null {
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const row = record as Record<string, any>;
    const tax = normalizeStoredTaxInfo(row?.professional_data?.tax_info);
    if (
      tax?.taxEnabled &&
      tax.taxAmount > 0.009 &&
      tax.taxPercentage > 0 &&
      tax.taxPercentage <= MAX_PLAUSIBLE_TAX_PERCENT
    ) {
      return tax;
    }
  }
  return null;
}

/**
 * Package-level money: catalog → discount → subtotal → tax → paid total.
 * Uses stored tax_info when it reconciles to the package total; otherwise
 * infers tax from (catalog after discount) vs amount paid.
 */
export function resolvePackagePriceBreakdown(options: {
  packagePaidUSD: number;
  packageCatalogUSD?: number | null;
  discountPercent?: number;
  storedTax?: TaxCalculation | null;
}): PackagePriceBreakdown {
  const paid = Number(options.packagePaidUSD || 0);
  const catalog = Number(options.packageCatalogUSD || 0);
  const discountPercent = Math.min(100, Math.max(0, Number(options.discountPercent || 0)));
  const stored = options.storedTax;

  const storedTotal =
    stored && stored.taxEnabled
      ? stored.total > 0.009
        ? stored.total
        : stored.subtotal + stored.taxAmount
      : 0;
  const storedReconciles =
    Boolean(stored) &&
    stored!.taxEnabled &&
    stored!.taxAmount > 0.009 &&
    stored!.taxPercentage > 0 &&
    stored!.taxPercentage <= MAX_PLAUSIBLE_TAX_PERCENT &&
    (Math.abs(storedTotal - paid) < 0.06 || Math.abs(stored!.subtotal + stored!.taxAmount - paid) < 0.06);

  if (stored && storedReconciles) {
    const subtotal = stored.subtotal > 0.009 ? stored.subtotal : Math.max(0, paid - stored.taxAmount);
    const catalogUSD = catalog > subtotal + 0.009 ? catalog : null;
    return {
      catalogUSD,
      discountPercent,
      discountUSD: catalogUSD ? Math.max(0, catalogUSD - subtotal) : 0,
      subtotalUSD: subtotal,
      taxAmountUSD: stored.taxAmount,
      taxPercentage: stored.taxPercentage,
      taxEnabled: true,
      totalUSD: paid,
    };
  }

  if (catalog > 0.009) {
    const afterDiscount =
      discountPercent > 0 && discountPercent < 100
        ? catalog * (1 - discountPercent / 100)
        : catalog;
    const inferredTax = paid - afterDiscount;
    const inferredPct = afterDiscount > 0.009 ? (inferredTax / afterDiscount) * 100 : 0;
    if (inferredTax > 0.009 && inferredPct > 0 && inferredPct <= MAX_PLAUSIBLE_TAX_PERCENT) {
      return {
        catalogUSD: catalog > afterDiscount + 0.009 ? catalog : null,
        discountPercent,
        discountUSD: Math.max(0, catalog - afterDiscount),
        subtotalUSD: afterDiscount,
        taxAmountUSD: inferredTax,
        taxPercentage: inferredPct,
        taxEnabled: true,
        totalUSD: paid,
      };
    }
    return {
      catalogUSD: catalog > afterDiscount + 0.009 ? catalog : null,
      discountPercent,
      discountUSD: Math.max(0, catalog - afterDiscount),
      subtotalUSD: afterDiscount > 0.009 ? afterDiscount : paid,
      taxAmountUSD: 0,
      taxPercentage: 0,
      taxEnabled: false,
      totalUSD: paid,
    };
  }

  return {
    catalogUSD: null,
    discountPercent,
    discountUSD: 0,
    subtotalUSD: paid,
    taxAmountUSD: 0,
    taxPercentage: 0,
    taxEnabled: false,
    totalUSD: paid,
  };
}

export function formatTaxPercentLabel(percent: number): string {
  if (!Number.isFinite(percent)) return '0%';
  return Math.abs(percent - Math.round(percent)) < 0.05
    ? `${Math.round(percent)}%`
    : `${percent.toFixed(1)}%`;
}

