'use client';

import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Copy, Eye, Plus, Search, Trash2 } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatMoney } from '../../booking/utils/formatters.js';
import { ActionMenu } from '../../booking/components/ui/ActionMenu.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Drawer } from '../../booking/components/ui/Drawer.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';

const PACKAGE_TYPES = [
  { value: 'credit_bundle', label: 'Flexible Credit Bundle' },
  { value: 'single_offer', label: 'Single Service Offer' },
  { value: 'multi_bundle', label: 'Multi-Service Bundle' },
  { value: 'single_day', label: 'Single-Day Package' },
  { value: 'multi_day', label: 'Multi-Day / Visit Series' },
];

function createEmptyForm(services = []) {
  return {
    id: null,
    name: '',
    code: '',
    package_type: 'multi_bundle',
    priceMajor: '250.00',
    validity_days: '90',
    redemption_limit_per_visit: '',
    eligible_branches_json: [],
    is_active: true,
    items: [
      {
        service_id: services[0]?.id ? String(services[0].id) : '',
        day_number: 1,
        visit_label: 'Visit 1',
        quantity: 1,
        allocation_bps: 10000,
      },
    ],
  };
}

function hydratePackageForm(pkg) {
  let branchesList = [];
  if (Array.isArray(pkg.eligible_branches_json)) {
    branchesList = pkg.eligible_branches_json.map(Number).filter(Boolean);
  } else if (typeof pkg.eligible_branches_json === 'string') {
    try {
      const parsed = JSON.parse(pkg.eligible_branches_json);
      if (Array.isArray(parsed)) branchesList = parsed.map(Number).filter(Boolean);
    } catch {
      branchesList = [];
    }
  }
  const rawItems =
    (pkg.items && pkg.items.length > 0
      ? pkg.items
      : (pkg.services || []).map((s, idx) => ({
          service_id: s.service_id ?? s.id ?? s,
          day_number: 1,
          visit_label: `Visit ${idx + 1}`,
          quantity: 1,
          allocation_bps: 0,
        }))) || [];

  return {
    id: pkg.id,
    name: pkg.name || '',
    code: pkg.code || '',
    package_type: pkg.package_type || 'credit_bundle',
    priceMajor: (Number(pkg.price_minor || 0) / 100).toFixed(2),
    validity_days: pkg.validity_days != null ? String(pkg.validity_days) : '',
    redemption_limit_per_visit: pkg.redemption_limit_per_visit != null ? String(pkg.redemption_limit_per_visit) : '',
    eligible_branches_json: branchesList,
    is_active: pkg.is_active !== false && pkg.is_active !== 0 && pkg.status !== 'inactive' && pkg.status !== 'archived',
    items:
      rawItems.length > 0
        ? rawItems.map((it, idx) => ({
            service_id: String(it.service_id ?? ''),
            day_number: Number(it.day_number || 1),
            visit_label: it.visit_label || `Visit ${idx + 1}`,
            quantity: Number(it.quantity || 1),
            allocation_bps: Number(it.allocation_bps || 0),
          }))
        : [{ service_id: '', day_number: 1, visit_label: 'Visit 1', quantity: 1, allocation_bps: 10000 }],
  };
}

function getPackageStatus(pkg) {
  if (pkg.status === 'archived' || pkg.is_archived) return 'archived';
  if (pkg.status === 'inactive' || pkg.is_active === false || pkg.is_active === 0) return 'inactive';
  return 'active';
}

