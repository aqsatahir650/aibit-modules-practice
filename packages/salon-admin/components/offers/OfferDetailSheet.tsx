'use client';

import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Edit2,
  Layers,
  MapPin,
  Power,
  Tag,
  ArrowRight,
  Users,
  Percent,
  CalendarDays,
  CreditCard,
  Banknote,
} from 'lucide-react';
import {
  formatOfferDateLabel,
  getOfferVisibilityBadge,
  getOfferVisibilityStatus,
} from '@/lib/offer-booking-rules';
import { resolvePublicAssetUrl } from '@/lib/public-asset-url';

export type OfferDetailService = {
  id: string;
  name: string;
  price_from?: number | string | null;
  duration_minutes?: number | null;
  day_number?: number;
};

export type OfferDetailItem = {
  id: string;
  salon_id: string;
  title: string;
  subtitle: string | null;
  cta_label: string;
  image_url: string;
  discount_percent: number;
  is_active: boolean;
  parent_id: string | null;
  total_days?: number;
  starts_at?: string | null;
  ends_at?: string | null;
  allowed_payment_methods?: Array<'cash' | 'card'>;
  reschedule_allowed?: boolean;
  cancel_allowed?: boolean;
  reschedule_policy_override?: boolean;
  cancel_policy_override?: boolean;
  services: OfferDetailService[];
};

type OfferDetailSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offer: OfferDetailItem | null;
  salonLabel: string;
  parentTitle?: string | null;
  childOffers?: OfferDetailItem[];
  bookedCount: number;
  childBookedTotal?: number;
  bookedCountsById?: Record<string, number>;
  formatMoney: (amount: number) => string;
  onEdit: (offer: OfferDetailItem) => void;
  onToggleActive: (offer: OfferDetailItem) => void;
  onManageOffers?: (offer: OfferDetailItem) => void;
  onOpenChild?: (offer: OfferDetailItem) => void;
};

function catalogTotal(services: OfferDetailService[]) {
  return services.reduce((sum, s) => sum + (Number(s.price_from) || 0), 0);
}

function dealPrice(services: OfferDetailService[], discountPercent: number) {
  const original = catalogTotal(services);
  const discount = original * ((discountPercent || 0) / 100);
  return Math.max(original - discount, 0);
}

function groupServicesByDay(services: OfferDetailService[], totalDays: number) {
  const days = Math.max(1, totalDays || 1);
  const groups: { day: number; services: OfferDetailService[] }[] = [];
  for (let day = 1; day <= days; day += 1) {
    groups.push({
      day,
      services: services.filter((s) => (s.day_number || 1) === day),
    });
  }
  return groups;
}

