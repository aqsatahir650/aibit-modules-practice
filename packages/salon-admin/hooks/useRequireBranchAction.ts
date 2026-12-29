'use client';

import { useCallback } from 'react';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';

type RequireBranchOptions = {
  /**
   * When HQ is on "All branches", allow the action if this entity already
   * belongs to a single salon (e.g. professional.salon_id).
   */
  entitySalonId?: string | null;
};

/**
 * Blocks write actions while HQ sidebar is on "All branches",
 * unless the caller supplies the entity's own salon id.
 * Viewing lists across branches is allowed; creates still need a sidebar branch.
 */
export function useRequireBranchAction() {
  const { viewingAll, salonId } = useSalon();
  const { toast } = useToast();

  const requireBranch = useCallback(
    (thenAction: string, options?: RequireBranchOptions) => {
      if (!viewingAll && salonId) return true;
      if (viewingAll && options?.entitySalonId) return true;

      toast({
        title: 'Select a branch first',
        description: `All branches is selected. Choose one branch in the sidebar, then ${thenAction}.`,
      });
      return false;
    },
    [viewingAll, salonId, toast],
  );

  return { requireBranch, viewingAll, salonId };
}
