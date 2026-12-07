import React, { useRef, useState } from 'react';
import { RotateCcw, Upload, Download, Save } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { THEME_PRESETS } from '../../core/theme/themeEngine.js';
import { BookingButton, BookingInput, EmptyState } from '../../shared/components/Primitives.jsx';

const FONT_OPTIONS = [
  { label: 'DM Sans + Plus Jakarta Sans', body: '"DM Sans", system-ui, sans-serif', heading: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { label: 'Plus Jakarta Sans', body: '"Plus Jakarta Sans", system-ui, sans-serif', heading: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { label: 'Manrope', body: '"Manrope", system-ui, sans-serif', heading: '"Manrope", system-ui, sans-serif' },
  { label: 'System UI / Inter', body: 'Inter, system-ui, sans-serif', heading: 'Inter, system-ui, sans-serif' },
];

export function ThemeCustomizer() {
  const { theme, updateRuntimeTheme, resetRuntimeTheme, isFeatureEnabled, notify } = useBookingContext();
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);

  if (!isFeatureEnabled('themeCustomizer')) {
    return <EmptyState title="Theme Customizer Disabled" description="Enable themeCustomizer in booking.config.json to customize the visual theme." />;
  }

  const locked = new Set(theme.lockedProperties || []);
  const isLocked = (path) => locked.has(path);

  const handleColor = (key, value) => {
    if (isLocked(`colors.${key}`)) return;
    updateRuntimeTheme({ colors: { [key]: value } }, false);
  };

  const applyPreset = (preset) => {
    updateRuntimeTheme({
      name: preset.id,
      mode: preset.mode,
      colors: preset.colors,
      typography: preset.typography,
      radius: preset.radius,
    }, false);
    notify(`Applied "${preset.name}" preset (click Save Theme to persist)`, 'info');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateRuntimeTheme(theme, true);
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'booking.theme.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await updateRuntimeTheme(parsed, false);
      notify('Theme JSON imported', 'success');
    } catch {
      notify('Invalid theme JSON file', 'error');
    }
  };

  const colorKeys = [
    ['primary', 'Primary'],
    ['primaryHover', 'Primary Hover'],
    ['secondary', 'Secondary'],
    ['accent', 'Accent'],
    ['background', 'Background'],
    ['surface', 'Surface'],
    ['surfaceMuted', 'Surface Muted'],
    ['text', 'Text'],
    ['textSecondary', 'Text Secondary'],
    ['border', 'Border'],
    ['success', 'Success'],
    ['warning', 'Warning'],
    ['danger', 'Danger'],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Theme & Branding Customizer</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Changes apply immediately via scoped CSS variables without modifying component source code.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportJson} />
          <BookingButton variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload className="w-4 h-4" />
            <span>Import JSON</span>
          </BookingButton>
          <BookingButton variant="secondary" onClick={handleExportJson}>
            <Download className="w-4 h-4" />
            <span>Export JSON</span>
          </BookingButton>
          <BookingButton variant="secondary" onClick={resetRuntimeTheme}>
            <RotateCcw className="w-4 h-4" />
            <span>Reset</span>
          </BookingButton>
          <BookingButton loading={saving} onClick={handleSave}>
            <Save className="w-4 h-4" />
            <span>Save Theme</span>
          </BookingButton>
        </div>
      </div>

      {/* Theme Presets */}
      <div className="booking-card p-5 space-y-3">
        <h3 className="text-sm font-semibold">Theme Presets</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {THEME_PRESETS.map((preset) => {
            const active = theme.name === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="p-3 border text-left transition-all"
                style={{
                  borderColor: active ? 'var(--booking-primary)' : 'var(--booking-border)',
                  backgroundColor: preset.colors.surface,
                  color: preset.colors.text,
                  borderRadius: 'var(--booking-button-radius)',
                }}
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="w-3.5 h-3.5 rounded-full border" style={{ backgroundColor: preset.colors.primary }} />
                  <span className="w-3.5 h-3.5 rounded-full border" style={{ backgroundColor: preset.colors.background }} />
                </div>
                <div className="text-xs font-semibold truncate">{preset.name}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Colors */}
        <div className="booking-card p-5 space-y-4">
          <h3 className="text-sm font-semibold">Color Palette</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {colorKeys.map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 p-2 border" style={{ borderColor: 'var(--booking-border)', borderRadius: 'var(--booking-input-radius)' }}>
                <span className="text-xs font-medium">{label}</span>
                <div className="flex items-center gap-2">
                  <span className="booking-mono text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {theme.colors?.[key]}
                  </span>
                  <input
                    type="color"
                    disabled={isLocked(`colors.${key}`)}
                    value={theme.colors?.[key] || '#4F46E5'}
                    onChange={(e) => handleColor(key, e.target.value)}
                    className="w-7 h-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Typography, Radius, Layout & Branding */}
        <div className="booking-card p-5 space-y-4">
          <h3 className="text-sm font-semibold">Typography, Geometry & Branding</h3>
          <BookingInput
            id="brand-name"
            label="Business Name"
            value={theme.branding?.businessName || ''}
            onChange={(e) => updateRuntimeTheme({ branding: { businessName: e.target.value } }, false)}
          />
          <BookingInput
            id="brand-logo"
            label="Logo URL (optional)"
            placeholder="https://example.com/logo.svg"
            value={theme.branding?.logoUrl || ''}
            onChange={(e) => updateRuntimeTheme({ branding: { logoUrl: e.target.value } }, false)}
          />
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="thm-font" className="text-xs font-medium">Font Family</label>
              <select
                id="thm-font"
                value={theme.typography?.fontFamily || FONT_OPTIONS[0].body}
                onChange={(e) => {
                  const opt = FONT_OPTIONS.find((f) => f.body === e.target.value) || FONT_OPTIONS[0];
                  updateRuntimeTheme({ typography: { fontFamily: opt.body, headingFontFamily: opt.heading } }, false);
                }}
                className="booking-input px-3 py-2 text-xs"
              >
                {FONT_OPTIONS.map((f) => <option key={f.label} value={f.body}>{f.label}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="thm-radius" className="text-xs font-medium">Corner Radius Scale</label>
              <select
                id="thm-radius"
                value={theme.radius?.card || '12px'}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  updateRuntimeTheme({
                    radius: {
                      card: `${val}px`,
                      button: `${Math.max(4, val - 4)}px`,
                      input: `${Math.max(4, val - 4)}px`,
                      modal: `${val + 2}px`,
                    },
                  }, false);
                }}
                className="booking-input px-3 py-2 text-xs"
              >
                <option value="4px">Sharp (4px)</option>
                <option value="8px">Compact (8px)</option>
                <option value="12px">Balanced (12px)</option>
                <option value="16px">Soft (16px)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="thm-density" className="text-xs font-medium">Table & Row Density</label>
              <select
                id="thm-density"
                value={theme.layout?.density || 'comfortable'}
                onChange={(e) => {
                  const dense = e.target.value === 'compact';
                  updateRuntimeTheme({
                    layout: { density: e.target.value },
                    components: { table: { rowHeight: dense ? '38px' : '48px' } },
                  }, false);
                }}
                className="booking-input px-3 py-2 text-xs"
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="thm-sidebar" className="text-xs font-medium">Sidebar Width</label>
              <select
                id="thm-sidebar"
                value={theme.layout?.sidebarWidth || '250px'}
                onChange={(e) => updateRuntimeTheme({ layout: { sidebarWidth: e.target.value } }, false)}
                className="booking-input px-3 py-2 text-xs"
              >
                <option value="220px">Narrow (220px)</option>
                <option value="250px">Standard (250px)</option>
                <option value="280px">Wide (280px)</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
