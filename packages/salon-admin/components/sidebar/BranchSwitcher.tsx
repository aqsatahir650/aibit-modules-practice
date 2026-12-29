'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Store } from 'lucide-react';
import { ALL_LOCATIONS_VALUE, type AdminSalon, useSalon } from '@/lib/salon-context';
import { useSolutionConfig } from '@/lib/solution-config';
import { cn } from '@/lib/utils';

/** MySQL returns tinyint 0/1; treat only explicit falsey active flags as hidden. */
function isBranchActive(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0');
}

function StatusChip({
  label,
  tone = 'active',
}: {
  label: string;
  tone?: 'active' | 'hidden' | 'hq' | 'all';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide shrink-0',
        tone === 'active' && 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25',
        tone === 'hidden' && 'bg-slate-500/20 text-slate-300 ring-1 ring-slate-400/20',
        tone === 'hq' && 'bg-[var(--admin-blue)]/20 text-[var(--admin-blue)] ring-1 ring-[var(--admin-blue)]/30',
        tone === 'all' && 'bg-white/10 text-slate-200 ring-1 ring-white/15'
      )}
    >
      {tone === 'active' || tone === 'hidden' ? (
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            tone === 'active' ? 'bg-emerald-400' : 'bg-slate-400'
          )}
        />
      ) : null}
      {label}
    </span>
  );
}

function BranchStatusChip({ salon, isHq }: { salon: AdminSalon; isHq: boolean }) {
  if (isHq) return <StatusChip label="HQ" tone="hq" />;
  return isBranchActive(salon.is_active) ? (
    <StatusChip label="Active" tone="active" />
  ) : (
    <StatusChip label="Hidden" tone="hidden" />
  );
}

function BranchOptionLabel({ salon }: { salon: AdminSalon }) {
  return (
    <div className="min-w-0 flex-1 text-left">
      <p className="text-[12px] leading-tight font-semibold truncate text-slate-100">{salon.name}</p>
      {salon.city ? (
        <p className="text-[10px] leading-tight text-slate-400 truncate mt-0.5 flex items-center gap-1">
          <MapPin className="h-2.5 w-2.5 shrink-0 opacity-70" />
          {salon.city}
        </p>
      ) : null}
    </div>
  );
}