export function AdminPackagesManager({ adminApi, packages = [], services = [], branches = [], settingsData = null, showBranchColumn = false, notify, onReload }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | active | inactive | archived
  const [showArchived, setShowArchived] = useState(false);
  const [sectionView, setSectionView] = useState('packages'); // packages | campaigns
  const [displayMode, setDisplayMode] = useState('table'); // table | cards
  const [newCampaign, setNewCampaign] = useState({ title: '', subtitle: '', imageUrl: '', validFrom: '', validTo: '', active: true });
  const rawCampaigns = settingsData?.settings?.campaignBanners?.value || settingsData?.settings?.campaignBanners || [];
  const campaigns = Array.isArray(rawCampaigns) ? rawCampaigns : [];

  const saveCampaigns = async (nextList, message) => {
    try {
      await adminApi.saveSetting({ key: 'campaignBanners', isPublic: true, value: nextList });
      notify(message || 'Campaign banners updated.', 'success');
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to save campaign banner.', 'error');
    }
  };

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(() => createEmptyForm(services));
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // View Details Drawer state
  const [detailTarget, setDetailTarget] = useState(null);
  const [detailImpact, setDetailImpact] = useState(null);
  const [loadingImpact, setLoadingImpact] = useState(false);

  // Confirm Dialogs state
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteImpact, setDeleteImpact] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  const serviceById = useMemo(() => {
    const map = new Map();
    for (const s of services) map.set(Number(s.id), s);
    return map;
  }, [services]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return packages.filter((p) => {
      const st = getPackageStatus(p);
      if (!showArchived && statusFilter !== 'archived' && st === 'archived') return false;
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      return `${p.name || ''} ${p.code || ''} ${p.package_type || ''}`.toLowerCase().includes(q);
    });
  }, [packages, search, statusFilter, showArchived]);

  const totalAllocationBps = useMemo(
    () => form.items.reduce((sum, it) => sum + Number(it.allocation_bps || 0), 0),
    [form.items]
  );

  const openCreate = () => {
    setForm(createEmptyForm(services));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (pkg) => {
    setForm(hydratePackageForm(pkg));
    setFormError('');
    setModalOpen(true);
  };

  const openDetails = async (pkg) => {
    setDetailTarget(pkg);
    setDetailImpact(null);
    setLoadingImpact(true);
    try {
      const impact = await adminApi.getPackageImpact(pkg.id);
      setDetailImpact(impact);
    } catch {
      setDetailImpact(null);
    } finally {
      setLoadingImpact(false);
    }
  };

  const openDeleteConfirm = async (pkg) => {
    setDeleteTarget(pkg);
    setDeleteImpact(null);
    try {
      const impact = await adminApi.getPackageImpact(pkg.id);
      setDeleteImpact(impact);
    } catch {
      setDeleteImpact(null);
    }
  };

  const addItem = () => {
    setForm((p) => ({
      ...p,
      items: [
        ...p.items,
        {
          service_id: services[0]?.id ? String(services[0].id) : '',
          day_number: p.package_type === 'multi_day' ? p.items.length + 1 : 1,
          visit_label: `Visit ${p.items.length + 1}`,
          quantity: 1,
          allocation_bps: 0,
        },
      ],
    }));
  };

  const handleSave = async (e) => {
    e?.preventDefault?.();
    if (savingRef.current) return;

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Package name is required.');
      return;
    }
    const priceNum = Number(form.priceMajor);
    if (String(form.priceMajor).trim() === '' || !Number.isFinite(priceNum) || priceNum < 0) {
      setFormError('Bundle price must be zero or a positive amount.');
      return;
    }
    const validItems = form.items
      .filter((i) => i.service_id)
      .map((i, idx) => ({
        service_id: Number(i.service_id),
        day_number: Math.max(1, Number(i.day_number || 1)),
        visit_label: String(i.visit_label || '').trim() || `Visit ${idx + 1}`,
        quantity: Math.max(1, Number(i.quantity || 1)),
        allocation_bps: Math.max(0, Math.min(10000, Number(i.allocation_bps || 0))),
        sort_order: idx,
      }));
    if (validItems.length === 0) {
      setFormError('Add at least one included service.');
      return;
    }
    const allocSum = validItems.reduce((s, it) => s + it.allocation_bps, 0);
    if (allocSum > 10000) {
      setFormError(`Total revenue allocation weight (${(allocSum / 100).toFixed(1)}%) cannot exceed 100%.`);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        id: form.id ? Number(form.id) : undefined,
        name: trimmedName,
        code: (form.code || trimmedName).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24),
        package_type: form.package_type,
        total_credits: validItems.reduce((a, i) => a + i.quantity, 0) || 1,
        price_minor: Math.round(priceNum * 100),
        validity_days: form.validity_days !== '' ? Math.max(1, Number(form.validity_days)) : null,
        redemption_limit_per_visit: form.redemption_limit_per_visit !== '' ? Math.max(1, Number(form.redemption_limit_per_visit)) : null,
        eligible_branches_json: form.eligible_branches_json.length ? form.eligible_branches_json : null,
        is_active: Boolean(form.is_active),
        serviceIds: [...new Set(validItems.map((i) => i.service_id))],
        items: validItems,
      };
      await adminApi.savePackage(payload);
      notify(form.id ? 'Package updated.' : 'Package created.', 'success');
      setModalOpen(false);
      await onReload();
    } catch (err) {
      setFormError(err.message || 'Unable to save package.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDuplicate = async (pkg) => {
    try {
      await adminApi.duplicatePackage(pkg.id);
      notify(`Duplicated "${pkg.name}" as a new inactive copy.`, 'success');
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to duplicate package.', 'error');
    }
  };

  const handleStatusChange = async (pkg, status) => {
    try {
      await adminApi.updatePackageStatus(pkg.id, status);
      notify(`Package "${pkg.name}" marked ${status}.`, 'success');
      if (detailTarget?.id === pkg.id) {
        setDetailTarget((prev) => (prev ? { ...prev, status, is_active: status === 'active' } : prev));
      }
      await onReload();
    } catch (err) {
      notify(err.message || 'Unable to update package status.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDialogBusy(true);
    try {
      await adminApi.deletePackage(deleteTarget.id);
      notify(`Package "${deleteTarget.name}" permanently deleted.`, 'success');
      setDeleteTarget(null);
      setDeleteImpact(null);
      if (detailTarget?.id === deleteTarget.id) setDetailTarget(null);
      await onReload();
    } catch (err) {
      notify(err.message || 'Cannot delete package.', 'error');
    } finally {
      setDialogBusy(false);
    }
  };

  const computeStandaloneSummary = (pkg) => {
    const rawItems = pkg?.items || [];
    let standaloneMinor = 0;
    let totalDuration = 0;
    for (const it of rawItems) {
      const svc = serviceById.get(Number(it.service_id));
      const qty = Math.max(1, Number(it.quantity || 1));
      if (svc) {
        standaloneMinor += Number(svc.price_minor || 0) * qty;
        totalDuration += Number(svc.duration_minutes || 0) * qty;
      }
    }
    const bundleMinor = Number(pkg?.price_minor || 0);
    const savingsMinor = Math.max(0, standaloneMinor - bundleMinor);
    const savingsPct = standaloneMinor > 0 ? Math.round((savingsMinor / standaloneMinor) * 100) : 0;
    return { standaloneMinor, totalDuration, savingsMinor, savingsPct };
  };

  const hasDeleteBlock = Boolean(
    deleteImpact && (deleteImpact.canHardDelete === false || Number(deleteImpact.totalPurchases || 0) > 0)
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        title={sectionView === 'campaigns' ? 'Campaign Banners' : 'Packages & Offers'}
        description={
          sectionView === 'campaigns'
            ? 'Group promotional offers under reusable storefront banners without modifying standalone packages.'
            : 'Manage multi-service bundles, credit packs, promotional offers, branch eligibility, and lifecycle actions.'
        }
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <div className={common.segmented}>
              <button
                type="button"
                className={`${common.segmentBtn} ${sectionView === 'packages' ? common.segmentBtnActive : ''}`}
                onClick={() => setSectionView('packages')}
              >
                Packages &amp; Offers ({packages.length})
              </button>
              <button
                type="button"
                className={`${common.segmentBtn} ${sectionView === 'campaigns' ? common.segmentBtnActive : ''}`}
                onClick={() => setSectionView('campaigns')}
              >
                Campaign Banners ({campaigns.length})
              </button>
            </div>
            {sectionView === 'packages' && (
              <>
                <button
                  type="button"
                  className={common.btnSecondary}
                  onClick={() => setDisplayMode((m) => (m === 'table' ? 'cards' : 'table'))}
                >
                  {displayMode === 'table' ? 'Card View' : 'Table View'}
                </button>
                <button type="button" className={common.btnPrimary} onClick={openCreate}>
                  <Plus size={15} /> Create Package
                </button>
              </>
            )}
          </div>
        }
      />

      {sectionView === 'campaigns' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form
            className={common.card}
            style={{ padding: 16 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newCampaign.title.trim()) return;
              const entry = {
                id: `cmp_${Date.now()}`,
                title: newCampaign.title.trim(),
                subtitle: newCampaign.subtitle.trim(),
                imageUrl: newCampaign.imageUrl.trim(),
                validFrom: newCampaign.validFrom || null,
                validTo: newCampaign.validTo || null,
                active: Boolean(newCampaign.active),
              };
              await saveCampaigns([entry, ...campaigns], 'Campaign banner created.');
              setNewCampaign({ title: '', subtitle: '', imageUrl: '', validFrom: '', validTo: '', active: true });
            }}
          >
            <div className={adminStyles.formGrid}>
              <input
                className={common.input}
                placeholder="Campaign title (e.g., Seasonal Special)"
                value={newCampaign.title}
                onChange={(e) => setNewCampaign((p) => ({ ...p, title: e.target.value }))}
                required
              />
              <input
                className={common.input}
                placeholder="Short subtitle"
                value={newCampaign.subtitle}
                onChange={(e) => setNewCampaign((p) => ({ ...p, subtitle: e.target.value }))}
              />
              <input
                className={common.input}
                placeholder="Banner image URL (optional)"
                value={newCampaign.imageUrl}
                onChange={(e) => setNewCampaign((p) => ({ ...p, imageUrl: e.target.value }))}
              />
              <input
                type="date"
                className={common.input}
                value={newCampaign.validFrom}
                onChange={(e) => setNewCampaign((p) => ({ ...p, validFrom: e.target.value }))}
              />
              <input
                type="date"
                className={common.input}
                value={newCampaign.validTo}
                onChange={(e) => setNewCampaign((p) => ({ ...p, validTo: e.target.value }))}
              />
              <button type="submit" className={common.btnPrimary}><Plus size={14} /> Add Banner</button>
            </div>
          </form>

          {campaigns.length === 0 ? (
            <div className={common.card} style={{ padding: 28, textAlign: 'center', color: 'var(--ub-text-muted)' }}>
              No campaign banners yet. Add one above to promote packages or seasonal offers.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
              {campaigns.map((cmp) => (
                <div key={cmp.id} className={common.card} style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  {cmp.imageUrl && (
                    <div style={{ height: 120, background: 'var(--ub-surface-subtle)', overflow: 'hidden' }}>
                      <img src={cmp.imageUrl} alt={cmp.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                  )}
                  <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: '0.95rem' }}>{cmp.title}</strong>
                      <span className={cmp.active !== false ? common.statusConfirmed : common.statusNeutral} style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                        {cmp.active !== false ? 'Live' : 'Paused'}
                      </span>
                    </div>
                    {cmp.subtitle && <div style={{ fontSize: '0.82rem', color: 'var(--ub-text-muted)' }}>{cmp.subtitle}</div>}
                    {(cmp.validFrom || cmp.validTo) && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                        Window: {cmp.validFrom || 'Open'} → {cmp.validTo || 'Open'}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 6 }}>
                      <button
                        type="button"
                        className={common.btnSecondary}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                        onClick={() => saveCampaigns(campaigns.map((x) => (x.id === cmp.id ? { ...x, active: x.active === false } : x)), 'Banner visibility updated.')}
                      >
                        {cmp.active !== false ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem', color: 'var(--ub-danger)' }}
                        onClick={() => saveCampaigns(campaigns.filter((x) => x.id !== cmp.id), 'Campaign banner removed.')}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sectionView === 'packages' && (
      <>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 340 }}>
          <Search
            size={15}
            aria-hidden="true"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ub-text-subtle)', pointerEvents: 'none' }}
          />
          <input
            type="search"
            className={common.input}
            style={{ paddingLeft: 32, minHeight: 36 }}
            placeholder="Search packages or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <select
            className={common.select}
            style={{ width: 150, minHeight: 36 }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter packages by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Show archived
          </label>
        </div>
      </div>

      {displayMode === 'cards' ? (
        filteredPackages.length === 0 ? (
          <div className={common.card} style={{ padding: 28, textAlign: 'center', color: 'var(--ub-text-muted)' }}>
            No packages match the current filter.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
            {filteredPackages.map((p) => {
              const st = getPackageStatus(p);
              const summary = computeStandaloneSummary(p);
              return (
                <div key={p.id} className={common.card} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '1rem' }}>{p.name}</div>
                      <div className={common.mono} style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{p.code}</div>
                    </div>
                    {summary.savingsPct > 0 && (
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ub-success)' }}>
                        {summary.savingsPct}% off
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>
                    {(p.package_type || 'bundle').replace(/_/g, ' ').toUpperCase()} · {p.total_credits} credits · {p.validity_days ? `${p.validity_days}d validity` : 'No expiry'}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    {summary.standaloneMinor > Number(p.price_minor || 0) && (
                      <span style={{ fontSize: '0.82rem', color: 'var(--ub-text-subtle)', textDecoration: 'line-through' }}>
                        {formatMoney(summary.standaloneMinor, p.currency)}
                      </span>
                    )}
                    <span className={common.mono} style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--ub-accent)' }}>
                      {formatMoney(p.price_minor, p.currency)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 6 }}>
                    <span className={st === 'active' ? common.statusConfirmed : common.statusNeutral} style={{ fontSize: '0.76rem', fontWeight: 600 }}>
                      {st === 'active' ? 'Live' : st === 'inactive' ? 'Inactive' : 'Archived'}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '3px 9px', fontSize: '0.74rem' }} onClick={() => openDetails(p)}>Details</button>
                      <button type="button" className={common.btnSecondary} style={{ minHeight: 28, padding: '3px 9px', fontSize: '0.74rem' }} onClick={() => openEdit(p)}>Edit</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
      <div className={common.tableWrap}>
        <table className={common.table}>
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Type</th>
              {showBranchColumn && <th>Branches</th>}
              <th className={common.numCol}>Items / Credits</th>
              <th className={common.numCol}>Price</th>
              <th>Validity</th>
              <th>Status</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredPackages.length === 0 ? (
              <tr>
                <td colSpan={showBranchColumn ? 9 : 8} style={{ textAlign: 'center', padding: 24, color: 'var(--ub-text-muted)' }}>
                  No packages match the current filter. Click &ldquo;Create Package&rdquo; to add one.
                </td>
              </tr>
            ) : (
              filteredPackages.map((p) => {
                const st = getPackageStatus(p);
                let eligibleIds = [];
                if (Array.isArray(p.eligible_branches_json)) {
                  eligibleIds = p.eligible_branches_json.map(Number).filter(Boolean);
                } else if (typeof p.eligible_branches_json === 'string') {
                  try {
                    const parsed = JSON.parse(p.eligible_branches_json);
                    if (Array.isArray(parsed)) eligibleIds = parsed.map(Number).filter(Boolean);
                  } catch {
                    eligibleIds = [];
                  }
                }
                return (
                  <tr key={p.id}>
                    <td className={common.mono}>{p.code}</td>
                    <td style={{ fontWeight: 600 }}>{p.name}</td>
                    <td style={{ fontSize: '0.8rem' }}>{(p.package_type || 'credit_bundle').replace(/_/g, ' ')}</td>
                    {showBranchColumn && (
                      <td>
                        {eligibleIds.length > 0 ? (
                          <BranchBadge branchIds={eligibleIds} branches={branches} />
                        ) : (
                          <span className={`${common.branchChip} ${common.branchChipGlobal}`}>All Branches</span>
                        )}
                      </td>
                    )}
                    <td className={`${common.numCol} ${common.tabular}`}>{(p.items || []).length || (p.services || []).length} / {p.total_credits}</td>
                    <td className={`${common.numCol} ${common.mono}`}>{formatMoney(p.price_minor, p.currency)}</td>
                    <td>{p.validity_days ? `${p.validity_days}d` : 'No expiry'}</td>
                    <td>
                      <span
                        className={`${common.statusText} ${
                          st === 'active'
                            ? common.statusConfirmed
                            : st === 'inactive'
                            ? common.statusPending
                            : common.statusNeutral
                        }`}
                        style={{ textTransform: 'capitalize' }}
                      >
                        {st}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <button
                          type="button"
                          className={common.btnSecondary}
                          style={{ fontSize: '0.78rem', minHeight: 32, padding: '4px 10px' }}
                          onClick={() => openDetails(p)}
                        >
                          <Eye size={13} /> Details
                        </button>
                        <ActionMenu
                          ariaLabel={`Actions for ${p.name}`}
                          items={[
                            { label: 'Edit Package', onClick: () => openEdit(p) },
                            { label: 'Duplicate Package', onClick: () => handleDuplicate(p) },
                            ...(st === 'archived'
                              ? [{ label: 'Restore as Inactive', onClick: () => handleStatusChange(p, 'inactive') }]
                              : [
                                  st === 'active'
                                    ? { label: 'Deactivate', onClick: () => handleStatusChange(p, 'inactive') }
                                    : { label: 'Activate', onClick: () => handleStatusChange(p, 'active') },
                                  { label: 'Archive Package', onClick: () => setArchiveTarget(p) },
                                ]),
                            { label: 'Delete Package', destructive: true, onClick: () => openDeleteConfirm(p) },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
      </>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={form.id ? `Edit Package: ${form.name || ''}` : 'Create Package'}
        subtitle="Configure included services, visit schedule, revenue weights, validity, and eligible branches."
        size="xl"
        closeDisabled={saving}
        footer={
          <>
            <button type="button" className={common.btnSecondary} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={common.btnPrimary} onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : form.id ? 'Save Changes' : 'Create Package'}
            </button>
          </>
        }
      >
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {formError && (
            <div
              className={common.card}
              style={{
                padding: '10px 12px',
                fontSize: '0.8125rem',
                color: 'var(--ub-danger)',
                borderLeftWidth: 3,
                borderLeftStyle: 'solid',
                borderLeftColor: 'var(--ub-danger)',
              }}
            >
              {formError}
            </div>
          )}

          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label}>Package Name <span className={common.requiredMark}>*</span></label>
              <input
                className={common.input}
                placeholder="e.g. 2-Day Grooming & Spa Bundle"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Code (Optional)</label>
              <input
                className={common.input}
                placeholder="Auto-generated if blank"
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
              />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Package Type</label>
              <select
                className={common.select}
                value={form.package_type}
                onChange={(e) => setForm((p) => ({ ...p, package_type: e.target.value }))}
              >
                {PACKAGE_TYPES.map((pt) => <option key={pt.value} value={pt.value}>{pt.label}</option>)}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Bundle Price ($) <span className={common.requiredMark}>*</span></label>
              <input
                type="number"
                min="0"
                step="0.01"
                className={common.input}
                value={form.priceMajor}
                onChange={(e) => setForm((p) => ({ ...p, priceMajor: e.target.value }))}
                required
              />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Validity (Days)</label>
              <input
                type="number"
                min="1"
                className={common.input}
                placeholder="No expiry if blank"
                value={form.validity_days}
                onChange={(e) => setForm((p) => ({ ...p, validity_days: e.target.value }))}
              />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Redemption Limit / Visit</label>
              <input
                type="number"
                min="1"
                className={common.input}
                placeholder="Unlimited"
                value={form.redemption_limit_per_visit}
                onChange={(e) => setForm((p) => ({ ...p, redemption_limit_per_visit: e.target.value }))}
              />
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: '0.875rem', color: totalAllocationBps > 10000 ? 'var(--ub-danger)' : 'var(--ub-text)' }}>
                Included Services & Visit Allocation (Weight sum: {(totalAllocationBps / 100).toFixed(1)}%)
              </strong>
              <button type="button" className={common.btnSecondary} style={{ fontSize: '0.78rem', padding: '4px 10px' }} onClick={addItem}>
                <Plus size={13} /> Add Service Item
              </button>
            </div>
            {totalAllocationBps > 10000 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--ub-danger)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={13} /> Total revenue allocation weight exceeds 100%. Reduce weights before saving.
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {form.items.map((it, idx) => (
                <div key={idx} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <select
                    className={common.select}
                    style={{ flex: '2 1 180px' }}
                    value={it.service_id}
                    onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, service_id: e.target.value } : x)) }))}
                    required
                  >
                    <option value="">Select service...</option>
                    {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <input
                    type="number"
                    min="1"
                    className={common.input}
                    style={{ width: 72 }}
                    title="Day #"
                    placeholder="Day"
                    value={it.day_number}
                    onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, day_number: e.target.value } : x)) }))}
                  />
                  <input
                    className={common.input}
                    style={{ width: 120 }}
                    placeholder="Visit label"
                    value={it.visit_label}
                    onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, visit_label: e.target.value } : x)) }))}
                  />
                  <input
                    type="number"
                    min="1"
                    className={common.input}
                    style={{ width: 64 }}
                    title="Quantity"
                    value={it.quantity}
                    onChange={(e) => setForm((p) => ({ ...p, items: p.items.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)) }))}
                  />
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      className={common.input}
                      style={{ width: 78 }}
                      title="Revenue allocation share (0–100%)"
                      aria-label="Revenue allocation percentage"
                      placeholder="%"
                      value={Number(((Number(it.allocation_bps || 0)) / 100).toFixed(2))}
                      onChange={(e) => {
                        const pct = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                        const bps = Math.round(pct * 100);
                        setForm((p) => ({
                          ...p,
                          items: p.items.map((x, i) => (i === idx ? { ...x, allocation_bps: bps } : x)),
                        }));
                      }}
                    />
                    <span style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)' }}>%</span>
                  </div>
                  {form.items.length > 1 && (
                    <button
                      type="button"
                      className={common.btnGhost}
                      aria-label="Remove service item"
                      onClick={() => setForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>Branches (leave unchecked for all):</span>
            {branches.map((b) => (
              <label key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.8125rem' }}>
                <input
                  type="checkbox"
                  checked={form.eligible_branches_json.includes(Number(b.id))}
                  onChange={() => setForm((p) => ({
                    ...p,
                    eligible_branches_json: p.eligible_branches_json.includes(Number(b.id))
                      ? p.eligible_branches_json.filter((id) => id !== Number(b.id))
                      : [...p.eligible_branches_json, Number(b.id)],
                  }))}
                />
                {b.name}
              </label>
            ))}
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(form.is_active)}
              onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
            />
            Active (available for purchase)
          </label>
        </form>
      </Modal>

      {/* View Details Drawer */}
      <Drawer
        open={Boolean(detailTarget)}
        onClose={() => { setDetailTarget(null); setDetailImpact(null); }}
        title={detailTarget?.name || 'Package'}
        subtitle={detailTarget?.code || ''}
        size="lg"
        footer={
          detailTarget && (
            <>
              <button type="button" className={common.btnSecondary} onClick={() => handleDuplicate(detailTarget)}>
                <Copy size={14} /> Duplicate
              </button>
              <button
                type="button"
                className={common.btnPrimary}
                onClick={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  openEdit(target);
                }}
              >
                Edit Package
              </button>
            </>
          )
        }
      >
        {detailTarget && (() => {
          const st = getPackageStatus(detailTarget);
          const summary = computeStandaloneSummary(detailTarget);
          let branchIds = [];
          if (Array.isArray(detailTarget.eligible_branches_json)) branchIds = detailTarget.eligible_branches_json.map(Number);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, fontSize: '0.85rem' }}>
              <div className={adminStyles.formGrid}>
                <div><strong>Status:</strong> <span style={{ textTransform: 'capitalize' }}>{st}</span></div>
                <div><strong>Type:</strong> {(detailTarget.package_type || 'credit_bundle').replace(/_/g, ' ')}</div>
                <div><strong>Bundle Price:</strong> <span className={common.mono}>{formatMoney(detailTarget.price_minor, detailTarget.currency)}</span></div>
                <div><strong>Validity:</strong> {detailTarget.validity_days ? `${detailTarget.validity_days} days` : 'No expiry'}</div>
                <div><strong>Total Credits:</strong> {detailTarget.total_credits || 0}</div>
                <div><strong>Limit / Visit:</strong> {detailTarget.redemption_limit_per_visit || 'Unlimited'}</div>
              </div>

              {summary.standaloneMinor > 0 && (
                <div className={common.card} style={{ padding: 12 }}>
                  <div><strong>Standalone Value:</strong> <span className={common.mono}>{formatMoney(summary.standaloneMinor, detailTarget.currency)}</span></div>
                  <div><strong>Calculated Savings:</strong> <span className={common.mono} style={{ color: 'var(--ub-success)' }}>{formatMoney(summary.savingsMinor, detailTarget.currency)} ({summary.savingsPct}%)</span></div>
                  <div><strong>Total Duration:</strong> {summary.totalDuration} min</div>
                </div>
              )}

              <div>
                <h4 style={{ margin: '0 0 6px', fontSize: '0.9rem' }}>Eligible Branches</h4>
                {branchIds.length > 0 ? (
                  <BranchBadge branchIds={branchIds} branches={branches} />
                ) : (
                  <span className={`${common.branchChip} ${common.branchChipGlobal}`}>All Branches</span>
                )}
              </div>

              <div>
                <h4 style={{ margin: '0 0 6px', fontSize: '0.9rem' }}>Included Services & Visit Schedule</h4>
                {(detailTarget.items || []).length === 0 ? (
                  <div style={{ color: 'var(--ub-text-muted)' }}>No item schedule configured.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {detailTarget.items.map((it, i) => {
                      const svc = serviceById.get(Number(it.service_id));
                      return (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--ub-border)', borderRadius: 8 }}>
                          <div>
                            <strong>{svc?.name || `Service #${it.service_id}`}</strong> · Day {it.day_number || 1} ({it.visit_label || `Visit ${i + 1}`})
                          </div>
                          <div className={common.mono}>
                            ×{it.quantity || 1} · {((Number(it.allocation_bps || 0)) / 100).toFixed(1)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className={common.card} style={{ padding: 12 }}>
                <strong>Customer Entitlement Impact:</strong>{' '}
                {loadingImpact
                  ? 'Checking...'
                  : `${detailImpact?.totalPurchases ?? 0} total purchase(s) · ${detailImpact?.activeEntitlements ?? 0} active entitlement(s) · ${detailImpact?.remainingCredits ?? 0} remaining / ${detailImpact?.redeemedCredits ?? 0} redeemed credit(s).`}
              </div>
            </div>
          );
        })()}
      </Drawer>

      {/* Archive Confirm */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={`Archive "${archiveTarget?.name || ''}"?`}
        message="Archived packages are hidden from new sales, while existing customer entitlements and historical bookings stay preserved."
        confirmLabel="Archive Package"
        tone="warning"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={async () => {
          const target = archiveTarget;
          setArchiveTarget(null);
          if (target) await handleStatusChange(target, 'archived');
        }}
      />

      {/* Safe Delete Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.name || ''}"?`}
        message={
          hasDeleteBlock
            ? `This package cannot be permanently deleted because ${deleteImpact?.totalPurchases ?? 0} purchase(s) (${deleteImpact?.activeEntitlements ?? 0} active) reference it. Archive it instead to preserve customer records and historical bookings.`
            : 'This package has no customer entitlements and will be permanently removed.'
        }
        confirmLabel={hasDeleteBlock ? 'Cannot Delete (Use Archive)' : 'Delete Package'}
        confirmDisabled={hasDeleteBlock}
        destructive
        loading={dialogBusy}
        onCancel={() => { setDeleteTarget(null); setDeleteImpact(null); }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
