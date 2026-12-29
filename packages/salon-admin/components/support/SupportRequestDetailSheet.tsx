import { SupportRequest } from './SupportRequestList';
import { SupportStatus, SupportStatusBadge } from './SupportStatusBadge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { format } from 'date-fns';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useState, useEffect } from 'react';

const STATUS_OPTIONS: SupportStatus[] = ['pending', 'in_progress', 'resolved', 'closed'];

interface SupportRequestDetailSheetProps {
  open: boolean;
  request: SupportRequest | null;
  onOpenChange: (open: boolean) => void;
  onStatusChange: (id: string, status: SupportStatus, comment?: string) => void;
}

export function SupportRequestDetailSheet({
  open,
  request,
  onOpenChange,
  onStatusChange,
}: SupportRequestDetailSheetProps) {
  const [adminComment, setAdminComment] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<SupportStatus | null>(null);

  useEffect(() => {
    if (request) {
      setSelectedStatus(request.status);
      setAdminComment(request.admin_comment || '');
    }
  }, [request?.id, request?.status, request?.admin_comment]);

  if (!request) {
    return <Sheet open={open} onOpenChange={onOpenChange} />;
  }

  const fullName = `${request.first_name || ''} ${request.last_name || ''}`.trim() || 'Unknown';
  const isStatusLocked = request.status === 'resolved' || request.status === 'closed';

  const handleStatusUpdate = () => {
    if (selectedStatus && selectedStatus !== request.status) {
      onStatusChange(request.id, selectedStatus, adminComment.trim() || undefined);
      setAdminComment('');
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto p-0 border-[var(--admin-border)]">
        <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
          <SheetHeader>
            <SheetTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
              Support Request
            </SheetTitle>
            <SheetDescription className="text-xs text-slate-500">
              Review the details and update the status.
            </SheetDescription>
          </SheetHeader>
        </div>

        <div className="mt-0 space-y-3 sm:space-y-4 px-4 sm:px-5 py-4 sm:py-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm sm:text-base font-semibold text-slate-900 truncate">{fullName}</p>
                {(request as any).reference_id && (
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono border-[var(--admin-border)]"
                  >
                    {(request as any).reference_id}
                  </Badge>
                )}
              </div>
              <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5">
                Created {format(new Date(request.created_at), 'MMM d, yyyy • h:mm a')}
              </p>
            </div>
            <SupportStatusBadge status={request.status} />
          </div>

          <div className="space-y-2 sm:space-y-3 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] p-3 sm:p-4 text-xs sm:text-sm">
            <div className="flex flex-col gap-2">
              <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]">
                Salon
              </p>
              <Badge
                variant="outline"
                className="justify-start text-[10px] sm:text-xs py-1 sm:py-1.5 w-fit border-[var(--admin-border)]"
              >
                {request.salon_name || 'Unassigned branch'}
              </Badge>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]">
                Contact
              </p>
              <div className="flex flex-col gap-1.5 sm:gap-2">
                <Badge
                  variant="outline"
                  className="justify-start text-[10px] sm:text-xs py-1 sm:py-1.5 border-[var(--admin-border)]"
                >
                  Email: {request.email || 'Not provided'}
                </Badge>
                <Badge
                  variant="outline"
                  className="justify-start text-[10px] sm:text-xs py-1 sm:py-1.5 border-[var(--admin-border)]"
                >
                  Phone: {request.phone || 'Not provided'}
                </Badge>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]">
                Issue
              </p>
              <p className="rounded-lg border border-[var(--admin-border)] bg-white p-2 sm:p-3 text-xs sm:text-sm leading-relaxed">
                {request.note}
              </p>
            </div>
          </div>

          {request.admin_comment && (
            <div className="space-y-1.5 sm:space-y-2 rounded-xl border border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)] p-3 sm:p-4">
              <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-blue-strong)]">
                Admin Comment
              </p>
              <p className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                {request.admin_comment}
              </p>
              {request.updated_at && (
                <p className="text-[10px] sm:text-xs text-[var(--admin-blue)]">
                  Updated {format(new Date(request.updated_at), 'MMM d, yyyy • h:mm a')}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5 sm:space-y-2">
            <p className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]">
              Update Status
            </p>
            <Select
              value={selectedStatus || request.status}
              onValueChange={(value) => setSelectedStatus(value as SupportStatus)}
              disabled={isStatusLocked}
            >
              <SelectTrigger className="h-9 sm:h-10 text-xs sm:text-sm rounded-lg border-[var(--admin-border)] focus:ring-[var(--admin-blue)]/25">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((status) => (
                  <SelectItem key={status} value={status} className="text-xs sm:text-sm">
                    {status.replace('_', ' ')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isStatusLocked && (
              <p className="text-[10px] sm:text-xs text-slate-500">
                Status cannot be changed once resolved or closed.
              </p>
            )}
          </div>

          {!isStatusLocked && (
            <div className="space-y-1.5 sm:space-y-2">
              <Label
                htmlFor="admin-comment"
                className="text-[10px] sm:text-xs font-medium uppercase tracking-wide text-[var(--admin-muted)]"
              >
                Admin Comment <span className="text-slate-400 font-normal">(Optional)</span>
              </Label>
              <Textarea
                id="admin-comment"
                placeholder="Add a comment or note about this status update..."
                value={adminComment}
                onChange={(e) => setAdminComment(e.target.value)}
                className="min-h-[80px] text-xs sm:text-sm resize-none rounded-lg border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                disabled={isStatusLocked}
              />
              <p className="text-[10px] sm:text-xs text-slate-500">
                This comment will be saved when you update the status.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--admin-border)]">
            {!isStatusLocked && selectedStatus && selectedStatus !== request.status && (
              <Button
                onClick={handleStatusUpdate}
                size="sm"
                className="w-full sm:w-auto text-xs sm:text-sm h-9 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              >
                Update Status
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              size="sm"
              className="w-full sm:w-auto text-xs sm:text-sm h-9 rounded-lg border-[var(--admin-border)]"
            >
              Close
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
