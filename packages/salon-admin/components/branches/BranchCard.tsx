'use client';

import {
  ArrowUpRight,
  CalendarDays,
  Clock3,
  Coins,
  MoreHorizontal,
  Pencil,
  Phone,
  Store,
  Trash2,
  User,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCurrency } from '@/lib/currency-context';
import { cn } from '@/lib/utils';

export type BranchCardData = {
  id: string;
  name: string;
  city: string | null;
  location: string | null;
  phone?: string | null;
  email?: string | null;
  is_active: boolean | number | null;
  currency?: string | null;
  ledger_currency?: string | null;
};

export type BranchCardStats = {
  appointments: number;
  appointmentsTrendPct: number | null;
  staff: number;
  revenue: number;
  loading?: boolean;
};

type BranchCardProps = {
  branch: BranchCardData;
  isHq: boolean;
  isHidden: boolean;
  managerName?: string | null;
  hoursSummary?: string;
  stats?: BranchCardStats | null;
  onOpen: () => void;
  onEdit: () => void;
  onManage: () => void;
  onRemove?: () => void;
  onToggleActive?: () => void;
};

function MetaRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof User;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 flex items-start gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] shrink-0">
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500 leading-none">
          {label}
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-900 truncate">{value}</p>
      </div>
    </div>
  );
}

function StatBlock({
  icon: Icon,
  label,
  value,
  trendPct,
  loading,
}: {
  icon: typeof CalendarDays;
  label: string;
  value: string;
  trendPct?: number | null;
  loading?: boolean;
}) {
  const showTrend = typeof trendPct === 'number' && Number.isFinite(trendPct);
  const positive = (trendPct || 0) >= 0;

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">
        <Icon className="h-3.5 w-3.5 text-[var(--admin-blue)]" />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 min-w-0">
        <p className="text-lg font-bold text-slate-900 tabular-nums truncate leading-none">
          {loading ? '…' : value}
        </p>
        {showTrend && !loading ? (
          <span
            className={cn(
              'inline-flex items-center rounded-full px-1.5 py-0.5 text-[9px] font-semibold',
              positive ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
            )}
          >
            {positive ? '↑' : '↓'}
            {Math.abs(trendPct!).toFixed(1)}%
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function BranchCard({
  branch,
  isHq,
  isHidden,
  managerName,
  hoursSummary = 'Not set',
  stats,
  onOpen,
  onEdit,
  onManage,
  onRemove,
  onToggleActive,
}: BranchCardProps) {
  const { formatCurrency, convertAmount } = useCurrency();
  const locationLine =
    [branch.city, branch.location].filter(Boolean).join(' · ') || 'No address yet';
  const branchDisplay = String(branch.currency || 'USD').toUpperCase();
  const branchLedger = String(
    (branch as { ledger_currency?: string | null }).ledger_currency || branch.currency || 'USD'
  ).toUpperCase();
  const revenueDisplay = formatCurrency(
    convertAmount(Number(stats?.revenue || 0), branchLedger, branchDisplay),
    branchDisplay
  );
  const statsLoading = Boolean(stats?.loading);

  function handleCardClick() {
    if (isHidden) {
      onOpen();
      return;
    }
    onManage();
  }

  return (
    <Card
      className={cn(
        'group relative overflow-hidden border-[var(--admin-border)] shadow-sm transition-all duration-200 cursor-pointer',
        isHidden
          ? 'bg-slate-100/90'
          : 'bg-white hover:border-[var(--admin-blue)]/40 hover:shadow-[0_10px_30px_rgba(15,23,42,0.08)] hover:-translate-y-0.5'
      )}
      onClick={handleCardClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleCardClick();
        }
      }}
    >
      <div
        className={cn(
          'absolute inset-x-0 top-0 h-1',
          isHidden
            ? 'bg-slate-300'
            : 'bg-gradient-to-r from-[var(--admin-blue)] via-[var(--admin-blue)]/70 to-transparent'
        )}
      />

      <CardContent className={cn('p-4 sm:p-5 space-y-4', isHidden && 'opacity-75')}>
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={cn(
              'h-11 w-11 rounded-2xl flex items-center justify-center flex-shrink-0 ring-1',
              isHidden
                ? 'bg-slate-200 ring-slate-300'
                : 'bg-[var(--admin-blue-soft)] ring-[var(--admin-blue)]/20'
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
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <h3
                    className={cn(
                      'text-base sm:text-lg font-semibold truncate',
                      isHidden ? 'text-slate-500' : 'text-slate-900'
                    )}
                  >
                    {branch.name}
                  </h3>
                  {isHq ? (
                    <Badge className="bg-slate-900 text-white hover:bg-slate-900 text-[10px] px-1.5 py-0">
                      HQ
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-slate-500 truncate">{locationLine}</p>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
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

                {!isHq ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-8 w-8 border-[var(--admin-border)] text-slate-500 bg-white"
                          aria-label="More branch actions"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem
                          disabled={isHidden}
                          onClick={() => {
                            if (!isHidden) onEdit();
                          }}
                        >
                          <Pencil className="mr-2 h-3.5 w-3.5" />
                          Edit branch
                        </DropdownMenuItem>
                        {onRemove ? (
                          <DropdownMenuItem
                            disabled={isHidden}
                            className="text-red-600 focus:text-red-700"
                            onClick={() => {
                              if (!isHidden) onRemove();
                            }}
                          >
                            <Trash2 className="mr-2 h-3.5 w-3.5" />
                            Remove
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl border border-[var(--admin-border)] bg-slate-50/70 p-3.5">
          <MetaRow
            icon={User}
            label="Manager"
            value={managerName?.trim() || 'Not assigned'}
          />
          <MetaRow icon={Phone} label="Phone" value={branch.phone?.trim() || 'Not set'} />
          <MetaRow icon={Clock3} label="Hours" value={hoursSummary} />
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/45 p-3.5">
          <StatBlock
            icon={CalendarDays}
            label="Appointments"
            value={String(stats?.appointments ?? 0)}
            trendPct={stats?.appointmentsTrendPct}
            loading={statsLoading}
          />
          <StatBlock
            icon={Users}
            label="Staff"
            value={String(stats?.staff ?? 0)}
            loading={statsLoading}
          />
          <StatBlock
            icon={Coins}
            label="Revenue"
            value={revenueDisplay}
            loading={statsLoading}
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-0.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--admin-blue)] opacity-0 transition-opacity group-hover:opacity-100">
            Open dashboard
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>

          {!isHq && onToggleActive ? (
            <div
              className="flex items-center gap-2"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <span className="text-xs font-medium text-slate-600">
                {isHidden ? 'Hidden' : 'Visible'}
              </span>
              <Switch
                checked={!isHidden}
                onCheckedChange={() => onToggleActive()}
                aria-label={isHidden ? 'Unhide branch' : 'Hide branch'}
              />
            </div>
          ) : (
            <span />
          )}
        </div>
      </CardContent>
    </Card>
  );
}