export function BranchSwitcher({ compact = false }: { compact?: boolean }) {
  const { salons, salonId, viewingAll, isHQ, salonReady, selectSalon, selectedSalon } = useSalon();
  const { branchMode, isEnabled } = useSolutionConfig();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Sidebar: only Active (and HQ) branches are selectable — Hidden stay on Branches page only.
  const selectableSalons = useMemo(
    () =>
      salons.filter((salon) => Boolean(salon.is_hq) || isBranchActive(salon.is_active)),
    [salons]
  );

  // If current selection was hidden, fall back to All branches.
  useEffect(() => {
    if (!isHQ || !salonReady || viewingAll || !selectedSalon) return;
    if (Boolean(selectedSalon.is_hq) || isBranchActive(selectedSalon.is_active)) return;
    selectSalon(null);
  }, [isHQ, salonReady, viewingAll, selectedSalon, selectSalon]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  if (!salonReady || salons.length === 0) return null;
  if (branchMode === 'single' || !isEnabled('salon.multibranch')) return null;

  if (!isHQ) {
    const isHqBranch = Boolean(selectedSalon?.is_hq);

    return (
      <div
        className={cn(
          'flex items-center gap-2 text-slate-100',
          compact
            ? 'px-0 py-0 max-w-[170px]'
            : 'mx-2.5 mt-3 mb-1 rounded-xl border border-white/10 bg-gradient-to-r from-slate-800/90 to-slate-800/60 px-2.5 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
        )}
        title={selectedSalon?.name || 'Branch'}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--admin-blue)]/15 ring-1 ring-[var(--admin-blue)]/25 shrink-0">
          <Store className="h-3.5 w-3.5 text-[var(--admin-blue)]" />
        </span>
        <span className="truncate text-[12px] font-semibold leading-tight min-w-0 flex-1">
          {selectedSalon?.name || 'Branch'}
        </span>
        {selectedSalon ? <BranchStatusChip salon={selectedSalon} isHq={isHqBranch} /> : null}
      </div>
    );
  }

  const currentValue = viewingAll ? ALL_LOCATIONS_VALUE : salonId || '';
  const selectedIsHq = Boolean(selectedSalon?.is_hq);
  const selectedIsHidden =
    !!selectedSalon && !selectedIsHq && !isBranchActive(selectedSalon.is_active);
  const triggerLabel =
    viewingAll || selectedIsHidden
      ? 'All branches'
      : selectedSalon?.name || 'Select branch';

  return (
    <div
      ref={containerRef}
      className={cn('relative', compact ? 'min-w-[150px] max-w-[220px]' : 'px-2.5 pt-3 pb-1.5')}
    >
      <label className="sr-only">Branch</label>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={cn(
          'group w-full flex items-center gap-2 rounded-xl border border-white/10',
          'bg-gradient-to-r from-slate-800/95 to-slate-800/70 text-slate-100',
          'shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]',
          'hover:border-[var(--admin-blue)]/35 hover:from-slate-800 hover:to-slate-800/80',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-blue)]/40',
          'transition-all duration-200',
          compact ? 'px-2 py-1.5' : 'px-2.5 py-2',
          open && 'border-[var(--admin-blue)]/40'
        )}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--admin-blue)]/15 ring-1 ring-[var(--admin-blue)]/25 shrink-0">
          <Store className="h-3.5 w-3.5 text-[var(--admin-blue)]" />
        </span>
        <span className="flex-1 min-w-0 text-left">
          <span className="block text-[10px] uppercase tracking-[0.12em] text-slate-400 font-semibold leading-none mb-0.5">
            Location
          </span>
          <span className="block truncate text-[12px] font-semibold leading-tight">
            {triggerLabel}
          </span>
        </span>
        {!viewingAll && selectedSalon && !selectedIsHidden ? (
          <BranchStatusChip salon={selectedSalon} isHq={selectedIsHq} />
        ) : viewingAll || selectedIsHidden ? (
          <StatusChip label="All" tone="all" />
        ) : null}
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200',
            open && 'rotate-180 text-[var(--admin-blue)]'
          )}
        />
      </button>

      <div
        className={cn(
          'absolute left-0 right-0 top-full mt-1.5 z-50 overflow-hidden rounded-xl',
          'border border-white/10 bg-slate-950/95 backdrop-blur-md shadow-xl shadow-black/40',
          'transform transition-all duration-200 ease-out origin-top',
          open
            ? 'opacity-100 scale-100 pointer-events-auto visible'
            : 'opacity-0 scale-95 pointer-events-none invisible'
        )}
      >
        <div className="px-2.5 pt-2 pb-1">
          <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500 font-semibold">
            Switch branch
          </p>
        </div>
        <div className="p-1 max-h-64 overflow-y-auto">
          <button
            type="button"
            onClick={() => {
              selectSalon(null);
              setOpen(false);
            }}
            className={cn(
              'w-full flex items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors',
              'text-slate-300 hover:bg-white/5 hover:text-white',
              (currentValue === ALL_LOCATIONS_VALUE || selectedIsHidden) &&
                'bg-[var(--admin-blue)]/15 text-white ring-1 ring-[var(--admin-blue)]/25'
            )}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10 shrink-0">
              <Store className="h-3.5 w-3.5 text-slate-300" />
            </span>
            <span className="flex-1 min-w-0 truncate text-[12px] font-semibold">All branches</span>
            <StatusChip label="All" tone="all" />
            {currentValue === ALL_LOCATIONS_VALUE || selectedIsHidden ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--admin-blue)]" />
            ) : null}
          </button>

          {selectableSalons.map((salon) => {
            const isHq = Boolean(salon.is_hq);
            const isSelected = !selectedIsHidden && currentValue === salon.id;

            return (
              <button
                key={salon.id}
                type="button"
                onClick={() => {
                  selectSalon(salon.id, { name: salon.name, city: salon.city });
                  setOpen(false);
                }}
                className={cn(
                  'w-full flex items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors',
                  'text-slate-300 hover:bg-white/5 hover:text-white',
                  isSelected &&
                    'bg-[var(--admin-blue)]/15 text-white ring-1 ring-[var(--admin-blue)]/25'
                )}
              >
                <span
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ring-1',
                    isSelected
                      ? 'bg-[var(--admin-blue)]/20 ring-[var(--admin-blue)]/30'
                      : 'bg-white/5 ring-white/10'
                  )}
                >
                  <Store
                    className={cn(
                      'h-3.5 w-3.5',
                      isSelected ? 'text-[var(--admin-blue)]' : 'text-slate-300'
                    )}
                  />
                </span>
                <BranchOptionLabel salon={salon} />
                <BranchStatusChip salon={salon} isHq={isHq} />
                {isSelected ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--admin-blue)]" />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
