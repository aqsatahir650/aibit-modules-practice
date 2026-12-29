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
import { Switch } from '@/components/ui/switch';
import {
  Building2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  Store,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** MySQL returns tinyint 0/1; treat only explicit falsey active flags as hidden. */
function isBranchActive(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0');
}

export type BranchDetails = {
  id: string;
  name: string;
  city: string | null;
  slug: string | null;
  location: string | null;
  email?: string | null;
  phone?: string | null;
  description?: string | null;
  is_active: boolean | number | null;
  currency: string | null;
};

export type BranchManagerInfo = {
  name: string;
  email: string;
};

export type BranchDetailsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branch: BranchDetails | null;
  isHq?: boolean;
  manager?: BranchManagerInfo | null;
  onEdit: (branch: BranchDetails) => void;
  onManage: (branch: BranchDetails) => void;
  onToggleActive: (branch: BranchDetails) => void;
  onEditManager?: (branch: BranchDetails) => void;
  onReplaceManager?: (branch: BranchDetails) => void;
  onAddManager?: (branch: BranchDetails) => void;
  onRemove?: (branch: BranchDetails) => void;
};

function DetailRow({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | null | undefined;
  icon?: ReactNode;
}) {
  const display = value?.trim() || '—';
  return (
    <div className="flex items-start gap-3 py-2.5 border-b border-[var(--admin-border)]/70 last:border-0">
      {icon ? (
        <div className="mt-0.5 text-[var(--admin-blue)] shrink-0">{icon}</div>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          {label}
        </p>
        <p className="text-sm text-slate-800 mt-0.5 break-words">{display}</p>
      </div>
    </div>
  );
}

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
const OUTLINE_BTN =
  'text-xs h-8 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]';
const PRIMARY_BTN =
  'text-xs h-8 bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white';

export function BranchDetailsSheet({
  open,
  onOpenChange,
  branch,
  isHq = false,
  manager,
  onEdit,
  onManage,
  onToggleActive,
  onEditManager,
  onReplaceManager,
  onAddManager,
  onRemove,
}: BranchDetailsSheetProps) {
  if (!branch) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-md overflow-y-auto p-0 border-[var(--admin-border)]"
        />
      </Sheet>
    );
  }

  const isHidden = !isHq && !isBranchActive(branch.is_active);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn(
          'w-full sm:max-w-md overflow-y-auto p-0 flex flex-col border-[var(--admin-border)]',
          isHidden && 'bg-slate-50'
        )}
      >
        <SheetHeader className="px-5 pt-5 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white text-left space-y-1 shrink-0">
          <SheetTitle className="text-slate-900 tracking-tight">Branch details</SheetTitle>
          <SheetDescription className="text-xs text-slate-600">
            Location info and manager for this branch
          </SheetDescription>
        </SheetHeader>

        <div
          className={cn(
            'px-5 py-5 space-y-5 flex-1 overflow-y-auto bg-[var(--admin-canvas)]/40',
            isHidden && 'opacity-70'
          )}
        >
          <div className="flex items-start gap-3 rounded-xl border border-[var(--admin-border)] bg-white p-3 shadow-sm">
            <div
              className={cn(
                'h-12 w-12 rounded-xl flex items-center justify-center shrink-0',
                isHidden ? 'bg-slate-200' : 'bg-[var(--admin-blue-soft)]'
              )}
            >
              <Store
                className={cn(
                  'h-5 w-5',
                  isHidden ? 'text-slate-400' : 'text-[var(--admin-blue)]'
                )}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={cn(
                    'text-lg font-semibold truncate',
                    isHidden ? 'text-slate-500' : 'text-slate-900'
                  )}
                >
                  {branch.name}
                </h3>
                {isHq ? (
                  <Badge className="text-[10px] px-1.5 py-0 bg-[var(--admin-navy)] text-white hover:bg-[var(--admin-navy)]">
                    HQ
                  </Badge>
                ) : null}
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] px-1.5 py-0 gap-1',
                    isHidden
                      ? 'border-slate-300 bg-slate-200 text-slate-600'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      isHidden ? 'bg-slate-500' : 'bg-emerald-500'
                    )}
                  />
                  {isHidden ? 'Hidden' : 'Active'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 mt-1 truncate">
                {[branch.city, branch.location].filter(Boolean).join(' · ') ||
                  'No address yet'}
              </p>
            </div>
          </div>

          <div>
            <SectionLabel>Location</SectionLabel>
            <div className={DETAIL_CARD}>
              <DetailRow
                label="City"
                value={branch.city}
                icon={<MapPin className="h-3.5 w-3.5" />}
              />
              <DetailRow label="Address" value={branch.location} />
              <DetailRow
                label="Phone"
                value={branch.phone}
                icon={<Phone className="h-3.5 w-3.5" />}
              />
              <DetailRow
                label="Email"
                value={branch.email}
                icon={<Mail className="h-3.5 w-3.5" />}
              />
            </div>
          </div>

          <div>
            <SectionLabel>About</SectionLabel>
            <div className={`${DETAIL_CARD} py-2.5`}>
              <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">
                {branch.description?.trim() || '—'}
              </p>
            </div>
          </div>

          <div>
            <SectionLabel>Settings</SectionLabel>
            <div className={DETAIL_CARD}>
              <DetailRow label="Currency" value={branch.currency} />
              <DetailRow label="Slug" value={branch.slug} />
            </div>
          </div>

          <div>
            <SectionLabel>Manager</SectionLabel>
            <div className={DETAIL_CARD}>
              <DetailRow
                label="Name"
                value={manager?.name}
                icon={<User className="h-3.5 w-3.5" />}
              />
              <DetailRow
                label="Email"
                value={manager?.email}
                icon={<Mail className="h-3.5 w-3.5" />}
              />
            </div>
            {!isHq && (
              <div className="flex flex-wrap gap-2 mt-2">
                {manager ? (
                  <>
                    {onEditManager && (
                      <Button
                        variant="outline"
                        size="sm"
                        className={OUTLINE_BTN}
                        disabled={isHidden}
                        onClick={() => onEditManager(branch)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        Edit manager
                      </Button>
                    )}
                    {onReplaceManager && (
                      <Button
                        variant="outline"
                        size="sm"
                        className={OUTLINE_BTN}
                        disabled={isHidden}
                        onClick={() => onReplaceManager(branch)}
                      >
                        <RefreshCw className="h-3.5 w-3.5 mr-1" />
                        Replace
                      </Button>
                    )}
                  </>
                ) : (
                  onAddManager && (
                    <div className="w-full space-y-2">
                      <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                        Branch Admin required — this branch cannot operate without a manager login.
                      </p>
                      <Button
                        variant="default"
                        size="sm"
                        className={PRIMARY_BTN}
                        disabled={isHidden}
                        onClick={() => onAddManager(branch)}
                      >
                        <UserPlus className="h-3.5 w-3.5 mr-1" />
                        Add Branch Admin
                      </Button>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {!isHq && (
            <div className="flex items-center justify-between rounded-xl border border-[var(--admin-border)] bg-white px-3 py-3 shadow-sm">
              <div>
                <p className="text-sm font-medium text-slate-800">Branch visibility</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isHidden ? 'Hidden from customers' : 'Visible to customers'}
                </p>
              </div>
              <Switch
                checked={!isHidden}
                onCheckedChange={() => onToggleActive(branch)}
              />
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--admin-border)] bg-white px-5 py-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="text-xs h-9 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
            disabled={isHidden}
            onClick={() => onEdit(branch)}
          >
            Edit
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-xs h-9 border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)]"
            disabled={isHidden}
            onClick={() => onManage(branch)}
          >
            <Building2 className="h-3.5 w-3.5 mr-1" />
            Manage
          </Button>
          {!isHq && onRemove ? (
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-9 text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 ml-auto"
              disabled={isHidden}
              onClick={() => onRemove(branch)}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              Remove
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
