'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth-context';
import { api, asList } from '@/lib/api-client';
import { useSolutionConfig } from '@/lib/solution-config';
import {
  ALL_LOCATIONS_VALUE,
  persistAdminSalonId,
  readStoredAdminSalonId,
  setAdminIsHQ,
  setAdminSalonId,
  setAdminViewingAll,
  withSalon,
} from '@/lib/salon-scope';

export type AdminSalon = {
  id: string;
  name: string;
  city?: string | null;
  slug?: string | null;
  location?: string | null;
  currency?: string | null;
  /** Stable denomination of stored amounts; display `currency` may differ. */
  ledger_currency?: string | null;
  is_active?: boolean | number | null;
  is_hq?: boolean | number | null;
  logo_url?: string | null;
  timezone?: string | null;
  deleted_at?: string | null;
};

/** MySQL returns tinyint 0/1; treat only explicit falsey active flags as hidden. */
export function isSalonActive(value: unknown): boolean {
  return !(value === false || value === 0 || value === '0');
}

function isSalonSelectable(salon: AdminSalon): boolean {
  return Boolean(salon.is_hq) || isSalonActive(salon.is_active);
}

export type SelectSalonMeta = {
  name?: string | null;
  city?: string | null;
};

type SalonContextValue = {
  salons: AdminSalon[];
  selectedSalon: AdminSalon | null;
  salonId: string | null;
  viewingAll: boolean;
  isHQ: boolean;
  salonReady: boolean;
  assignedSalonId: string | null;
  selectSalon: (id: string | null, meta?: SelectSalonMeta) => void;
  reloadSalons: () => Promise<AdminSalon[]>;
};

const SalonContext = createContext<SalonContextValue | undefined>(undefined);

export { ALL_LOCATIONS_VALUE };

function salonFromId(id: string, meta?: SelectSalonMeta): AdminSalon {
  return {
    id,
    name: meta?.name || 'Branch',
    city: meta?.city ?? null,
  };
}

function pickSingleBranchSalon(list: AdminSalon[], defaultSalonId?: string | null): AdminSalon | null {
  if (defaultSalonId) {
    const preferred = list.find((salon) => salon.id === defaultSalonId && isSalonSelectable(salon));
    if (preferred) return preferred;
  }
  return list.find((salon) => Boolean(salon.is_hq) && isSalonSelectable(salon)) || list.find(isSalonSelectable) || null;
}

