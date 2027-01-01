import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ShieldCheck, Activity, Power } from 'lucide-react';

interface AdminAccessSummaryCardProps {
  adminType: 'super_admin' | 'admin' | 'moderator';
  isActive: boolean;
  lastLogin: string | null;
}

const ROLE_LABELS: Record<AdminAccessSummaryCardProps['adminType'], string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'Moderator',
};

export function AdminAccessSummaryCard({
  adminType,
  isActive,
  lastLogin,
}: AdminAccessSummaryCardProps) {
  return (
    <Card>
      <CardHeader className="px-4 sm:px-6 pt-4 sm:pt-6 pb-3 sm:pb-4">
        <CardTitle className="text-lg sm:text-xl">Access Summary</CardTitle>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">Review your platform role and account status.</p>
      </CardHeader>
      <CardContent className="px-4 sm:px-6 pb-4 sm:pb-6 space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2 sm:gap-3 rounded-lg border border-slate-200 px-3 sm:px-4 py-2.5 sm:py-3">
          <ShieldCheck className="h-4 w-4 sm:h-5 sm:w-5 text-emerald-500 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[10px] sm:text-xs uppercase text-slate-400">Role</p>
            <div className="flex items-center gap-1.5 sm:gap-2 mt-0.5 flex-wrap">
              <span className="text-xs sm:text-sm font-medium text-slate-900">{ROLE_LABELS[adminType]}</span>
              <Badge variant="outline" className="capitalize text-[10px] sm:text-xs px-1.5 sm:px-2 py-0">
                {adminType.replace('_', ' ')}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 rounded-lg border border-slate-200 px-3 sm:px-4 py-2.5 sm:py-3">
          <Power className={`h-4 w-4 sm:h-5 sm:w-5 flex-shrink-0 ${isActive ? 'text-emerald-500' : 'text-rose-500'}`} />
          <div className="flex-1 min-w-0">
            <p className="text-[10px] sm:text-xs uppercase text-slate-400">Status</p>
            <span className={`text-xs sm:text-sm font-medium mt-0.5 block ${isActive ? 'text-emerald-700' : 'text-rose-600'}`}>
              {isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 px-3 sm:px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs uppercase tracking-wide text-slate-400">
            <Activity className="h-3 w-3 sm:h-3.5 sm:w-3.5 flex-shrink-0" />
            Last Login
          </div>
          <p className="mt-1 font-medium text-xs sm:text-sm text-slate-900 break-words">
            {lastLogin ? new Date(lastLogin).toLocaleString() : 'Not recorded'}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

