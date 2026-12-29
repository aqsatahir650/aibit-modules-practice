'use client';

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ChevronRight,
  Clock,
  Pencil,
  Scissors,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type ServiceDetailsProfessional = {
  id: string;
  name: string;
  role?: string | null;
  image_url?: string | null;
  is_active?: boolean | number | null;
  reference_id?: string | null;
};

export type ServiceDetailsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serviceName: string;
  referenceId?: string | null;
  categoryName?: string | null;
  isHqItem?: boolean;
  isActive: boolean;
  descriptionPoints: string[];
  priceLabel: string;
  durationMinutes: number;
  branchName?: string;
  offeredInBranch?: boolean | null;
  professionals: ServiceDetailsProfessional[];
  canManage?: boolean;
  onEdit?: () => void;
  onAssignPro?: () => void;
  onSelectProfessional: (professionalId: string) => void;
};

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-1.5">
      <span className="h-4 w-1 rounded-full bg-[var(--admin-blue)]" />
      <p className="text-xs font-semibold text-slate-800">{children}</p>
    </div>
  );
}

const DETAIL_CARD =
  'rounded-xl border border-[var(--admin-border)] bg-white px-3 shadow-sm';

export function ServiceDetailsSheet({
  open,
  onOpenChange,
  serviceName,
  referenceId,
  categoryName,
  isHqItem,
  isActive,
  descriptionPoints,
  priceLabel,
  durationMinutes,
  branchName,
  offeredInBranch,
  professionals,
  canManage,
  onEdit,
  onAssignPro,
  onSelectProfessional,
}: ServiceDetailsSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md overflow-y-auto p-0 flex flex-col border-[var(--admin-border)]"
      >
        <SheetHeader className="px-5 pt-5 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white text-left space-y-1 shrink-0">
          <SheetTitle className="text-slate-900 tracking-tight">Service details</SheetTitle>
          <SheetDescription className="text-xs text-slate-600">
            Catalog info and professionals who provide this service
          </SheetDescription>
        </SheetHeader>

        <div className="px-5 py-5 space-y-5 flex-1 overflow-y-auto bg-[var(--admin-canvas)]/40">
          <div className="flex items-start gap-3 rounded-xl border border-[var(--admin-border)] bg-white p-3 shadow-sm">
            <div className="h-12 w-12 rounded-xl flex items-center justify-center shrink-0 bg-[var(--admin-blue-soft)]">
              <Scissors className="h-5 w-5 text-[var(--admin-blue)]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-semibold text-slate-900 break-words">{serviceName}</h3>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] px-1.5 py-0 gap-1',
                    isActive
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-300 bg-slate-100 text-slate-600'
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      isActive ? 'bg-emerald-500' : 'bg-slate-400'
                    )}
                  />
                  {isActive ? 'Active' : 'Inactive'}
                </Badge>
                {isHqItem ? (
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 border-[var(--admin-border)]"
                  >
                    HQ
                  </Badge>
                ) : null}
              </div>
              {referenceId ? (
                <p className="text-xs text-slate-500 mt-1 font-mono">{referenceId}</p>
              ) : null}
              {categoryName ? (
                <Badge
                  variant="outline"
                  className="mt-2 text-[10px] border-[var(--admin-border)] bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]"
                >
                  {categoryName}
                </Badge>
              ) : null}
            </div>
          </div>

          <div>
            <SectionLabel>Overview</SectionLabel>
            <div className={`${DETAIL_CARD} py-3 space-y-3`}>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Price
                  </p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{priceLabel}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Duration
                  </p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-[var(--admin-blue)]" />
                    {durationMinutes} min
                  </p>
                </div>
              </div>
              {offeredInBranch != null && branchName ? (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Branch offering
                  </p>
                  <p className="text-sm text-slate-800 mt-0.5">
                    {offeredInBranch ? `Offered in ${branchName}` : `Not offered in ${branchName}`}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div>
            <SectionLabel>Description</SectionLabel>
            <div className={`${DETAIL_CARD} py-2.5`}>
              {descriptionPoints.length === 0 ? (
                <p className="text-sm text-slate-500">No description added.</p>
              ) : (
                <ul className="text-sm text-slate-800 list-disc pl-4 space-y-1">
                  {descriptionPoints.map((point, idx) => (
                    <li key={idx} className="leading-snug">
                      {point}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div>
            <SectionLabel>
              Professionals ({professionals.length})
            </SectionLabel>
            <div className="rounded-xl border border-[var(--admin-border)] bg-white shadow-sm overflow-hidden">
              {professionals.length === 0 ? (
                <div className="px-3 py-4 space-y-2">
                  <p className="text-sm text-slate-600">
                    No active professional is assigned to this service yet.
                  </p>
                  {canManage && onAssignPro ? (
                    <Button
                      type="button"
                      size="sm"
                      className="text-xs h-8 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                      onClick={onAssignPro}
                    >
                      <UserPlus className="h-3.5 w-3.5 mr-1" />
                      Assign Pro
                    </Button>
                  ) : null}
                </div>
              ) : (
                <ul className="divide-y divide-[var(--admin-border)]">
                  {professionals.map((pro) => {
                    const active = !(pro.is_active === false || pro.is_active === 0);
                    return (
                      <li key={pro.id}>
                        <button
                          type="button"
                          onClick={() => onSelectProfessional(pro.id)}
                          className="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-[var(--admin-blue-soft)]/60 transition-colors"
                        >
                          <div className="h-10 w-10 rounded-full bg-[var(--admin-blue-soft)] border border-[var(--admin-border)] overflow-hidden flex items-center justify-center shrink-0">
                            {pro.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={pro.image_url}
                                alt={pro.name}
                                className="h-10 w-10 object-cover"
                              />
                            ) : (
                              <User className="h-4 w-4 text-[var(--admin-blue)]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {pro.name}
                              </p>
                              <Badge
                                variant="outline"
                                className={cn(
                                  'text-[10px] px-1.5 py-0',
                                  active
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-300 bg-slate-100 text-slate-600'
                                )}
                              >
                                {active ? 'Active' : 'Inactive'}
                              </Badge>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5 truncate">
                              {pro.role?.trim() || 'Professional'}
                              {pro.reference_id ? ` · ${pro.reference_id}` : ''}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5 flex items-center gap-1">
              <Users className="h-3 w-3" />
              Tap a professional to open their details
            </p>
          </div>
        </div>

        {canManage && (onEdit || onAssignPro) ? (
          <div className="shrink-0 border-t border-[var(--admin-border)] bg-white px-5 py-4 flex flex-wrap gap-2">
            {onEdit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs h-9 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
                onClick={onEdit}
              >
                <Pencil className="h-3.5 w-3.5 mr-1" />
                Edit
              </Button>
            ) : null}
            {onAssignPro ? (
              <Button
                type="button"
                size="sm"
                className="text-xs h-9 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
                onClick={onAssignPro}
              >
                <UserPlus className="h-3.5 w-3.5 mr-1" />
                Manage pros
              </Button>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
