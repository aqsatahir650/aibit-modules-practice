'use client';

import type { ReactNode } from 'react';
import { ListSearchInput } from '@/components/ui/ListSearchInput';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export type ListToolbarFilterOption<T extends string = string> = {
  label: string;
  value: T;
};

export type ListToolbarSelectFilter = {
  id: string;
  label: string;
  value: string;
  options: ListToolbarFilterOption[];
  onChange: (value: string) => void;
  /** Optional width classes for the trigger (default ~11rem). */
  triggerClassName?: string;
};

type ListToolbarProps<T extends string = string> = {
  rowsValue: number;
  onRowsChange: (rows: number) => void;
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ListToolbarFilterOption<T>[];
  filterValue?: T;
  onFilterChange?: (value: T) => void;
  /**
   * Multiple compact selects (Status / Type / Sort, etc.).
   * When provided, rendered instead of the single `filters` control.
   */
  selectFilters?: ListToolbarSelectFilter[];
  /** Left-side label on the same row (title or "Showing X-Y of Z"). */
  leading?: ReactNode;
  /** @deprecated Use `leading` — kept for call-site compatibility. */
  showing?: ReactNode;
  className?: string;
  leadingClassName?: string;
  /** Stop click bubbling (dashboard dropdown / sheet). */
  stopPropagation?: boolean;
  /** Use a compact select for status filters (appointments-style) instead of pill chips. */
  filterAsSelect?: boolean;
  filterSelectLabel?: string;
  /** Optional extra controls rendered after the filter (e.g. Reset). */
  trailing?: ReactNode;
  hideRows?: boolean;
};

const ROW_OPTIONS = [5, 10, 15, 20, 25, 50];

/**
 * One-row list controls:
 * [leading / title / showing]   [Rows] [Search] [Filters]
 */
export function ListToolbar<T extends string = string>({
  rowsValue,
  onRowsChange,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search name or ID…',
  filters,
  filterValue,
  onFilterChange,
  selectFilters,
  leading,
  showing,
  className,
  leadingClassName,
  stopPropagation = false,
  filterAsSelect = false,
  filterSelectLabel = 'Status',
  trailing,
  hideRows = false,
}: ListToolbarProps<T>) {
  const stop = stopPropagation
    ? {
        onClick: (e: React.MouseEvent) => e.stopPropagation(),
        onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
      }
    : undefined;

  const left = leading ?? showing;
  const hasSelectFilters = Boolean(selectFilters && selectFilters.length > 0);
  const hasFilters = Boolean(
    !hasSelectFilters &&
      filters &&
      filters.length > 0 &&
      onFilterChange &&
      filterValue !== undefined
  );

  return (
    <div
      className={cn(
        'flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2.5',
        className
      )}
      {...stop}
    >
      {left ? (
        <div
          className={cn(
            'min-w-0 shrink text-xs text-slate-500',
            leadingClassName
          )}
        >
          {left}
        </div>
      ) : null}

      <div className="flex flex-row flex-wrap items-center gap-2 sm:gap-2.5 ml-auto">
        <ListSearchInput
          value={searchValue}
          onChange={onSearchChange}
          placeholder={searchPlaceholder}
          className="w-full sm:w-[18rem] md:w-[22rem] min-w-0 shrink"
          inputClassName="h-9 rounded-lg border-[var(--admin-border)] bg-white text-sm shadow-sm focus-visible:ring-[var(--admin-blue)]"
        />

        {hasSelectFilters
          ? selectFilters!.map((filter) => (
              <Select
                key={filter.id}
                value={filter.value}
                onValueChange={filter.onChange}
              >
                <SelectTrigger
                  className={cn(
                    'h-9 w-[10.5rem] rounded-lg border-[var(--admin-border)] bg-white text-xs sm:text-sm shadow-sm focus:ring-[var(--admin-blue)]',
                    filter.triggerClassName
                  )}
                  aria-label={filter.label}
                >
                  <SelectValue placeholder={filter.label} />
                </SelectTrigger>
                <SelectContent>
                  {filter.options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))
          : null}

        {hasFilters ? (
          filterAsSelect ? (
            <Select value={filterValue} onValueChange={(value) => onFilterChange?.(value as T)}>
              <SelectTrigger
                className="h-9 w-[11rem] rounded-lg border-[var(--admin-border)] bg-white text-xs sm:text-sm shadow-sm focus:ring-[var(--admin-blue)]"
                aria-label={filterSelectLabel}
              >
                <SelectValue placeholder={filterSelectLabel} />
              </SelectTrigger>
              <SelectContent>
                {filters!.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <div className="inline-flex flex-wrap gap-1 sm:gap-1.5 bg-[var(--admin-canvas)] rounded-lg p-1 border border-[var(--admin-border)]">
              {filters!.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onFilterChange?.(option.value)}
                  className={cn(
                    'px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium rounded-md transition',
                    filterValue === option.value
                      ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-white'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )
        ) : null}

        {trailing}

        {!hideRows ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-500">Rows</span>
            <Select
              value={rowsValue.toString()}
              onValueChange={(value) => onRowsChange(Number(value))}
            >
              <SelectTrigger className="h-9 w-[4.75rem] rounded-lg text-xs sm:text-sm bg-white border-[var(--admin-border)] shadow-sm focus:ring-[var(--admin-blue)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROW_OPTIONS.map((n) => (
                  <SelectItem key={n} value={n.toString()}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>
    </div>
  );
}
