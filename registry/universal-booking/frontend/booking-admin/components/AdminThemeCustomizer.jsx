'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, History, Monitor, RotateCcw, Smartphone, Upload } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';

function hexToLum(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return 0;
  const toLin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * toLin(parseInt(h.slice(0, 2), 16)) +
    0.7152 * toLin(parseInt(h.slice(2, 4), 16)) +
    0.0722 * toLin(parseInt(h.slice(4, 6), 16))
  );
}

function getContrast(a, b) {
  const l1 = hexToLum(a);
  const l2 = hexToLum(b);
  return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
}

const FONT_OPTIONS = [
  'Inter, system-ui, sans-serif',
  "'Plus Jakarta Sans', system-ui, sans-serif",
  "'DM Sans', system-ui, sans-serif",
  'Georgia, serif',
  'system-ui, -apple-system, sans-serif',
  "'IBM Plex Sans', system-ui, sans-serif",
];

export function AdminThemeCustomizer({
  adminApi,
  branches = [],
  notify,
  onRefreshConfig,
  isSuperAdmin = true,
  defaultBranchId = '',
  themeLocked = false,
}) {
  const [themes, setThemes] = useState([]);
  const [predefined, setPredefined] = useState([]);
  const [defaults, setDefaults] = useState(null);
  const [scopes, setScopes] = useState(['global', 'customer_booking', 'customer_portal', 'admin', 'staff']);
  const [selectedScope, setSelectedScope] = useState('global');
  const [selectedBranchId, setSelectedBranchId] = useState(defaultBranchId ? String(defaultBranchId) : '');
  const [name, setName] = useState('Brand Theme');
  const [draft, setDraft] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const [savedDesigns, setSavedDesigns] = useState([]);
  const [designLabel, setDesignLabel] = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await adminApi.getThemes();
      setThemes(data.themes || []);
      setPredefined(data.predefined || []);
      setDefaults(data.defaults || null);
      if (Array.isArray(data.scopes)) setScopes(data.scopes);
      if (adminApi.getSettings) {
        const stg = await adminApi.getSettings().catch(() => null);
        const hqList = stg?.settings?.savedThemeDesigns?.value || stg?.settings?.savedThemeDesigns || [];
        const branchList = selectedBranchId
          ? stg?.branchSettings?.[String(selectedBranchId)]?.savedThemeDesigns?.value ||
            stg?.branchSettings?.[String(selectedBranchId)]?.savedThemeDesigns
          : null;
        const list = Array.isArray(branchList) ? branchList : hqList;
        setSavedDesigns(Array.isArray(list) ? list : []);
      }
      const match = (data.themes || []).find(
        (t) => t.scope === selectedScope && String(t.branch_id ?? '') === String(selectedBranchId)
      );
      const tokens = match?.tokens_json || data.defaults;
      setName(match?.name || 'Brand Theme');
      setDraft(JSON.parse(JSON.stringify(tokens)));
      setSavedSnapshot(JSON.parse(JSON.stringify(tokens)));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [adminApi, notify, selectedScope, selectedBranchId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isSuperAdmin && defaultBranchId && !selectedBranchId) {
      setSelectedBranchId(String(defaultBranchId));
    }
  }, [defaultBranchId, isSuperAdmin, selectedBranchId]);

  const activeRecord = useMemo(
    () => themes.find((t) => t.scope === selectedScope && String(t.branch_id ?? '') === String(selectedBranchId)) || null,
    [themes, selectedScope, selectedBranchId]
  );

  const contrastInfo = useMemo(() => {
    if (!draft?.colors) return null;
    const textSurface = getContrast(draft.colors.text, draft.colors.surface);
    const whiteAccent = getContrast('#ffffff', draft.colors.accent);
    return { textSurface, whiteAccent, passesAA: textSurface >= 4.5 };
  }, [draft]);

  const handleSave = async () => {
    setSaving(true);
    try {
      if (themeLocked && selectedBranchId) {
        notify('HQ has locked branch theme overrides.', 'error');
        return;
      }
      if (!isSuperAdmin && !selectedBranchId) {
        notify('Select your assigned location before publishing a theme override.', 'error');
        return;
      }
      await adminApi.saveTheme({
        scope: selectedScope,
        branchId: selectedBranchId ? Number(selectedBranchId) : null,
        name,
        tokens: draft,
        note: note || undefined,
      });
      notify('Theme published and version saved.', 'success');
      setNote('');
      await Promise.all([load(), onRefreshConfig?.()]);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify({ name, scope: selectedScope, tokens: draft }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `theme-${selectedScope}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = parsed.tokens || parsed;
      setDraft({ ...(defaults || {}), ...incoming });
      if (parsed.name) setName(parsed.name);
      notify('Theme imported into editor. Review preview and click Save & Publish.', 'info');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (!draft) {
    return <div className={common.card} style={{ padding: 20 }}>Loading theme configuration...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Branding & Theme Customization</h2>
          <p className={common.subtitle}>
            Configure validated design tokens per surface or branch. Stored independently from industry presets with full version history.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={handleImport} />
          <button type="button" className={common.btnSecondary} onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
          <button type="button" className={common.btnSecondary} onClick={handleExport}><Download size={14} /> Export</button>
          <button type="button" className={common.btnGhost} onClick={() => setDraft(JSON.parse(JSON.stringify(savedSnapshot)))}>Cancel Changes</button>
          <button type="button" className={common.btnGhost} onClick={() => defaults && setDraft(JSON.parse(JSON.stringify(defaults)))}>Reset Defaults</button>
          <button type="button" className={common.btnPrimary} onClick={handleSave} disabled={saving || (themeLocked && Boolean(selectedBranchId))}>
            <Check size={14} /> {saving ? 'Publishing...' : 'Save & Publish'}
          </button>
          {selectedBranchId && adminApi.resetTheme && (
            <button
              type="button"
              className={common.btnSecondary}
              onClick={async () => {
                try {
                  await adminApi.resetTheme({ scope: selectedScope, branchId: Number(selectedBranchId) });
                  notify('Branch theme reset to HQ default.', 'success');
                  await Promise.all([load(), onRefreshConfig?.()]);
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Reset to HQ Theme
            </button>
          )}
        </div>
      </div>

      <div className={common.card} style={{ padding: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <div className={common.fieldGroup} style={{ minWidth: 180 }}>
          <label className={common.label}>Scope</label>
          <select className={common.select} value={selectedScope} onChange={(e) => setSelectedScope(e.target.value)}>
            {scopes.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
        </div>
        <div className={common.fieldGroup} style={{ minWidth: 180 }}>
          <label className={common.label}>Branch Override</label>
          <select className={common.select} value={selectedBranchId} onChange={(e) => setSelectedBranchId(e.target.value)} disabled={!isSuperAdmin && branches.length <= 1}>
            {isSuperAdmin && <option value="">All Branches (Global)</option>}
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div className={common.fieldGroup} style={{ flex: '1 1 180px' }}>
          <label className={common.label}>Theme Name</label>
          <input className={common.input} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className={common.fieldGroup} style={{ flex: '1 1 180px' }}>
          <label className={common.label}>Version Note (Optional)</label>
          <input className={common.input} placeholder="e.g. Updated brand palette" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {predefined.map((pt) => (
          <button
            key={pt.id}
            type="button"
            className={common.btnSecondary}
            style={{ fontSize: '0.8rem' }}
            onClick={() => {
              setName(pt.name);
              setDraft(JSON.parse(JSON.stringify(pt.tokens)));
            }}
          >
            <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: pt.tokens.colors.accent, display: 'inline-block' }} />
            {pt.name}
          </button>
        ))}
        <button
          type="button"
          className={common.btnGhost}
          style={{ fontSize: '0.78rem' }}
          onClick={() => {
            if (!draft?.colors?.primary) return;
            setDraft((p) => ({
              ...p,
              colors: {
                ...p.colors,
                accent: p.colors.accent || p.colors.primary,
                secondary: p.colors.secondary === savedSnapshot?.colors?.secondary ? p.colors.primary : p.colors.secondary,
              },
            }));
            notify('Synced unset accent derivatives from primary color without overwriting manual edits.', 'info');
          }}
        >
          Sync from Primary
        </button>
      </div>

      {/* Saved Custom Theme Designs */}
      <div className={common.card} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: '0.9rem' }}>My Saved Theme Designs ({savedDesigns.length})</strong>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className={common.input}
              style={{ width: 200, minHeight: 32, padding: '4px 10px', fontSize: '0.8rem' }}
              placeholder="Design name..."
              value={designLabel}
              onChange={(e) => setDesignLabel(e.target.value)}
            />
            <button
              type="button"
              className={common.btnSecondary}
              style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
              onClick={async () => {
                if (!adminApi.saveSetting) return;
                const label = designLabel.trim() || `${name} Copy`;
                const entry = { id: `dsn_${Date.now()}`, name: label, savedAt: new Date().toISOString(), tokens: draft };
                const next = [entry, ...savedDesigns];
                try {
                  await adminApi.saveSetting({
                    key: 'savedThemeDesigns',
                    isPublic: false,
                    value: next,
                    ...(selectedBranchId ? { branchId: Number(selectedBranchId) } : {}),
                  });
                  setSavedDesigns(next);
                  setDesignLabel('');
                  notify(`Saved design "${label}".`, 'success');
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
            >
              Save Current Design
            </button>
          </div>
        </div>
        {savedDesigns.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {savedDesigns.map((d) => (
              <div key={d.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', border: '1px solid var(--ub-border)', borderRadius: 'var(--ub-radius-sm)', fontSize: '0.78rem' }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: d.tokens?.colors?.accent || '#0d9488' }} />
                <span>{d.name}</span>
                <button type="button" className={common.btnGhost} style={{ minHeight: 24, padding: '2px 6px', fontSize: '0.72rem' }} onClick={() => { setName(d.name); setDraft(JSON.parse(JSON.stringify(d.tokens))); }}>Load</button>
                <button
                  type="button"
                  className={common.btnGhost}
                  style={{ minHeight: 24, padding: '2px 6px', fontSize: '0.72rem', color: 'var(--ub-danger)' }}
                  onClick={async () => {
                    const next = savedDesigns.filter((x) => x.id !== d.id);
                    await adminApi.saveSetting({
                      key: 'savedThemeDesigns',
                      isPublic: false,
                      value: next,
                      ...(selectedBranchId ? { branchId: Number(selectedBranchId) } : {}),
                    });
                    setSavedDesigns(next);
                    notify(`Removed "${d.name}".`, 'info');
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1.15fr) minmax(280px, 1fr)', gap: 16, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className={common.card} style={{ padding: 16 }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Brand Identity & Assets</h3>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label}>Brand Name</label>
                <input className={common.input} value={draft.brandName || ''} onChange={(e) => setDraft((p) => ({ ...p, brandName: e.target.value }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Mode</label>
                <select className={common.select} value={draft.mode} onChange={(e) => setDraft((p) => ({ ...p, mode: e.target.value }))}>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="system">System</option>
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Logo URL (Light)</label>
                <input className={common.input} placeholder="https://... or /assets/..." value={draft.logoLightUrl || ''} onChange={(e) => setDraft((p) => ({ ...p, logoLightUrl: e.target.value }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Logo URL (Dark)</label>
                <input className={common.input} placeholder="https://... or /assets/..." value={draft.logoDarkUrl || ''} onChange={(e) => setDraft((p) => ({ ...p, logoDarkUrl: e.target.value }))} />
              </div>
            </div>
          </div>

          <div className={common.card} style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem' }}>Color Palette</h3>
              {contrastInfo && (
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: contrastInfo.passesAA ? 'var(--ub-success, #059669)' : 'var(--ub-danger, #dc2626)' }}>
                  Text/Surface {contrastInfo.textSurface}:1 ({contrastInfo.passesAA ? 'WCAG AA Pass' : 'Low Contrast'})
                </span>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
              {Object.entries(draft.colors || {}).map(([key, val]) => (
                <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="color"
                    value={val}
                    onChange={(e) => setDraft((p) => ({ ...p, colors: { ...p.colors, [key]: e.target.value } }))}
                  />
                  <div>
                    <div style={{ fontSize: '0.75rem', fontWeight: 600 }}>{key}</div>
                    <div className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-muted)' }}>{val}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={common.card} style={{ padding: 16 }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem' }}>Typography, Radii & Layout</h3>
            <div className={adminStyles.formGrid}>
              <div className={common.fieldGroup}>
                <label className={common.label}>Body Font</label>
                <select className={common.select} value={draft.typography.fontFamily} onChange={(e) => setDraft((p) => ({ ...p, typography: { ...p.typography, fontFamily: e.target.value } }))}>
                  {FONT_OPTIONS.map((f) => <option key={f} value={f}>{f.split(',')[0].replace(/'/g, '')}</option>)}
                </select>
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Button Radius (px)</label>
                <input type="number" min="0" max="28" className={common.input} value={draft.appearance.buttonRadiusPx} onChange={(e) => setDraft((p) => ({ ...p, appearance: { ...p.appearance, buttonRadiusPx: Number(e.target.value) } }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Card Radius (px)</label>
                <input type="number" min="0" max="28" className={common.input} value={draft.appearance.cardRadiusPx} onChange={(e) => setDraft((p) => ({ ...p, appearance: { ...p.appearance, cardRadiusPx: Number(e.target.value) } }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Input Radius (px)</label>
                <input type="number" min="0" max="24" className={common.input} value={draft.appearance.inputRadiusPx ?? 10} onChange={(e) => setDraft((p) => ({ ...p, appearance: { ...p.appearance, inputRadiusPx: Number(e.target.value) } }))} />
              </div>
              <div className={common.fieldGroup}>
                <label className={common.label}>Booking Layout</label>
                <select className={common.select} value={draft.layout.bookingLayout} onChange={(e) => setDraft((p) => ({ ...p, layout: { ...p.layout, bookingLayout: e.target.value } }))}>
                  <option value="cards">Cards</option>
                  <option value="split">Split Panel</option>
                  <option value="compact">Compact List</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className={common.card} style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong style={{ fontSize: '0.9rem' }}>Live Preview</strong>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className={previewDevice === 'desktop' ? common.btnPrimary : common.btnGhost} style={{ padding: '4px 8px' }} onClick={() => setPreviewDevice('desktop')}>
                  <Monitor size={14} />
                </button>
                <button type="button" className={previewDevice === 'mobile' ? common.btnPrimary : common.btnGhost} style={{ padding: '4px 8px' }} onClick={() => setPreviewDevice('mobile')}>
                  <Smartphone size={14} />
                </button>
              </div>
            </div>
            <div
              style={{
                maxWidth: previewDevice === 'mobile' ? 300 : '100%',
                margin: '0 auto',
                padding: 18,
                backgroundColor: draft.colors.background,
                color: draft.colors.text,
                fontFamily: draft.typography.fontFamily,
                borderRadius: `${draft.appearance.cardRadiusPx}px`,
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: draft.colors.border,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontWeight: draft.typography.headingWeight, fontSize: '1rem', color: draft.colors.primary }}>{draft.brandName || 'Brand'}</span>
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: JSON.stringify(draft) !== JSON.stringify(savedSnapshot) ? draft.colors.warning : draft.colors.success }}>
                  {JSON.stringify(draft) !== JSON.stringify(savedSnapshot) ? 'Draft Preview' : 'Published'}
                </span>
              </div>

              {/* Category / Filter Pills */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                <span style={{ backgroundColor: draft.colors.primary, color: draft.colors.surface, padding: '4px 10px', fontSize: '0.72rem', fontWeight: 600, borderRadius: `${draft.appearance.buttonRadiusPx}px` }}>
                  All
                </span>
                <span style={{ backgroundColor: draft.colors.surface, color: draft.colors.text, borderWidth: 1, borderStyle: 'solid', borderColor: draft.colors.border, padding: '4px 10px', fontSize: '0.72rem', borderRadius: `${draft.appearance.buttonRadiusPx}px` }}>
                  Featured
                </span>
                <span style={{ backgroundColor: draft.colors.surface, color: draft.colors.mutedText, borderWidth: 1, borderStyle: 'solid', borderColor: draft.colors.border, padding: '4px 10px', fontSize: '0.72rem', borderRadius: `${draft.appearance.buttonRadiusPx}px` }}>
                  Packages
                </span>
              </div>

              {/* Service Booking Card */}
              <div
                style={{
                  backgroundColor: draft.colors.surface,
                  padding: 14,
                  borderRadius: `${draft.appearance.cardRadiusPx}px`,
                  borderWidth: `${draft.appearance.borderWidthPx}px`,
                  borderStyle: 'solid',
                  borderColor: draft.colors.border,
                  marginBottom: 10,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 2 }}>Signature Session</div>
                <div style={{ fontSize: '0.78rem', color: draft.colors.mutedText, marginBottom: 10 }}>60 min · In-branch</div>
                {/* Slot Picker Preview */}
                <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.72rem', padding: '4px 8px', borderRadius: `${draft.appearance.inputRadiusPx ?? 8}px`, borderWidth: 1, borderStyle: 'solid', borderColor: draft.colors.border }}>09:30</span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '4px 8px', borderRadius: `${draft.appearance.inputRadiusPx ?? 8}px`, backgroundColor: draft.colors.accent, color: '#ffffff' }}>11:00</span>
                  <span style={{ fontSize: '0.72rem', padding: '4px 8px', borderRadius: `${draft.appearance.inputRadiusPx ?? 8}px`, borderWidth: 1, borderStyle: 'solid', borderColor: draft.colors.border }}>13:30</span>
                </div>
                {/* Focus Input Preview */}
                <div style={{ fontSize: '0.74rem', color: draft.colors.mutedText, padding: '6px 10px', marginBottom: 10, borderRadius: `${draft.appearance.inputRadiusPx ?? 8}px`, borderWidth: 1.5, borderStyle: 'solid', borderColor: draft.colors.accent, backgroundColor: draft.colors.surface }}>
                  Focused input border
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 700 }}>$85.00</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span style={{ borderWidth: 1, borderStyle: 'solid', borderColor: draft.colors.border, color: draft.colors.text, padding: '5px 10px', fontSize: '0.75rem', fontWeight: 600, borderRadius: `${draft.appearance.buttonRadiusPx}px` }}>
                      Details
                    </span>
                    <span style={{ backgroundColor: draft.colors.accent, color: '#ffffff', padding: '5px 12px', fontSize: '0.75rem', fontWeight: 600, borderRadius: `${draft.appearance.buttonRadiusPx}px` }}>
                      Book Now
                    </span>
                  </div>
                </div>
              </div>

              {/* Sticky Cart / Bottom Action Bar Preview */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  borderRadius: `${draft.appearance.cardRadiusPx}px`,
                  backgroundColor: draft.colors.primary,
                  color: '#ffffff',
                  fontSize: '0.76rem',
                }}
              >
                <span>1 item · $85.00</span>
                <span style={{ fontWeight: 700, textDecoration: 'underline' }}>Review Cart</span>
              </div>
            </div>
          </div>

          {activeRecord && (activeRecord.versions || []).length > 0 && (
            <div className={common.card} style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                <History size={15} /> Version History
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                {activeRecord.versions.map((ver) => (
                  <div key={ver.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', paddingBottom: 6, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--ub-border)' }}>
                    <div>
                      <strong>v{ver.version}</strong> · {ver.name}
                      {ver.note && <div style={{ color: 'var(--ub-text-muted)', fontSize: '0.72rem' }}>{ver.note}</div>}
                    </div>
                    {ver.version !== activeRecord.version && (
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ fontSize: '0.75rem' }}
                        onClick={async () => {
                          try {
                            await adminApi.rollbackTheme(activeRecord.id, ver.version);
                            notify(`Rolled back to version ${ver.version}.`, 'success');
                            await Promise.all([load(), onRefreshConfig?.()]);
                          } catch (err) {
                            notify(err.message, 'error');
                          }
                        }}
                      >
                        <RotateCcw size={12} /> Restore
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
