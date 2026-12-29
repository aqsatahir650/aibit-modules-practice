'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { Card, CardContent, CardDescription, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api-client';
import {
  DEFAULT_BRAND_COLORS,
  THEME_PRESETS,
  TOKEN_GROUPS,
  matchPresetId,
  resolvedColors,
  sanitizeDraftColors,
  syncRelatedFromCore,
  type BrandThemeColors,
  type BrandThemeResponse,
  type BrandTokenKey,
  type ThemePresetId,
} from '@/lib/brand-theme';
import {
  Loader2,
  Link2,
  Palette,
  RotateCcw,
  Save,
  ShieldAlert,
  Wand2,
  BookmarkPlus,
  Trash2,
  Edit3,
  Globe,
  Sparkles,
  FolderHeart,
  Plus,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';

export type CustomThemePreset = {
  id: string;
  name: string;
  colors: BrandThemeColors;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

function ColorField({
  label,
  hint,
  value,
  onChange,
  disabled,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <Label className="text-xs font-medium">{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          type="color"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-10 w-14 p-1 cursor-pointer shrink-0"
        />
        <Input
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-xs uppercase min-w-0"
          maxLength={7}
        />
      </div>
      <p className="text-[10px] text-slate-500 leading-snug">{hint}</p>
    </div>
  );
}

function GroupLivePreview({ groupId, colors }: { groupId: string; colors: BrandThemeColors }) {
  if (groupId === 'core') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Main Action Buttons & Modals
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Updates in real-time</span>
        </div>
        <div className="flex flex-wrap gap-2.5 items-center">
          {/* Main filled button */}
          <button
            type="button"
            className="px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition-transform active:scale-95"
            style={{ backgroundColor: colors.primary, color: colors.onPrimary }}
          >
            ✦ Book Appointment
          </button>

          {/* Sticky cart continue button */}
          <button
            type="button"
            className="px-4 py-2 rounded-lg text-xs font-bold shadow-xs transition-transform active:scale-95"
            style={{ backgroundColor: colors.primary, color: colors.onPrimary }}
          >
            Continue to Checkout →
          </button>

          {/* Mini confirmation dialog preview */}
          <div className="flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-3 py-1.5 shadow-xs">
            <span
              className="h-6 w-6 rounded-full flex items-center justify-center text-xs font-black shrink-0"
              style={{ backgroundColor: colors.primarySoft, color: colors.primary }}
            >
              ✓
            </span>
            <div className="text-[11px]">
              <span className="font-bold text-slate-800">Booking Confirmed!</span>
            </div>
            <button
              type="button"
              className="ml-1 px-2.5 py-1 rounded-md text-[10px] font-bold shadow-xs"
              style={{ backgroundColor: colors.primary, color: colors.onPrimary }}
            >
              OK
            </button>
          </div>
        </div>

        {/* Hero Banner Gradient preview */}
        <div
          className="h-7 rounded-md px-3 flex items-center text-[10px] font-bold text-white shadow-xs"
          style={{
            background: `linear-gradient(to right, ${colors.primary}, ${colors.primaryDark})`,
          }}
        >
          Website Hero Banner Gradient ({colors.primary} → {colors.primaryDark})
        </div>
      </div>
    );
  }

  if (groupId === 'chips') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Category Filter Tabs
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Website Services & Mobile Category Pills</span>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600">
            All Services
          </span>
          <span
            className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition-all flex items-center gap-1.5"
            style={{ backgroundColor: colors.chipSelectedBg, color: colors.chipSelectedText }}
          >
            <span>✓</span> Hair & Styling
          </span>
          <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600">
            Nails & Spa
          </span>
          <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-slate-200 text-slate-600">
            Facial & Skin
          </span>
        </div>
      </div>
    );
  }

  if (groupId === 'buttons') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Time Slots & Selection Outlines
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Active selection rings & outlines</span>
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          {/* Selected time slot */}
          <div
            className="px-3.5 py-2 rounded-lg text-xs font-bold border-2 transition-all shadow-xs"
            style={{
              borderColor: colors.focusBorder,
              color: colors.primary,
              backgroundColor: colors.primarySoft,
            }}
          >
            10:00 AM (Selected)
          </div>
          {/* Unselected time slot */}
          <div className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-600">
            11:30 AM
          </div>
          {/* Form input with active focus outline */}
          <div
            className="px-3 py-1.5 rounded-md text-xs bg-white border-2 flex items-center gap-1 text-slate-800"
            style={{ borderColor: colors.focusBorder }}
          >
            <span className="text-slate-400 font-mono text-[11px]">Active Input Focus:</span>
            <span>Customer Name |</span>
          </div>
        </div>
      </div>
    );
  }

  if (groupId === 'tabs') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Mobile App Bottom Navigation Bar
          </span>
          <span className="text-[10px] text-slate-500 font-medium">iOS & Android Bottom Bar</span>
        </div>
        <div
          className="rounded-xl border border-slate-200 px-4 py-2.5 flex justify-around text-xs font-bold transition-all shadow-xs"
          style={{ backgroundColor: colors.tabBarBackground }}
        >
          <span className="flex items-center gap-1.5" style={{ color: colors.tabActive }}>
            <span>⌂</span> Home (Active)
          </span>
          <span className="flex items-center gap-1.5 font-medium" style={{ color: colors.tabInactiveMain }}>
            <span>📅</span> Appointments
          </span>
          <span className="flex items-center gap-1.5 font-medium" style={{ color: colors.tabInactive }}>
            <span>♡</span> Favourites
          </span>
          <span className="flex items-center gap-1.5 font-medium" style={{ color: colors.tabInactiveMain }}>
            <span>👤</span> Profile
          </span>
        </div>
      </div>
    );
  }

  if (groupId === 'links') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Hyperlinks & Loading Spinner
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Inline links & spinners</span>
        </div>
        <div className="flex flex-wrap gap-4 items-center text-xs">
          <span className="font-semibold underline cursor-pointer" style={{ color: colors.link }}>
            🔑 Forgot Password?
          </span>
          <span className="font-semibold cursor-pointer" style={{ color: colors.link }}>
            View all 12 services →
          </span>
          <span className="font-semibold flex items-center gap-1.5" style={{ color: colors.loader }}>
            <span className="h-3.5 w-3.5 border-2 border-current border-t-transparent rounded-full animate-spin inline-block" />
            Loading time slots...
          </span>
        </div>
      </div>
    );
  }

  if (groupId === 'appointments') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Customer Appointment Card
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Left accent stripe</span>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3 flex items-stretch gap-3 shadow-xs">
          <div className="w-1.5 rounded-full shrink-0" style={{ backgroundColor: colors.appointmentAccent }} />
          <div className="text-xs">
            <div className="font-bold text-slate-900">Hair Coloring & Balayage</div>
            <div className="text-slate-500 text-[11px] mt-0.5">Tomorrow at 2:00 PM • Specialist: Sarah Khan</div>
          </div>
        </div>
      </div>
    );
  }

  if (groupId === 'cart') {
    return (
      <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            Live Preview: Sticky Booking Cart & Bottom Floating Bar (Mobile App & Web)
          </span>
          <span className="text-[10px] text-slate-500 font-medium">Independent from Category Pills</span>
        </div>
        <div
          className="rounded-xl px-4 py-3 flex items-center justify-between text-xs shadow-sm transition-all border"
          style={{
            backgroundColor: colors.cartBackground || '#F5F3FF',
            borderColor: colors.cartBorder || '#EDE9FE',
          }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shadow-xs"
              style={{
                backgroundColor: colors.primary,
                color: colors.onPrimary || '#FFFFFF',
              }}
            >
              2
            </span>
            <div>
              <span className="font-bold text-slate-900 block text-xs">2 Services Selected</span>
              <span className="text-[11px] text-slate-600 font-medium">$ 4,200.00 • 120 mins</span>
            </div>
          </div>
          <button
            type="button"
            className="px-4 py-2 rounded-lg text-xs font-bold shadow-sm transition-all"
            style={{
              backgroundColor: colors.primary,
              color: colors.onPrimary || '#FFFFFF',
            }}
          >
            Continue →
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export default function BrandThemePage() {
  const { actor, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const isSuperAdmin = actor?.adminType === 'super_admin';

  const [loading, setLoading] = useState(true);
  useSignalPageReady(!authLoading && !loading);
  const [saving, setSaving] = useState(false);
  const [savedTheme, setSavedTheme] = useState<BrandThemeResponse | null>(null);
  const [presetId, setPresetId] = useState<ThemePresetId>('default');
  const [draftColors, setDraftColors] = useState<BrandThemeColors>({ ...DEFAULT_BRAND_COLORS });
  const [advancedOpen, setAdvancedOpen] = useState(true);

  // Custom Saved Theme Designs
  const [customPresets, setCustomPresets] = useState<CustomThemePreset[]>([]);
  const [customPresetsLoading, setCustomPresetsLoading] = useState(false);

  // Save Modal
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [newThemeName, setNewThemeName] = useState('');
  const [alsoPublish, setAlsoPublish] = useState(false);
  const [savingCustomPreset, setSavingCustomPreset] = useState(false);

  // Edit / Rename Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<CustomThemePreset | null>(null);
  const [editThemeName, setEditThemeName] = useState('');
  const [overwriteWithCurrentColors, setOverwriteWithCurrentColors] = useState(false);
  const [updatingPreset, setUpdatingPreset] = useState(false);

  const [deletingPresetId, setDeletingPresetId] = useState<string | null>(null);

  const openSaveModal = useCallback((defaultPublish = false) => {
    const num = customPresets.length + 1;
    setNewThemeName(`My Custom Theme #${num}`);
    setAlsoPublish(defaultPublish);
    setSaveModalOpen(true);
  }, [customPresets.length]);

  const isDefault = presetId === 'default';
  const preview = useMemo(
    () => (isDefault ? DEFAULT_BRAND_COLORS : sanitizeDraftColors(draftColors)),
    [isDefault, draftColors],
  );

  const setToken = (key: BrandTokenKey, hex: string) => {
    setPresetId('custom');
    setDraftColors((prev) => ({ ...prev, [key]: hex }));
  };

  const loadCustomPresets = useCallback(async () => {
    try {
      setCustomPresetsLoading(true);
      const res = await api.themePresets();
      if (Array.isArray(res)) {
        setCustomPresets(res);
        if (typeof window !== 'undefined') {
          localStorage.setItem('salon_custom_theme_presets', JSON.stringify(res));
        }
      }
    } catch {
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem('salon_custom_theme_presets');
          if (cached) setCustomPresets(JSON.parse(cached));
        } catch {}
      }
    } finally {
      setCustomPresetsLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = (await api.theme()) as BrandThemeResponse;
      setSavedTheme(data);
      const id = matchPresetId(data);
      setPresetId(id);
      setDraftColors(resolvedColors(data));
      setAdvancedOpen(id === 'custom');
    } catch (error: any) {
      toast({
        title: 'Could not load theme',
        description: error?.message || 'Using Default purple.',
        variant: 'destructive',
      });
      setSavedTheme({ mode: 'default', colors: null });
      setPresetId('default');
      setDraftColors({ ...DEFAULT_BRAND_COLORS });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void load();
      void loadCustomPresets();
    }
    if (!authLoading && !isSuperAdmin) setLoading(false);
  }, [authLoading, isSuperAdmin, load, loadCustomPresets]);

  async function handleCreatePreset() {
    const trimmed = newThemeName.trim();
    if (!trimmed) {
      toast({
        title: 'Theme name required',
        description: 'Please enter a name for your custom theme design.',
        variant: 'destructive',
      });
      return;
    }
    setSavingCustomPreset(true);
    try {
      const colorsToSave = sanitizeDraftColors(draftColors);
      const created = (await api.createThemePreset({
        name: trimmed,
        colors: colorsToSave as unknown as Record<string, string>,
      })) as CustomThemePreset;

      setCustomPresets((prev) => [created, ...prev]);
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem('salon_custom_theme_presets');
          const list = cached ? JSON.parse(cached) : [];
          localStorage.setItem('salon_custom_theme_presets', JSON.stringify([created, ...list]));
        } catch {}
      }

      toast({
        title: 'Theme design saved',
        description: `"${trimmed}" is saved to your designs. You can load or publish it anytime.`,
      });

      if (alsoPublish) {
        await api.saveTheme({
          mode: 'custom',
          colors: colorsToSave as unknown as Record<string, string>,
        });
        await load();
        toast({
          title: 'Theme published live',
          description: `"${trimmed}" is now active for the entire system (website + app).`,
        });
      }

      setSaveModalOpen(false);
      setNewThemeName('');
      setAlsoPublish(false);
    } catch (err: any) {
      toast({
        title: 'Could not save theme',
        description: err?.message || 'Failed to save theme preset.',
        variant: 'destructive',
      });
    } finally {
      setSavingCustomPreset(false);
    }
  }

  function handleUsePreset(preset: CustomThemePreset) {
    const loadedColors: BrandThemeColors = {
      ...DEFAULT_BRAND_COLORS,
      ...(preset.colors || {}),
    };
    setDraftColors(loadedColors);
    setPresetId('custom');
    setAdvancedOpen(true);
    toast({
      title: `Loaded "${preset.name}"`,
      description: 'Colors loaded into editor. You can tweak tokens, preview, or publish live.',
    });
  }

  async function handlePublishPreset(preset: CustomThemePreset) {
    setSaving(true);
    try {
      const colorsToPublish = {
        ...DEFAULT_BRAND_COLORS,
        ...(preset.colors || {}),
      };
      const result = (await api.saveTheme({
        mode: 'custom',
        colors: sanitizeDraftColors(colorsToPublish) as unknown as Record<string, string>,
      })) as BrandThemeResponse;
      setSavedTheme(result);
      setDraftColors(resolvedColors(result));
      setPresetId('custom');
      toast({
        title: `Published "${preset.name}"!`,
        description: 'This design is now live across the customer website and mobile app.',
      });
    } catch (err: any) {
      toast({
        title: 'Publish failed',
        description: err?.message || 'Could not publish theme.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleOpenEditModal(preset: CustomThemePreset) {
    setEditingPreset(preset);
    setEditThemeName(preset.name);
    setOverwriteWithCurrentColors(false);
    setEditModalOpen(true);
  }

  async function handleUpdatePreset() {
    if (!editingPreset) return;
    const trimmed = editThemeName.trim();
    if (!trimmed) {
      toast({
        title: 'Theme name required',
        description: 'Please enter a name.',
        variant: 'destructive',
      });
      return;
    }
    setUpdatingPreset(true);
    try {
      const payload: { name?: string; colors?: Record<string, string> } = {
        name: trimmed,
      };
      if (overwriteWithCurrentColors) {
        payload.colors = sanitizeDraftColors(draftColors) as unknown as Record<string, string>;
      }
      const updated = (await api.updateThemePreset(editingPreset.id, payload)) as CustomThemePreset;
      setCustomPresets((prev) => prev.map((p) => (p.id === editingPreset.id ? updated : p)));
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem('salon_custom_theme_presets');
          if (cached) {
            const list = JSON.parse(cached).map((p: any) => (p.id === editingPreset.id ? updated : p));
            localStorage.setItem('salon_custom_theme_presets', JSON.stringify(list));
          }
        } catch {}
      }
      toast({
        title: 'Theme updated',
        description: `"${trimmed}" has been updated successfully.`,
      });
      setEditModalOpen(false);
      setEditingPreset(null);
    } catch (err: any) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update preset.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingPreset(false);
    }
  }

  async function handleDeletePreset(preset: CustomThemePreset) {
    if (!confirm(`Are you sure you want to delete the saved theme "${preset.name}"?`)) {
      return;
    }
    setDeletingPresetId(preset.id);
    try {
      await api.deleteThemePreset(preset.id);
      setCustomPresets((prev) => prev.filter((p) => p.id !== preset.id));
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem('salon_custom_theme_presets');
          if (cached) {
            const list = JSON.parse(cached).filter((p: any) => p.id !== preset.id);
            localStorage.setItem('salon_custom_theme_presets', JSON.stringify(list));
          }
        } catch {}
      }
      toast({
        title: 'Theme deleted',
        description: `"${preset.name}" has been removed from your saved designs.`,
      });
    } catch (err: any) {
      toast({
        title: 'Delete failed',
        description: err?.message || 'Could not delete preset.',
        variant: 'destructive',
      });
    } finally {
      setDeletingPresetId(null);
    }
  }

  async function handleSave() {
    if (!isSuperAdmin) return;
    setSaving(true);
    try {
      let result: BrandThemeResponse;
      if (presetId === 'default') {
        result = (await api.resetTheme()) as BrandThemeResponse;
      } else {
        // Always persist the full token map — one token changes the whole system.
        result = (await api.saveTheme({
          mode: 'custom',
          colors: sanitizeDraftColors(draftColors) as unknown as Record<string, string>,
        })) as BrandThemeResponse;
      }
      setSavedTheme(result);
      setDraftColors(resolvedColors(result));
      setPresetId(matchPresetId(result));
      toast({
        title: 'Theme saved',
        description: 'Applied globally for all branches (website + app).',
      });
    } catch (error: any) {
      toast({
        title: 'Save failed',
        description: error?.message || 'Could not save theme.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleUseDefault() {
    setPresetId('default');
    setDraftColors({ ...DEFAULT_BRAND_COLORS });
    setSaving(true);
    try {
      const result = (await api.resetTheme()) as BrandThemeResponse;
      setSavedTheme(result);
      toast({
        title: 'Default restored',
        description: 'Glam Appoint purple is active for all branches.',
      });
    } catch (error: any) {
      toast({
        title: 'Reset failed',
        description: error?.message || 'Could not reset theme.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleSyncRelated() {
    setPresetId('custom');
    setDraftColors((prev) => syncRelatedFromCore(prev));
    toast({
      title: 'Related tokens synced',
      description: 'Buttons, links, chips, tabs, and accents updated from core colors.',
    });
  }

  if (authLoading || loading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--admin-blue)]" />
          Loading theme…
        </div>
      </DashboardLayout>
    );
  }

  if (!isSuperAdmin) {
    return (
      <DashboardLayout>
        <Card className="max-w-xl mx-auto mt-10 border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-5 pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <CardTitle className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              Super admin only
            </CardTitle>
            <CardDescription className="mt-1 text-slate-500">
              Brand theme is global for every branch. Only a super admin can change it.
            </CardDescription>
          </div>
        </Card>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="mx-auto w-full max-w-5xl space-y-5">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 leading-tight flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] border border-[var(--admin-blue)]/20">
              <Palette className="h-5 w-5" />
            </span>
            Brand Theme
          </h1>
          <p className="text-sm text-slate-500">
            One global theme for website + mobile. Edit tokens once (button, link, chip, tab…) — they apply
            everywhere. Not per branch.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge className="bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-blue)]/20 hover:bg-[var(--admin-blue-soft)]">
              Global
            </Badge>
            <Badge variant="outline" className="border-[var(--admin-border)] text-slate-600">
              Saved: {savedTheme?.mode === 'custom' ? 'Custom' : 'Default (purple)'}
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px] border-[var(--admin-border)] text-slate-500">
              API: {process.env.NEXT_PUBLIC_API_URL || 'configured at install'}
            </Badge>
          </div>
        </div>

        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <h2 className="text-base font-bold tracking-tight text-slate-900">Presets</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Start from Default or a palette, then fine-tune individual tokens below.
            </p>
          </div>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-4">
            {THEME_PRESETS.map((preset) => {
              const swatch =
                preset.id === 'default'
                  ? DEFAULT_BRAND_COLORS
                  : preset.id === 'custom'
                    ? draftColors
                    : preset.colors!;
              const selected = presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPresetId(preset.id);
                    if (preset.id === 'default') {
                      setDraftColors({ ...DEFAULT_BRAND_COLORS });
                    } else if (preset.id !== 'custom' && preset.colors) {
                      setDraftColors({ ...preset.colors });
                    }
                    if (preset.id === 'custom') setAdvancedOpen(true);
                  }}
                  className={`text-left rounded-xl border-2 p-3 transition-all ${
                    selected
                      ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)] shadow-sm'
                      : 'border-[var(--admin-border)] hover:border-[var(--admin-blue)]/35 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span
                      className="h-8 w-8 rounded-full border border-black/10 shadow-inner"
                      style={{ background: swatch.primary }}
                    />
                    <span
                      className="h-5 w-5 rounded-full border border-black/10"
                      style={{ background: swatch.link }}
                    />
                    <span
                      className="h-5 w-5 rounded-full border border-black/10"
                      style={{ background: swatch.chipSelectedBg }}
                    />
                  </div>
                  <div className="font-semibold text-sm text-slate-900">{preset.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{preset.description}</div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {/* Saved Custom Theme Designs Section */}
        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold tracking-tight text-slate-900 flex items-center gap-2">
                  <FolderHeart className="h-4 w-4 text-[var(--admin-blue)]" />
                  My Saved Theme Designs
                </h2>
                <Badge className="text-xs bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-blue)]/20 hover:bg-[var(--admin-blue-soft)]">
                  {customPresets.length} {customPresets.length === 1 ? 'Design' : 'Designs'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Save your custom theme color palettes with a name. Reuse them anytime, edit, publish live, or delete.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => openSaveModal(false)}
              className="bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white shadow-xs rounded-lg h-9"
            >
              <BookmarkPlus className="h-3.5 w-3.5 mr-1.5" />
              Save Current Design as Theme
            </Button>
          </div>
          <CardContent>
            {customPresetsLoading && customPresets.length === 0 ? (
              <div className="flex items-center justify-center py-8 text-slate-500 gap-2 text-xs">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--admin-blue)]" />
                Loading your saved themes…
              </div>
            ) : customPresets.length === 0 ? (
              <div className="text-center py-8 px-4 rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)]">
                <div className="w-10 h-10 rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] mx-auto flex items-center justify-center mb-2.5 border border-[var(--admin-blue)]/20">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h4 className="text-sm font-semibold text-slate-800">No Custom Themes Saved Yet</h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-3">
                  Customize colors in the Token Editor below, then click &ldquo;Save Current Design as Theme&rdquo; to store it as a reusable template.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openSaveModal(false)}
                  className="rounded-lg border-[var(--admin-border)]"
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Save Current Design Now
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {customPresets.map((preset) => {
                  const pColors = preset.colors || DEFAULT_BRAND_COLORS;
                  const isLiveActive =
                    savedTheme?.mode === 'custom' &&
                    savedTheme?.colors?.primary === pColors.primary &&
                    savedTheme?.colors?.primaryDark === pColors.primaryDark;
                  const isCurrentlyInEditor =
                    draftColors.primary === pColors.primary &&
                    draftColors.primaryDark === pColors.primaryDark;

                  return (
                    <div
                      key={preset.id}
                      className={`rounded-xl border p-3.5 transition-all bg-white flex flex-col justify-between ${
                        isLiveActive
                          ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                          : isCurrentlyInEditor
                            ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)]/40 shadow-xs'
                            : 'border-[var(--admin-border)] hover:border-[var(--admin-blue)]/35 shadow-xs'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <h4 className="font-bold text-sm text-slate-900 truncate" title={preset.name}>
                            {preset.name}
                          </h4>
                          {isLiveActive ? (
                            <Badge className="bg-emerald-600 text-white text-[10px] shrink-0 font-medium">
                              ● Live Active
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] shrink-0 text-slate-500">
                              Custom
                            </Badge>
                          )}
                        </div>

                        {/* Swatches preview */}
                        <div className="flex items-center gap-1.5 mb-3 bg-slate-50 p-2 rounded-lg border border-slate-100">
                          <span
                            className="h-6 w-6 rounded-full border border-black/10 shadow-xs"
                            style={{ background: pColors.primary }}
                            title={`Primary: ${pColors.primary}`}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/10 shadow-xs"
                            style={{ background: pColors.primaryDark }}
                            title={`Primary Dark: ${pColors.primaryDark}`}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/10 shadow-xs"
                            style={{ background: pColors.primarySoft }}
                            title={`Primary Soft: ${pColors.primarySoft}`}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/10 shadow-xs"
                            style={{ background: pColors.cartBackground || '#F5F3FF' }}
                            title={`Cart Background: ${pColors.cartBackground || '#F5F3FF'}`}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/10 shadow-xs"
                            style={{ background: pColors.focusBorder || pColors.primary }}
                            title={`Focus Border: ${pColors.focusBorder || pColors.primary}`}
                          />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs px-2"
                            onClick={() => handleUsePreset(preset)}
                            title="Load into editor to customize or preview"
                          >
                            <Palette className="h-3 w-3 mr-1" />
                            Use / Preview
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-xs px-2 text-[var(--admin-blue-strong)] bg-[var(--admin-blue-soft)] hover:bg-[var(--admin-blue-soft)]"
                            onClick={() => void handlePublishPreset(preset)}
                            title="Publish this theme live to all branches"
                          >
                            <Globe className="h-3 w-3 mr-1" />
                            Publish
                          </Button>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-slate-500 hover:text-slate-900"
                            onClick={() => handleOpenEditModal(preset)}
                            title="Rename or update theme"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 text-slate-400 hover:text-red-600"
                            disabled={deletingPresetId === preset.id}
                            onClick={() => void handleDeletePreset(preset)}
                            title="Delete this saved theme"
                          >
                            {deletingPresetId === preset.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {!isDefault && (
          <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold tracking-tight text-slate-900">
                    Token Editor (Customize Brand Colors)
                  </h2>
                  <Badge className="text-xs font-semibold bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-blue)]/20 hover:bg-[var(--admin-blue-soft)]">
                    Web & Mobile App
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customize every color token with real-time in-context previews.
                  Changes configured here apply synchronously to both the Customer Website and Mobile App.
                  Click “Sync related from core” to automatically harmonize links, chips, tabs, and accents with your main brand color.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                <Button type="button" variant="outline" size="sm" onClick={handleSyncRelated} className="rounded-lg border-[var(--admin-border)]">
                  <Wand2 className="h-3.5 w-3.5 mr-1.5" />
                  Sync related from core
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openSaveModal(false)}
                  className="text-[var(--admin-blue-strong)] border-[var(--admin-blue)]/25 hover:bg-[var(--admin-blue-soft)] rounded-lg"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 mr-1.5" />
                  Save as Theme
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="rounded-lg"
                >
                  {advancedOpen ? 'Collapse' : 'Expand'}
                </Button>
              </div>
            </div>
            {advancedOpen && (
              <CardContent className="space-y-6 pt-4">
                {TOKEN_GROUPS.map((group) => (
                  <div key={group.id} className="rounded-xl border border-[var(--admin-border)] p-4 sm:p-5 space-y-4 bg-white shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--admin-border)] pb-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          {group.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">{group.description}</p>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-semibold bg-slate-50 text-slate-700 w-fit shrink-0">
                        {group.badge}
                      </Badge>
                    </div>

                    {/* In-Context Live Preview right inside the group */}
                    <GroupLivePreview groupId={group.id} colors={draftColors} />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                      {group.tokens.map((token) => (
                        <ColorField
                          key={`${group.id}-${token.key}`}
                          label={token.label}
                          hint={token.hint}
                          value={draftColors[token.key] || DEFAULT_BRAND_COLORS[token.key] || '#000000'}
                          onChange={(hex) => setToken(token.key, hex)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </CardContent>
            )}
          </Card>
        )}

        <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
            <h2 className="text-base font-bold tracking-tight text-slate-900">Live preview</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Buttons, links, chips, tabs, and appointment accent from your tokens.
            </p>
          </div>
          <CardContent className="space-y-4 pt-4">
            {/* Buttons & Elements */}
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Controls & Chips (Web & App)</p>
              <div className="flex flex-wrap gap-2 items-center">
                <button
                  type="button"
                  className="px-4 py-2 rounded-lg text-sm font-semibold shadow-sm"
                  style={{ background: preview.primary, color: preview.onPrimary }}
                >
                  Book now
                </button>
                <button
                  type="button"
                  className="px-4 py-2 rounded-lg text-sm font-semibold shadow-sm"
                  style={{ background: preview.primary, color: preview.onPrimary }}
                >
                  Continue
                </button>
                <button
                  type="button"
                  className="px-4 py-2 rounded-lg text-sm font-semibold border-2"
                  style={{ borderColor: preview.focusBorder, color: preview.primary }}
                >
                  Date / Slot
                </button>
                <span
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-sm"
                  style={{ background: preview.chipSelectedBg, color: preview.chipSelectedText }}
                >
                  Category Tab (Hair)
                </span>
                <a
                  href="#"
                  className="text-sm font-medium inline-flex items-center gap-1"
                  style={{ color: preview.link }}
                  onClick={(e) => e.preventDefault()}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Sample link
                </a>
                <span className="text-xs font-medium flex items-center gap-1.5" style={{ color: preview.loader }}>
                  <span className="h-3.5 w-3.5 border-2 border-current border-t-transparent rounded-full animate-spin inline-block" />
                  Loader
                </span>
              </div>
            </div>

            {/* Hero Banner Gradient Preview */}
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Hero & Header Gradient (Web)</p>
              <div
                className="h-10 rounded-lg flex items-center px-4 text-xs font-bold text-white shadow-inner"
                style={{
                  background: `linear-gradient(to right, ${preview.primary}, ${preview.primaryDark})`,
                }}
              >
                Welcome Banner Gradient ({preview.primary} → {preview.primaryDark})
              </div>
            </div>

            {/* Card Accent */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 flex items-stretch gap-3">
              <div className="w-1.5 rounded-full shrink-0" style={{ background: preview.appointmentAccent }} />
              <div className="text-sm">
                <div className="font-semibold text-slate-900">Appointment card</div>
                <div className="text-xs text-slate-500">Left accent line = appointmentAccent</div>
              </div>
            </div>

            {/* Mobile Bottom Tabs */}
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Bottom Navigation Bar (Mobile App)</p>
              <div
                className="rounded-xl border border-slate-200 px-4 py-3 flex justify-around text-xs font-medium"
                style={{ background: preview.tabBarBackground }}
              >
                <span style={{ color: preview.tabActive }}>Home</span>
                <span style={{ color: preview.tabInactiveMain }}>Book</span>
                <span style={{ color: preview.tabInactive }}>Favourites</span>
              </div>
            </div>

            {/* Sticky Booking Cart (Mobile & Web) */}
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Sticky Booking Cart & Bottom Bar (Mobile App & Web)</p>
              <div
                className="rounded-xl px-4 py-3 flex items-center justify-between text-xs shadow-sm border"
                style={{
                  backgroundColor: preview.cartBackground || '#F5F3FF',
                  borderColor: preview.cartBorder || '#EDE9FE',
                }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs"
                    style={{ backgroundColor: preview.primary, color: preview.onPrimary || '#FFFFFF' }}
                  >
                    2
                  </span>
                  <span className="font-bold text-slate-900">2 Services • $ 4,200.00</span>
                </div>
                <button
                  type="button"
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs"
                  style={{ backgroundColor: preview.primary, color: preview.onPrimary || '#FFFFFF' }}
                >
                  Continue →
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pb-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleUseDefault()}
            disabled={saving}
            className="rounded-lg border-[var(--admin-border)]"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Use Default (Glam Appoint purple)
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => openSaveModal(false)}
            disabled={saving}
            className="rounded-lg border-[var(--admin-border)]"
          >
            <BookmarkPlus className="h-4 w-4 mr-2 text-[var(--admin-blue)]" />
            Save as New Theme Template
          </Button>
          <Button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
          >
            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
            Save & Publish Live
          </Button>
        </div>

        {/* Save Theme Modal */}
        <Dialog open={saveModalOpen} onOpenChange={setSaveModalOpen}>
          <DialogContent className="sm:max-w-[480px] p-0 gap-0 overflow-hidden rounded-2xl border border-[var(--admin-border)] shadow-2xl bg-white">
            <div className="px-6 pt-6 pb-4 bg-gradient-to-b from-[var(--admin-blue-soft)]/60 to-white border-b border-[var(--admin-border)]">
              <div className="flex items-start gap-3.5">
                <div className="h-10 w-10 rounded-xl bg-[var(--admin-blue)] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[var(--admin-blue)]/20 ring-4 ring-[var(--admin-blue-soft)]">
                  <BookmarkPlus className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <DialogTitle className="text-base font-bold text-slate-900 tracking-tight">
                    Save Theme Design
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500 leading-normal">
                    Give this custom color scheme a memorable name to reuse, preview, or publish anytime.
                  </DialogDescription>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreatePreset();
              }}
            >
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="theme-name" className="text-xs font-semibold text-slate-700">
                      Theme Name
                    </Label>
                    <span className="text-[10px] text-slate-400 font-medium">Unique name</span>
                  </div>
                  <Input
                    id="theme-name"
                    placeholder="e.g. Royal Emerald Luxe, Summer Gold"
                    value={newThemeName}
                    onChange={(e) => setNewThemeName(e.target.value)}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreatePreset();
                      }
                    }}
                    className="h-10 px-3.5 text-sm font-medium rounded-xl border-slate-200 bg-white hover:border-slate-300 focus:border-[var(--admin-blue)] focus:ring-4 focus:ring-[var(--admin-blue)]/10 transition-all shadow-2xs"
                  />
                </div>

                {/* Colors preview card */}
                <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-wider uppercase text-slate-500">
                      Color Palette Preview
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-200/80 text-slate-700 font-semibold shadow-2xs">
                      {draftColors.primary}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    <div className="rounded-lg bg-white border border-slate-200/80 p-1.5 text-center shadow-2xs">
                      <div className="h-6 w-full rounded-md border border-black/5 mb-1.5" style={{ backgroundColor: draftColors.primary }} />
                      <span className="text-[10px] font-bold text-slate-800 block truncate">Primary</span>
                      <span className="text-[8px] font-mono text-slate-400 uppercase block truncate">{draftColors.primary}</span>
                    </div>
                    <div className="rounded-lg bg-white border border-slate-200/80 p-1.5 text-center shadow-2xs">
                      <div className="h-6 w-full rounded-md border border-black/5 mb-1.5" style={{ backgroundColor: draftColors.primaryDark }} />
                      <span className="text-[10px] font-bold text-slate-800 block truncate">Dark</span>
                      <span className="text-[8px] font-mono text-slate-400 uppercase block truncate">{draftColors.primaryDark}</span>
                    </div>
                    <div className="rounded-lg bg-white border border-slate-200/80 p-1.5 text-center shadow-2xs">
                      <div className="h-6 w-full rounded-md border border-black/5 mb-1.5" style={{ backgroundColor: draftColors.primarySoft }} />
                      <span className="text-[10px] font-bold text-slate-800 block truncate">Soft</span>
                      <span className="text-[8px] font-mono text-slate-400 uppercase block truncate">{draftColors.primarySoft}</span>
                    </div>
                    <div className="rounded-lg bg-white border border-slate-200/80 p-1.5 text-center shadow-2xs">
                      <div className="h-6 w-full rounded-md border border-black/5 mb-1.5" style={{ backgroundColor: draftColors.cartBackground || '#F5F3FF' }} />
                      <span className="text-[10px] font-bold text-slate-800 block truncate">Cart</span>
                      <span className="text-[8px] font-mono text-slate-400 uppercase block truncate">{draftColors.cartBackground || '#F5F3FF'}</span>
                    </div>
                    <div className="rounded-lg bg-white border border-slate-200/80 p-1.5 text-center shadow-2xs">
                      <div className="h-6 w-full rounded-md border border-black/5 mb-1.5" style={{ backgroundColor: draftColors.focusBorder }} />
                      <span className="text-[10px] font-bold text-slate-800 block truncate">Border</span>
                      <span className="text-[8px] font-mono text-slate-400 uppercase block truncate">{draftColors.focusBorder}</span>
                    </div>
                  </div>

                  {/* Rendered Live UI Mini Chip */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 text-xs">
                    <span className="text-[11px] text-slate-500 font-medium">Live button appearance:</span>
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-bold shadow-xs transition-all"
                      style={{
                        backgroundColor: draftColors.primary,
                        color: draftColors.onPrimary || '#FFFFFF',
                      }}
                    >
                      <span>Book Service</span>
                      <span className="text-[10px]">→</span>
                    </span>
                  </div>
                </div>

                {/* Publish live toggle card */}
                <div
                  onClick={() => setAlsoPublish(!alsoPublish)}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all select-none ${
                    alsoPublish
                      ? 'border-[var(--admin-blue)]/40 bg-[var(--admin-blue-soft)]/60 ring-1 ring-[var(--admin-blue)]/20'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <Checkbox
                    id="also-publish"
                    checked={alsoPublish}
                    onCheckedChange={(checked) => setAlsoPublish(!!checked)}
                    className="mt-0.5"
                  />
                  <div className="flex-1 text-xs">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Globe className={`h-3.5 w-3.5 ${alsoPublish ? 'text-[var(--admin-blue)]' : 'text-slate-400'}`} />
                      Publish live to entire system immediately
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-normal">
                      Instantly activates this theme across the customer website and mobile app upon saving.
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSaveModalOpen(false)}
                  className="h-9 px-4 rounded-lg font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingCustomPreset}
                  className="h-9 px-4 rounded-lg font-semibold bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white shadow-sm shadow-[var(--admin-blue)]/15 active:scale-[0.98] transition-all flex items-center gap-1.5"
                >
                  {savingCustomPreset ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      {alsoPublish ? 'Save & Publish Live' : 'Save Theme Design'}
                    </>
                  )}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Edit / Rename Theme Modal */}
        <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
          <DialogContent className="sm:max-w-[480px] p-0 gap-0 overflow-hidden rounded-2xl border border-[var(--admin-border)] shadow-2xl bg-white">
            <div className="px-6 pt-6 pb-4 bg-gradient-to-b from-[var(--admin-blue-soft)]/60 to-white border-b border-[var(--admin-border)]">
              <div className="flex items-start gap-3.5">
                <div className="h-10 w-10 rounded-xl bg-[var(--admin-blue)] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[var(--admin-blue)]/20 ring-4 ring-[var(--admin-blue-soft)]">
                  <Edit3 className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <DialogTitle className="text-base font-bold text-slate-900 tracking-tight">
                    Edit Theme Design
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500 leading-normal">
                    Update the name or sync this theme with the latest colors modified in the editor.
                  </DialogDescription>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleUpdatePreset();
              }}
            >
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="edit-theme-name" className="text-xs font-semibold text-slate-700">
                      Theme Name
                    </Label>
                    <span className="text-[10px] text-slate-400 font-medium">Template title</span>
                  </div>
                  <Input
                    id="edit-theme-name"
                    value={editThemeName}
                    onChange={(e) => setEditThemeName(e.target.value)}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleUpdatePreset();
                      }
                    }}
                    className="h-10 px-3.5 text-sm font-medium rounded-xl border-slate-200 bg-white hover:border-slate-300 focus:border-[var(--admin-blue)] focus:ring-4 focus:ring-[var(--admin-blue)]/10 transition-all shadow-2xs"
                  />
                </div>

                <div
                  onClick={() => setOverwriteWithCurrentColors(!overwriteWithCurrentColors)}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all select-none ${
                    overwriteWithCurrentColors
                      ? 'border-[var(--admin-blue)]/40 bg-[var(--admin-blue-soft)]/60 ring-1 ring-[var(--admin-blue)]/20'
                      : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <Checkbox
                    id="overwrite-colors"
                    checked={overwriteWithCurrentColors}
                    onCheckedChange={(checked) => setOverwriteWithCurrentColors(!!checked)}
                    className="mt-0.5"
                  />
                  <div className="flex-1 text-xs">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className={`h-3.5 w-3.5 ${overwriteWithCurrentColors ? 'text-[var(--admin-blue)]' : 'text-slate-400'}`} />
                      Update theme with current colors from editor
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-normal flex items-center gap-1.5">
                      Overwrites this theme&apos;s palette with primary{' '}
                      <span className="w-3 h-3 rounded-full border border-black/10 inline-flex align-middle" style={{ backgroundColor: draftColors.primary }} />
                      <span className="font-mono font-semibold text-slate-700">{draftColors.primary}</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditModalOpen(false)}
                  className="h-9 px-4 rounded-lg font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={updatingPreset}
                  className="h-9 px-4 rounded-lg font-semibold bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white shadow-sm shadow-[var(--admin-blue)]/15 active:scale-[0.98] transition-all flex items-center gap-1.5"
                >
                  {updatingPreset ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Updating…
                    </>
                  ) : (
                    'Save Changes'
                  )}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
}
