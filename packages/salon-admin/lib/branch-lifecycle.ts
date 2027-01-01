import { api, asList } from '@/lib/api-client';
import { formatLocalDate } from '@/lib/offer-booking-rules';

export const OPEN_BRANCH_APPOINTMENT_STATUSES = ['confirmed', 'pending'] as const;

export type BranchDeleteBlocker = {
  todayCount: number;
  upcomingCount: number;
  total: number;
  sample: Array<{
    id: string;
    reference_id: string | null;
    appointment_date: string;
    status: string;
  }>;
};

export async function fetchBranchDeleteBlockers(salonId: string): Promise<BranchDeleteBlocker> {
  const today = formatLocalDate(new Date());
  const rows = asList<BranchDeleteBlocker['sample'][number]>(
    await api.appointments({ from: today, pageSize: 200 }, salonId)
  ).filter((row) => OPEN_BRANCH_APPOINTMENT_STATUSES.includes(row.status as 'confirmed' | 'pending'));

  const todayCount = rows.filter((row) => row.appointment_date === today).length;
  const upcomingCount = rows.filter((row) => row.appointment_date > today).length;

  return {
    todayCount,
    upcomingCount,
    total: todayCount + upcomingCount,
    sample: rows.slice(0, 6),
  };
}

export async function softDeleteBranch(salon: {
  id: string;
  name: string;
  slug?: string | null;
}): Promise<void> {
  const blockers = await fetchBranchDeleteBlockers(salon.id);
  if (blockers.total > 0) {
    throw new Error(
      'This branch still has today or upcoming appointments. Complete or cancel those first.'
    );
  }

  await api.deleteSalon(salon.id);
}

export function isSalonSoftDeleted(salon: { deleted_at?: string | null } | null | undefined): boolean {
  return Boolean(salon?.deleted_at);
}