export function SalonProvider({ children }: { children: ReactNode }) {
  const { user, actor, loading: authLoading } = useAuth();
  const { branchMode, config } = useSolutionConfig();
  const userId = user?.id ?? null;
  const [salons, setSalons] = useState<AdminSalon[]>([]);
  const [selectedSalon, setSelectedSalon] = useState<AdminSalon | null>(null);
  const [viewingAll, setViewingAll] = useState(false);
  const [isHQ, setIsHQ] = useState(false);
  const [assignedSalonId, setAssignedSalonId] = useState<string | null>(null);
  const [salonReady, setSalonReady] = useState(false);
  const selectionGen = useRef(0);
  const lastUserIdRef = useRef<string | null | undefined>(undefined);

  const applySelection = useCallback((list: AdminSalon[], next: AdminSalon | null, all: boolean) => {
    setSelectedSalon(next);
    setViewingAll(all);
    persistAdminSalonId(next?.id ?? null, all);
  }, []);

  const load = useCallback(async () => {
    if (!userId) {
      setSalons([]);
      setSelectedSalon(null);
      setViewingAll(false);
      setIsHQ(false);
      setAssignedSalonId(null);
      setAdminSalonId(null);
      setAdminViewingAll(false);
      setAdminIsHQ(false);
      setSalonReady(true);
      return [];
    }

    const genAtStart = selectionGen.current;

    try {
      const lockedSalonId = actor?.salonId || null;
      const hq = actor?.adminType === 'super_admin';
      setIsHQ(hq);
      setAdminIsHQ(hq);
      setAssignedSalonId(lockedSalonId);

      const salonRows = asList<AdminSalon>(await api.salons());
      let list = salonRows.filter((salon) => salon.id && !salon.deleted_at);
      if (!hq && lockedSalonId) {
        list = list.filter((salon) => salon.id === lockedSalonId);
      }
      setSalons(list);

      const stored = readStoredAdminSalonId();

      if (selectionGen.current !== genAtStart) {
        if (stored && stored !== ALL_LOCATIONS_VALUE) {
          const match = list.find((salon) => salon.id === stored);
          if (match) setSelectedSalon(match);
        }
        return list;
      }

      if (!hq) {
        if (!lockedSalonId) {
          setSalons([]);
          applySelection([], null, false);
          return [];
        }
        const locked = list.find((salon) => salon.id === lockedSalonId) || null;
        applySelection(list, locked, false);
        return list;
      }

      if (branchMode === 'single') {
        const single = pickSingleBranchSalon(list, config.business?.defaultSalonId);
        applySelection(list, single, false);
        return list;
      }

      if (stored === ALL_LOCATIONS_VALUE || !stored) {
        applySelection(list, null, true);
        return list;
      }

      const match = list.find((salon) => salon.id === stored) || null;
      // Hidden branches stay on Branches page only — do not restore them as sidebar selection.
      if (!match || !isSalonSelectable(match)) {
        applySelection(list, null, true);
        return list;
      }
      applySelection(list, match, false);
      return list;
    } catch (error) {
      console.error('Failed to load admin locations:', error);
      setSalons([]);
      return [];
    } finally {
      setSalonReady(true);
    }
  }, [applySelection, actor?.adminType, actor?.salonId, branchMode, config.business?.defaultSalonId, userId]);

  useEffect(() => {
    if (!isHQ || !salonReady || salons.length === 0) return;
    if (branchMode !== 'single') return;
    const single = pickSingleBranchSalon(salons, config.business?.defaultSalonId);
    if (!single) return;
    if (!viewingAll && selectedSalon?.id === single.id) return;
    applySelection(salons, single, false);
  }, [applySelection, branchMode, config.business?.defaultSalonId, isHQ, salonReady, salons, selectedSalon?.id, viewingAll]);

  useEffect(() => {
    if (authLoading) return;
    const userChanged = lastUserIdRef.current !== userId;
    lastUserIdRef.current = userId;
    if (userChanged) {
      setSalonReady(false);
    }
    void load();
  }, [authLoading, load, userId]);

  const selectSalon = useCallback(
    (id: string | null, meta?: SelectSalonMeta) => {
      selectionGen.current += 1;
      if (!isHQ && assignedSalonId) {
        const locked = salons.find((salon) => salon.id === assignedSalonId) || salonFromId(assignedSalonId);
        applySelection(salons, locked, false);
        return;
      }
      if (!id) {
        if (branchMode === 'single') {
          const single = pickSingleBranchSalon(salons, config.business?.defaultSalonId);
          applySelection(salons, single, false);
          return;
        }
        applySelection(salons, null, true);
        return;
      }
      const match = salons.find((salon) => salon.id === id) || salonFromId(id, meta);
      // Block selecting Hidden branches from the sidebar / Manage flows.
      if (!isSalonSelectable(match)) {
        applySelection(salons, null, true);
        return;
      }
      applySelection(salons, match, false);
    },
    [applySelection, assignedSalonId, branchMode, config.business?.defaultSalonId, isHQ, salons]
  );

  const reloadSalons = useCallback(async () => load(), [load]);

  const value = useMemo<SalonContextValue>(
    () => ({
      salons,
      selectedSalon,
      salonId: selectedSalon?.id ?? null,
      viewingAll,
      isHQ,
      salonReady,
      assignedSalonId,
      selectSalon,
      reloadSalons,
    }),
    [assignedSalonId, isHQ, reloadSalons, salonReady, salons, selectSalon, selectedSalon, viewingAll]
  );

  return <SalonContext.Provider value={value}>{children}</SalonContext.Provider>;
}

export function useSalon() {
  const context = useContext(SalonContext);
  if (!context) {
    throw new Error('useSalon must be used within a SalonProvider');
  }
  return context;
}

export function useScopedQuery() {
  const { salonId, viewingAll, isHQ, assignedSalonId } = useSalon();
  const scopedId = isHQ ? salonId : assignedSalonId || salonId;
  return useCallback(
    <T,>(query: T, opts?: { includeBrandWide?: boolean }) =>
      withSalon(query, { ...opts, salonId: scopedId, viewingAll, isHQ }),
    [isHQ, scopedId, viewingAll]
  );
}

export function useScopedSalonId() {
  const { salonId, viewingAll, isHQ, assignedSalonId } = useSalon();
  if (isHQ && viewingAll) return undefined;
  return (isHQ ? salonId : assignedSalonId || salonId) || undefined;
}
