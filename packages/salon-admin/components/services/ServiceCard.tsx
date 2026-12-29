'use client';

import { Clock, Edit2, Trash2, UserPlus, Users } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';

export type ServiceCardProps = {
  name: string;
  referenceId?: string | null;
  categoryName?: string | null;
  isHqItem?: boolean;
  descriptionPoints: string[];
  priceLabel: string;
  durationMinutes: number;
  proCount: number;
  hasProAssigned: boolean;
  isActive: boolean;
  canManage: boolean;
  isHqOfferMode?: boolean;
  offeredInBranch?: boolean;
  branchName?: string;
  togglingActive?: boolean;
  togglingOffer?: boolean;
  onOpen?: () => void;
  onAssignPro?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onToggleActive?: (checked: boolean) => void;
  onToggleOffer?: (checked: boolean) => void;
};

export function ServiceCard({
  name,
  referenceId,
  categoryName,
  isHqItem,
  descriptionPoints,
  priceLabel,
  durationMinutes,
  proCount,
  hasProAssigned,
  isActive,
  canManage,
  isHqOfferMode,
  offeredInBranch,
  branchName,
  togglingActive,
  togglingOffer,
  onOpen,
  onAssignPro,
  onEdit,
  onDelete,
  onToggleActive,
  onToggleOffer,
}: ServiceCardProps) {
  return (
    <Card
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onOpen();
              }
            }
          : undefined
      }
      className={cn(
        'relative h-full flex flex-col border-[var(--admin-border)] shadow-sm bg-white overflow-hidden transition-colors',
        onOpen &&
          'cursor-pointer hover:border-[var(--admin-blue)]/35 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-blue)] focus-visible:ring-offset-2'
      )}
    >
      <CardHeader className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 space-y-2.5">
        <div className="flex items-start gap-2 min-h-[2.75rem] sm:min-h-[3.25rem]">
          <CardTitle className="text-base sm:text-lg font-semibold leading-snug break-words hyphens-auto min-w-0 flex-1 text-slate-900">
            {name}
          </CardTitle>
          {referenceId ? (
            <Badge
              variant="outline"
              className="shrink-0 whitespace-nowrap text-[8px] sm:text-[9px] font-mono px-1.5 py-0 mt-0.5 border-[var(--admin-border)] bg-[var(--admin-canvas)] text-slate-600"
            >
              {referenceId}
            </Badge>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 min-h-[1.375rem]">
            {categoryName ? (
              <Badge
                variant="outline"
                className="text-[10px] sm:text-xs border-[var(--admin-border)] bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]"
              >
                {categoryName}
              </Badge>
            ) : null}
            {isHqItem ? (
              <Badge
                variant="outline"
                className="text-[10px] sm:text-xs border-[var(--admin-border)] bg-white text-slate-600"
              >
                HQ
              </Badge>
            ) : null}
            {!hasProAssigned ? (
              <>
                <Badge
                  variant="outline"
                  className="text-[10px] sm:text-xs border-amber-300 bg-amber-50 text-amber-800"
                  title="No active professional can perform this service at the current location"
                >
                  No pro assigned
                </Badge>
                {onAssignPro ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[10px] sm:text-xs font-semibold border-amber-300 bg-white text-amber-900 hover:bg-amber-50 hover:text-amber-950"
                    title="Assign a professional to this service"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAssignPro();
                    }}
                  >
                    <UserPlus className="h-3 w-3 mr-1 shrink-0" />
                    Assign Pro
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>

          <div className="min-h-[1.375rem]">
            {canManage ? (
              <Badge
                variant="outline"
                className={cn(
                  'text-[10px] sm:text-xs font-semibold gap-1',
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
            ) : isHqOfferMode ? (
              <Badge
                variant="outline"
                className={cn(
                  'text-[10px] sm:text-xs',
                  offeredInBranch
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'text-slate-400 border-slate-300'
                )}
              >
                {offeredInBranch
                  ? `Offered in ${branchName || 'branch'}`
                  : `Not in ${branchName || 'branch'}`}
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 flex flex-1 flex-col">
        {descriptionPoints.length === 0 ? (
          <p className="text-xs sm:text-sm text-slate-600 mb-3 sm:mb-4 min-h-[2.5rem] sm:min-h-[2.75rem]">
            {'\u00A0'}
          </p>
        ) : (
          <ul className="text-xs sm:text-sm text-slate-600 mb-3 sm:mb-4 min-h-[2.5rem] sm:min-h-[2.75rem] list-disc pl-4 space-y-0.5">
            {descriptionPoints.map((point, idx) => (
              <li key={idx} className="leading-snug">
                {point}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto space-y-3">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 p-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-medium text-slate-500">Price</p>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-900 truncate">
                {priceLabel}
              </p>
            </div>
            <div className="min-w-0 border-l border-[var(--admin-border)] pl-2">
              <p className="text-[10px] font-medium text-slate-500">Duration</p>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-900 flex items-center gap-1 truncate">
                <Clock className="h-3.5 w-3.5 text-[var(--admin-blue)] shrink-0" />
                {durationMinutes} min
              </p>
            </div>
            <div className="min-w-0 border-l border-[var(--admin-border)] pl-2">
              <p className="text-[10px] font-medium text-slate-500">Pros</p>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-900 flex items-center gap-1 truncate">
                <Users className="h-3.5 w-3.5 text-[var(--admin-blue)] shrink-0" />
                {proCount}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {canManage ? (
              <>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-[11px] border-[var(--admin-border)] bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] hover:bg-[var(--admin-canvas)]"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAssignPro?.();
                    }}
                    title="Assign professional"
                  >
                    <Users className="h-3.5 w-3.5 mr-1" />
                    Manage
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-[11px] border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)]"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit?.();
                    }}
                    title="Edit service details"
                  >
                    <Edit2 className="h-3.5 w-3.5 mr-1" />
                    Edit
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-[11px] text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                        title="Delete service"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Delete
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent onClick={(e) => e.stopPropagation()}>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete service</AlertDialogTitle>
                        <AlertDialogDescription>
                          Are you sure you want to delete &quot;{name}&quot;? This action cannot be
                          undone.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete?.();
                          }}
                          className="bg-red-600 hover:bg-red-700 text-white focus:ring-red-600"
                        >
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
                <div
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <Switch
                    checked={isActive}
                    disabled={togglingActive}
                    onCheckedChange={onToggleActive}
                    title={isActive ? 'Click to make Inactive' : 'Click to make Active'}
                  />
                </div>
              </>
            ) : isHqOfferMode ? (
              <div
                className="ml-auto flex items-center gap-2 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 px-2.5 py-1"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <span
                  className={cn(
                    'text-[11px] font-semibold select-none',
                    offeredInBranch ? 'text-emerald-700' : 'text-slate-500'
                  )}
                >
                  {offeredInBranch ? 'Offered' : 'Offer'}
                </span>
                <Switch
                  checked={Boolean(offeredInBranch)}
                  disabled={togglingOffer}
                  onCheckedChange={onToggleOffer}
                  title={
                    offeredInBranch
                      ? `Remove from ${branchName || 'branch'}`
                      : `Add to ${branchName || 'branch'}`
                  }
                />
              </div>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