export function OfferDetailSheet({
  open,
  onOpenChange,
  offer,
  salonLabel,
  parentTitle,
  childOffers = [],
  bookedCount,
  childBookedTotal = 0,
  bookedCountsById = {},
  formatMoney,
  onEdit,
  onToggleActive,
  onManageOffers,
  onOpenChild,
}: OfferDetailSheetProps) {
  if (!offer) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto p-0 border-[var(--admin-border)]" />
      </Sheet>
    );
  }

  const [imageError, setImageError] = useState(false);
  const resolvedImageUrl = resolvePublicAssetUrl(offer?.image_url);

  useEffect(() => {
    setImageError(false);
  }, [offer?.image_url, resolvedImageUrl]);

  const isCampaign = !offer?.parent_id;
  const totalDays = Math.max(1, Number(offer.total_days) || 1);
  const original = catalogTotal(offer.services);
  const discounted = dealPrice(offer.services, offer.discount_percent);
  const savings = Math.max(original - discounted, 0);
  const dayGroups = !isCampaign ? groupServicesByDay(offer.services, totalDays) : [];
  const liveChildren = childOffers.filter((c) => getOfferVisibilityStatus(c) === 'live').length;
  const visibility = getOfferVisibilityStatus(offer);
  const visibilityBadge = getOfferVisibilityBadge(visibility);
  const startDateLabel = formatOfferDateLabel(offer.starts_at) || null;
  const endDateLabel = formatOfferDateLabel(offer.ends_at) || null;
  const paymentMethods = Array.isArray(offer.allowed_payment_methods)
    ? offer.allowed_payment_methods
    : ['cash', 'card'];
  const paymentLabel =
    paymentMethods.includes('cash') && paymentMethods.includes('card')
      ? 'Cash or card'
      : paymentMethods.includes('cash')
        ? 'Cash only'
        : paymentMethods.includes('card')
          ? 'Card only'
          : '—';
  const customerActions = (() => {
    const parts: string[] = [];
    if (offer.reschedule_allowed !== false) {
      parts.push(
        offer.reschedule_policy_override
          ? 'Reschedule (policy overridden)'
          : 'Reschedule (salon policy)'
      );
    }
    if (offer.cancel_allowed !== false) {
      parts.push(
        offer.cancel_policy_override ? 'Cancel (policy overridden)' : 'Cancel (salon policy)'
      );
    }
    return parts.length > 0 ? parts.join(' · ') : 'Neither (locked)';
  })();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md md:max-w-lg overflow-y-auto p-0 border-[var(--admin-border)]">
        <div className="sticky top-0 z-10 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white px-5 pt-5 pb-4 pr-12">
          <SheetHeader className="space-y-1 text-left">
            <SheetTitle className="text-lg font-semibold tracking-tight text-slate-900 leading-snug">
              {offer.title}
            </SheetTitle>
            <SheetDescription className="text-[13px] text-slate-600">
              {isCampaign
                ? 'Campaign banner overview for this branch'
                : 'Offer details for bookings and pricing'}
            </SheetDescription>
          </SheetHeader>
        </div>

        <div className="px-5 py-4 space-y-5 pb-8 bg-[var(--admin-canvas)]/40">
          <div className="relative overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)]">
            {resolvedImageUrl && !imageError ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolvedImageUrl}
                alt={offer.title}
                className="h-48 w-full object-cover"
                onError={() => setImageError(true)}
              />
            ) : (
              <div className="h-48 w-full flex items-center justify-center text-slate-300">
                <Tag className="h-10 w-10" />
              </div>
            )}
          </div>

          <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Summary
            </p>
            {offer.subtitle ? (
              <p className="text-sm text-slate-700 leading-relaxed">{offer.subtitle}</p>
            ) : (
              <p className="text-sm text-slate-400">No description</p>
            )}
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-slate-500 mb-1">Branch</p>
                <p className="font-medium text-slate-900 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[var(--admin-blue)] shrink-0" />
                  <span className="truncate">{salonLabel}</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 mb-1">Status</p>
                <Badge
                  variant="secondary"
                  className={`text-[10px] px-1.5 py-0 ${visibilityBadge.className}`}
                >
                  {visibilityBadge.label}
                </Badge>
              </div>
              {isCampaign ? (
                <>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Button label</p>
                    <p className="font-medium text-slate-900">{offer.cta_label || 'View Offers'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Offers inside</p>
                    <p className="font-medium text-slate-900">
                      {childOffers.length} total · {liveChildren} live
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Campaign</p>
                    <p className="font-medium text-slate-900 truncate">
                      {parentTitle || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Package</p>
                    <p className="font-medium text-slate-900">
                      {totalDays > 1 ? `${totalDays}-visit package` : 'Single-visit offer'}
                    </p>
                  </div>
                </>
              )}
            </div>
          </section>

          {!isCampaign ? (
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Booking rules
              </p>
              <div className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/60 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                  Bookable window
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Starts</p>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {startDateLabel || 'Not set'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Ends</p>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {endDateLabel || 'Not set'}
                    </p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500 mb-1">Payment</p>
                  <p className="font-medium text-slate-900 flex items-center gap-1.5">
                    {paymentMethods.includes('card') ? (
                      <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                    ) : (
                      <Banknote className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    {paymentLabel}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 mb-1">Customer actions</p>
                  <p className="font-medium text-slate-900 leading-snug">{customerActions}</p>
                </div>
              </div>
              {totalDays > 0 ? (
                <p className="text-[11px] text-slate-500 pt-1">
                  {totalDays === 1
                    ? 'Single visit — customers pick any available date in the bookable window.'
                    : `${totalDays}-visit package — each visit can be booked on any available date in the window.`}
                </p>
              ) : null}
            </section>
          ) : null}

          {isCampaign ? (
            <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Performance
                </p>
                <Badge
                  variant="outline"
                  className="text-[10px] border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/70 text-[var(--admin-blue-strong)] font-semibold"
                >
                  <Users className="h-3 w-3 mr-1" />
                  Availed: {childBookedTotal}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Total times customers booked an offer under this campaign (package bookings count once).
              </p>
              {childOffers.length === 0 ? (
                <p className="text-sm text-slate-400 py-2">No offers under this campaign yet.</p>
              ) : (
                <ul className="space-y-2">
                  {childOffers.map((child) => {
                    const childOriginal = catalogTotal(child.services);
                    const childDeal = dealPrice(child.services, child.discount_percent);
                    const childBadge = getOfferVisibilityBadge(getOfferVisibilityStatus(child));
                    return (
                      <li key={child.id}>
                        <button
                          type="button"
                          onClick={() => onOpenChild?.(child)}
                          className="w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 px-3 py-2.5 text-left hover:border-[var(--admin-blue)]/40 hover:bg-white transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {child.title}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {child.discount_percent > 0
                                  ? `${child.discount_percent}% off`
                                  : 'No discount'}
                                {(child.total_days || 1) > 1
                                  ? ` · ${child.total_days} visits`
                                  : ' · 1 visit'}
                                {childOriginal > 0
                                  ? ` · ${formatMoney(childDeal)}`
                                  : ''}
                              </p>
                              {(child.starts_at || child.ends_at) && (
                                <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                                  {formatOfferDateLabel(child.starts_at) || '—'}
                                  {' – '}
                                  {formatOfferDateLabel(child.ends_at) || '—'}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right space-y-1">
                              <Badge
                                variant="secondary"
                                className={`text-[9px] px-1.5 py-0 ${childBadge.className}`}
                              >
                                {childBadge.label}
                              </Badge>
                              <p className="text-[10px] text-slate-500">
                                Availed {bookedCountsById[child.id] || 0}
                              </p>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : (
            <>
              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Pricing
                </p>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-slate-500 mb-1 flex items-center gap-1">
                      <Percent className="h-3 w-3" /> Discount
                    </p>
                    <p className="font-semibold text-slate-900">
                      {offer.discount_percent > 0
                        ? `${offer.discount_percent}% off`
                        : 'None'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1 flex items-center gap-1">
                      <Users className="h-3 w-3" /> Availed
                    </p>
                    <p className="font-semibold text-slate-900">{bookedCount}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Catalog total</p>
                    <p
                      className={`font-medium ${
                        offer.discount_percent > 0 && original > 0
                          ? 'text-slate-400 line-through'
                          : 'text-slate-900'
                      }`}
                    >
                      {original > 0 ? formatMoney(original) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 mb-1">Deal price</p>
                    <p className="font-semibold text-[var(--admin-blue-strong)]">
                      {original > 0 ? formatMoney(discounted) : '—'}
                    </p>
                  </div>
                </div>
                {savings > 0.009 ? (
                  <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-md px-2.5 py-1.5">
                    Customer saves {formatMoney(savings)} vs full service prices.
                  </p>
                ) : null}
              </section>

              <section className="rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Services
                  </p>
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <CalendarDays className="h-3 w-3" />
                    {offer.services.length} item{offer.services.length === 1 ? '' : 's'}
                  </span>
                </div>
                {offer.services.length === 0 ? (
                  <p className="text-sm text-slate-400">No services attached yet.</p>
                ) : totalDays > 1 ? (
                  <div className="space-y-3">
                    {dayGroups.map(({ day, services }) => (
                      <div key={day} className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-600">
                          Visit {day}
                          {services.length === 0 ? (
                            <span className="font-normal text-amber-600"> · empty</span>
                          ) : null}
                        </p>
                        {services.length > 0 ? (
                          <ul className="space-y-1">
                            {services.map((service, idx) => (
                              <li
                                key={`${service.id}-${day}-${idx}`}
                                className="flex items-center justify-between gap-2 rounded-md border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 px-2.5 py-1.5 text-sm"
                              >
                                <span className="text-slate-800 truncate">{service.name}</span>
                                <span className="text-xs text-slate-500 shrink-0">
                                  {Number(service.price_from) > 0
                                    ? formatMoney(Number(service.price_from))
                                    : '—'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {offer.services.map((service, idx) => (
                      <li
                        key={`${service.id}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 px-2.5 py-1.5 text-sm"
                      >
                        <span className="text-slate-800 truncate">{service.name}</span>
                        <span className="text-xs text-slate-500 shrink-0">
                          {Number(service.price_from) > 0
                            ? formatMoney(Number(service.price_from))
                            : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <Button
              type="button"
              className="w-full justify-center h-9 text-xs bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              onClick={() => onEdit(offer)}
            >
              <Edit2 className="h-3.5 w-3.5 mr-1.5" />
              Edit {isCampaign ? 'campaign' : 'offer'}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 text-xs border-[var(--admin-border)]"
                onClick={() => onToggleActive(offer)}
              >
                <Power className="h-3.5 w-3.5 mr-1.5" />
                {offer.is_active ? 'Hide' : 'List'}
              </Button>
              {isCampaign && onManageOffers ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 text-xs text-[var(--admin-blue-strong)] border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]"
                  onClick={() => onManageOffers(offer)}
                >
                  <Layers className="h-3.5 w-3.5 mr-1.5" />
                  Offers
                  <ArrowRight className="h-3 w-3 ml-1" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 text-xs border-[var(--admin-border)]"
                  onClick={() => onOpenChange(false)}
                >
                  Close
                </Button>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
