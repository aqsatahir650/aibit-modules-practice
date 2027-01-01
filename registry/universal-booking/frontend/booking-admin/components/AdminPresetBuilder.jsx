'use client';

import React, { useRef, useState } from 'react';
import { Archive, Copy, Download, Edit3, Plus, Upload } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';

const EMPTY_PRESET_FORM = {
  presetKey: '',
  name: '',
  description: '',
  basePresetKey: '',
  catalogInitMode: 'clone_base', // empty | clone_base | custom_starter
  status: 'active',
  bookingSingular: 'Appointment',
  bookingPlural: 'Appointments',
  serviceSingular: 'Service',
  servicePlural: 'Services',
  staffSingular: 'Specialist',
  staffPlural: 'Specialists',
  resourceSingular: 'Station',
  resourcePlural: 'Stations',
  staffBased: true,
  resourceBased: true,
  overnight: false,
  walkIn: false,
  groupCapacity: false,
  packageCredits: true,
};

export function AdminPresetBuilder({ adminApi, presets = [], activePresetKey, notify, onReload, onRefreshConfig }) {
  const [form, setForm] = useState(EMPTY_PRESET_FORM);
  const [showBuilder, setShowBuilder] = useState(false);
  const [resetFeaturesOnApply, setResetFeaturesOnApply] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [applyTarget, setApplyTarget] = useState(null);
  const fileRef = useRef(null);

  const builtInPresets = presets.filter((p) => !p.isCustom);

  const cloneIntoBuilder = (source) => {
    const t = source.terminology || {};
    const bm = source.bookingModels || {};
    setForm({
      presetKey: `${source.presetKey || source.key}-custom`,
      name: `${source.name} (Custom)`,
      description: source.description || '',
      basePresetKey: source.isCustom ? source.basePresetKey || '' : source.presetKey || '',
      catalogInitMode: source.isCustom ? source.catalogInitMode || 'empty' : 'clone_base',
      status: 'draft',
      bookingSingular: t.bookingSingular || 'Appointment',
      bookingPlural: t.bookingPlural || 'Appointments',
      serviceSingular: t.serviceSingular || 'Service',
      servicePlural: t.servicePlural || 'Services',
      staffSingular: t.staffSingular || 'Specialist',
      staffPlural: t.staffPlural || 'Specialists',
      resourceSingular: t.resourceSingular || 'Station',
      resourcePlural: t.resourcePlural || 'Stations',
      staffBased: bm.staffBased !== false,
      resourceBased: bm.resourceBased !== false,
      overnight: Boolean(bm.overnight),
      walkIn: Boolean(bm.walkIn),
      groupCapacity: Boolean(bm.groupCapacity),
      packageCredits: bm.packageCredits !== false,
    });
    setShowBuilder(true);
  };

  const editPreset = (source) => {
    const t = source.terminology || {};
    const bm = source.bookingModels || {};
    setForm({
      presetKey: source.presetKey || source.key,
      name: source.name || '',
      description: source.description || '',
      basePresetKey: source.basePresetKey || '',
      catalogInitMode: source.catalogInitMode || 'empty',
      status: source.status || 'active',
      bookingSingular: t.bookingSingular || 'Appointment',
      bookingPlural: t.bookingPlural || 'Appointments',
      serviceSingular: t.serviceSingular || 'Service',
      servicePlural: t.servicePlural || 'Services',
      staffSingular: t.staffSingular || 'Specialist',
      staffPlural: t.staffPlural || 'Specialists',
      resourceSingular: t.resourceSingular || 'Station',
      resourcePlural: t.resourcePlural || 'Stations',
      staffBased: bm.staffBased !== false,
      resourceBased: bm.resourceBased !== false,
      overnight: Boolean(bm.overnight),
      walkIn: Boolean(bm.walkIn),
      groupCapacity: Boolean(bm.groupCapacity),
      packageCredits: bm.packageCredits !== false,
    });
    setShowBuilder(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      await adminApi.saveCustomPreset({
        presetKey: form.presetKey.trim().toLowerCase().replace(/\s+/g, '-'),
        name: form.name.trim(),
        description: form.description.trim(),
        basePresetKey: form.basePresetKey || null,
        catalogInitMode: form.catalogInitMode,
        status: form.status,
        terminology: {
          bookingSingular: form.bookingSingular.trim() || 'Booking',
          bookingPlural: form.bookingPlural.trim() || 'Bookings',
          serviceSingular: form.serviceSingular.trim() || 'Service',
          servicePlural: form.servicePlural.trim() || 'Services',
          staffSingular: form.staffSingular.trim() || 'Staff',
          staffPlural: form.staffPlural.trim() || 'Staff',
          resourceSingular: form.resourceSingular.trim() || 'Resource',
          resourcePlural: form.resourcePlural.trim() || 'Resources',
        },
        bookingModels: {
          staffBased: Boolean(form.staffBased),
          resourceBased: Boolean(form.resourceBased),
          overnight: Boolean(form.overnight),
          walkIn: Boolean(form.walkIn),
          groupCapacity: Boolean(form.groupCapacity),
          packageCredits: Boolean(form.packageCredits),
        },
      });
      notify(`Custom preset "${form.name}" saved as ${form.status}.`, 'success');
      setShowBuilder(false);
      setForm(EMPTY_PRESET_FORM);
      await onReload();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleExport = async (presetKey) => {
    try {
      const data = await adminApi.exportCustomPreset(presetKey);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `preset-${presetKey}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported ${presetKey}.json.`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const preset = parsed.preset || parsed;
      if (!preset.presetKey || !preset.name) throw new Error('Invalid preset JSON: presetKey and name are required.');
      await adminApi.saveCustomPreset({ ...preset, status: preset.status || 'draft' });
      notify(`Imported preset "${preset.name}".`, 'success');
      await onReload();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className={common.sectionHeader}>
        <div>
          <h2 className={common.title}>Industry Presets & Custom Templates</h2>
          <p className={common.subtitle}>
            Switch industry configurations, clone built-in presets, or build custom templates. Saved custom branding is preserved when switching presets.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={handleImport} />
          <button type="button" className={common.btnSecondary} onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Import JSON
          </button>
          <button type="button" className={common.btnPrimary} onClick={() => { setForm(EMPTY_PRESET_FORM); setShowBuilder(true); }}>
            <Plus size={14} /> Create Custom Preset
          </button>
        </div>
      </div>

      {showBuilder && (
        <form className={common.card} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleSave}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>Custom Preset Builder</h3>
            <button type="button" className={common.btnGhost} onClick={() => setShowBuilder(false)}>Cancel</button>
          </div>
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Preset Key <span className={common.requiredMark}>*</span></label>
              <input className={common.input} placeholder="e.g. pet-grooming" value={form.presetKey} onChange={(e) => setForm((p) => ({ ...p, presetKey: e.target.value }))} required />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Display Name <span className={common.requiredMark}>*</span></label>
              <input className={common.input} placeholder="e.g. Pet Grooming" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Status</label>
              <select className={common.select} value={form.status} onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Base Built-In Preset</label>
              <select className={common.select} value={form.basePresetKey} onChange={(e) => setForm((p) => ({ ...p, basePresetKey: e.target.value }))}>
                <option value="">None (from scratch)</option>
                {builtInPresets.map((bp) => <option key={bp.presetKey} value={bp.presetKey}>{bp.name}</option>)}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Catalog Initialization Mode</label>
              <select className={common.select} value={form.catalogInitMode} onChange={(e) => setForm((p) => ({ ...p, catalogInitMode: e.target.value }))}>
                <option value="clone_base">Clone base preset catalog (if selected)</option>
                <option value="empty">Start empty (admin creates services)</option>
                <option value="custom_starter">Custom starter catalog (JSON import)</option>
              </select>
            </div>
          </div>

          <div className={common.fieldGroup}>
            <label className={common.label}>Description</label>
            <input className={common.input} value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          </div>

          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Booking Term (Plural)</label>
              <input className={common.input} value={form.bookingPlural} onChange={(e) => setForm((p) => ({ ...p, bookingPlural: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Offering Term (Plural)</label>
              <input className={common.input} value={form.servicePlural} onChange={(e) => setForm((p) => ({ ...p, servicePlural: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Professional Term (Plural)</label>
              <input className={common.input} value={form.staffPlural} onChange={(e) => setForm((p) => ({ ...p, staffPlural: e.target.value }))} />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Resource Term (Plural)</label>
              <input className={common.input} value={form.resourcePlural} onChange={(e) => setForm((p) => ({ ...p, resourcePlural: e.target.value }))} />
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: '0.8125rem' }}>
            {[
              ['staffBased', 'Staff-based'],
              ['resourceBased', 'Resource / Station-based'],
              ['overnight', 'Overnight / Date-range'],
              ['walkIn', 'Walk-In / POS'],
              ['groupCapacity', 'Group Classes / Capacity'],
              ['packageCredits', 'Packages & Credits'],
            ].map(([key, label]) => (
              <label key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.checked }))} />
                {label}
              </label>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className={common.btnPrimary}>Save Custom Preset</button>
          </div>
        </form>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>Available Presets ({presets.length})</h3>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.8125rem', color: 'var(--ub-text-muted)', cursor: 'pointer' }}>
          <input type="checkbox" checked={resetFeaturesOnApply} onChange={(e) => setResetFeaturesOnApply(e.target.checked)} />
          Reset custom feature overrides to preset defaults
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: 14 }}>
        {presets.map((pr) => {
          const pKey = pr.presetKey || pr.key;
          const isActive = activePresetKey === pKey;
          const isArchived = pr.status === 'archived';
          return (
            <div
              key={pKey}
              className={common.card}
              style={{
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                opacity: isArchived ? 0.65 : 1,
                borderColor: isActive ? 'var(--ub-accent)' : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 600 }}>{pr.name}</span>
                <span style={{ fontSize: '0.72rem', fontWeight: 600, color: isActive ? 'var(--ub-accent)' : 'var(--ub-text-muted)' }}>
                  {isActive ? 'Active' : pr.status === 'draft' ? 'Draft' : isArchived ? 'Archived' : ''}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                {pr.description || pr.terminology?.servicePlural || 'Configurable booking preset.'}
              </p>
              <div className={common.metaLine}>
                <span className={common.mono}>{pKey}</span>
                {pr.isCustom && <span>· Custom</span>}
                {pr.catalogInitMode && pr.isCustom && <span>· {pr.catalogInitMode}</span>}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                {!isArchived && (
                  <button
                    type="button"
                    className={isActive ? common.btnPrimary : common.btnSecondary}
                    style={{ flex: '1 1 auto', fontSize: '0.8rem' }}
                    onClick={() => setApplyTarget(pr)}
                  >
                    {isActive ? 'Re-Sync' : 'Apply'}
                  </button>
                )}
                <button type="button" className={common.btnGhost} title="Clone" onClick={() => cloneIntoBuilder(pr)}>
                  <Copy size={14} />
                </button>
                {pr.isCustom && (
                  <button type="button" className={common.btnGhost} title="Edit" onClick={() => editPreset(pr)}>
                    <Edit3 size={14} />
                  </button>
                )}
                <button type="button" className={common.btnGhost} title="Export JSON" onClick={() => handleExport(pKey)}>
                  <Download size={14} />
                </button>
                {pr.isCustom && !isActive && !isArchived && (
                  <button type="button" className={common.btnGhost} title="Archive" onClick={() => setArchiveTarget(pr)}>
                    <Archive size={14} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(applyTarget)}
        tone="warning"
        title={`Apply preset "${applyTarget?.name}"?`}
        message={
          resetFeaturesOnApply
            ? 'This switches terminology, workflows, and resets custom feature overrides to preset defaults. Saved custom branding and existing bookings remain intact.'
            : 'This switches terminology and workflows while preserving existing bookings, custom feature overrides, and saved custom branding.'
        }
        confirmLabel="Apply Preset"
        onCancel={() => setApplyTarget(null)}
        onConfirm={async () => {
          const pr = applyTarget;
          setApplyTarget(null);
          try {
            const pKey = pr.presetKey || pr.key;
            const res = await adminApi.applyPreset(pKey, { resetFeatures: resetFeaturesOnApply });
            const clonedMsg = res?.seedResult?.clonedSvcs ? ` Cloned ${res.seedResult.clonedSvcs} starter service(s).` : '';
            notify(`Applied preset: ${pr.name}.${clonedMsg}`, 'success');
            await Promise.all([onReload(), onRefreshConfig?.()]);
          } catch (err) {
            notify(err.message, 'error');
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        destructive
        title={`Archive custom preset "${archiveTarget?.name}"?`}
        message="Archived presets remain readable for history but can no longer be applied to tenants."
        confirmLabel="Archive"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={async () => {
          const pr = archiveTarget;
          setArchiveTarget(null);
          try {
            await adminApi.archiveCustomPreset(pr.presetKey || pr.key);
            notify(`Archived preset "${pr.name}".`, 'success');
            await onReload();
          } catch (err) {
            notify(err.message, 'error');
          }
        }}
      />
    </div>
  );
}
