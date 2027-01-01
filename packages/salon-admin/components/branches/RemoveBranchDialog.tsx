'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import type { BranchDeleteBlocker } from '@/lib/branch-lifecycle';

export function RemoveBranchDialog({
  open,
  branchName,
  checking,
  removing,
  blockers,
  error,
  onOpenChange,
  onConfirm,
  onOpenAppointments,
}: {
  open: boolean;
  branchName: string;
  checking: boolean;
  removing: boolean;
  blockers: BranchDeleteBlocker | null;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onOpenAppointments: () => void;
}) {
  const blocked = Boolean(blockers && blockers.total > 0);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {checking ? 'Checking appointments…' : blocked ? 'Cannot remove this branch yet' : 'Remove this branch?'}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-slate-600">
              {checking ? (
                <p>Looking for today and upcoming appointments at {branchName}.</p>
              ) : blocked ? (
                <>
                  <p>
                    {branchName} still has open bookings. Change those appointment statuses
                    (complete, cancel, or mark missed) before removing the branch.
                  </p>
                  <ul className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 space-y-1">
                    {blockers!.todayCount > 0 ? (
                      <li>
                        {blockers!.todayCount} appointment{blockers!.todayCount === 1 ? '' : 's'} today
                      </li>
                    ) : null}
                    {blockers!.upcomingCount > 0 ? (
                      <li>
                        {blockers!.upcomingCount} upcoming appointment
                        {blockers!.upcomingCount === 1 ? '' : 's'}
                      </li>
                    ) : null}
                  </ul>
                  {blockers!.sample.length > 0 ? (
                    <p className="text-xs text-slate-500">
                      Examples:{' '}
                      {blockers!.sample
                        .map((row) => row.reference_id || row.id.slice(0, 8))
                        .join(', ')}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <p>
                    {branchName} will be removed from the sidebar and booking.
                  </p>
                  <p className="text-xs text-slate-500">
                    Use Active/Hidden if you only need a temporary pause. Remove is for a
                    discontinued branch.
                  </p>
                </>
              )}
              {error ? <p className="text-xs text-red-600">{error}</p> : null}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel disabled={removing}>Close</AlertDialogCancel>
          {blocked ? (
            <Button type="button" onClick={onOpenAppointments}>
              Open appointments
            </Button>
          ) : (
            <AlertDialogAction
              disabled={checking || removing || !blockers}
              className="bg-red-600 hover:bg-red-700"
              onClick={(event) => {
                event.preventDefault();
                onConfirm();
              }}
            >
              {removing ? 'Removing…' : 'Remove branch'}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
