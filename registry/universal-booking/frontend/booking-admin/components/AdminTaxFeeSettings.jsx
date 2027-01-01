'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';

function normalizeList(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.value)) return raw.value;
  return [];
}

export function AdminTaxFeeSettings({
  settingsData,
  onSaveSetting,
  onResetSetting = null,
  branchId = null,
  taxLocked = false,
  feeLocked = false,
}) {
  const [taxRules, setTaxRules] = useState([]);
  const [feeRules, setFeeRules] = useState([]);
  const [savingTax, setSavingTax] = useState(false);
  const [savingFee, setSavingFee] = useState(false);

  const [newTax, setNewTax] = useState({ name: '', ratePct: '8.5', mode: 'exclusive', enabled: true });
  const [newFee, setNewFee] = useState({
    name: '',
    feeType: 'booking_fee',
    calcType: 'fixed',
    amountMajor: '5.00',
    ratePct: '3.0',
    isTaxable: false,
    enabled: true,
  });

  useEffect(() => {
    const hq = settingsData?.settings || {};
    const override = branchId ? settingsData?.branchSettings?.[String(branchId)] || {} : {};
    setTaxRules(normalizeList(override.taxRules ?? hq.taxRules));
    setFeeRules(normalizeList(override.feeRules ?? hq.feeRules));
  }, [settingsData, branchId]);

  const persistTaxRules = async (next) => {
    if (taxLocked) return;
    setSavingTax(true);
    try {
      setTaxRules(next);
      await onSaveSetting({ key: 'taxRules', value: next });
    } finally {
      setSavingTax(false);
    }
  };

  const persistFeeRules = async (next) => {
    if (feeLocked) return;
    setSavingFee(true);
    try {
      setFeeRules(next);
      await onSaveSetting({ key: 'feeRules', value: next });
    } finally {
      setSavingFee(false);
    }
  };

  const handleAddTax = async (e) => {
    e.preventDefault();
    if (!newTax.name.trim()) return;
    const rateBps = Math.round(Math.max(0, Number(newTax.ratePct || 0)) * 100);
    const next = [
      ...taxRules,
      {
        id: `tax_${Date.now()}`,
        name: newTax.name.trim(),
        rateBps,
        mode: newTax.mode,
        enabled: Boolean(newTax.enabled),
      },
    ];
    await persistTaxRules(next);
    setNewTax({ name: '', ratePct: '8.5', mode: 'exclusive', enabled: true });
  };

  const handleAddFee = async (e) => {
    e.preventDefault();
    if (!newFee.name.trim()) return;
    const entry = {
      id: `fee_${Date.now()}`,
      name: newFee.name.trim(),
      feeType: newFee.feeType,
      calcType: newFee.calcType,
      amountMinor: newFee.calcType === 'fixed' ? Math.round(Math.max(0, Number(newFee.amountMajor || 0)) * 100) : 0,
      rateBps: newFee.calcType === 'percentage' ? Math.round(Math.max(0, Number(newFee.ratePct || 0)) * 100) : 0,
      isTaxable: Boolean(newFee.isTaxable),
      enabled: Boolean(newFee.enabled),
    };
    const next = [...feeRules, entry];
    await persistFeeRules(next);
    setNewFee({
      name: '',
      feeType: 'booking_fee',
      calcType: 'fixed',
      amountMajor: '5.00',
      ratePct: '3.0',
      isTaxable: false,
      enabled: true,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* TAX RULES */}
      <div className={common.card} style={{ padding: 20 }}>
        <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>Tax Rules</h3>
            <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
              Disabled by default when empty. Supports multiple tax-exclusive (added at checkout) and tax-inclusive (extracted from price) rules.
              {branchId ? ' Saving here stores a location override. Existing bookings keep their original tax snapshots.' : ''}
            </p>
          </div>
          {branchId && onResetSetting && (
            <button type="button" className={common.btnSecondary} onClick={() => onResetSetting('taxRules')} disabled={taxLocked}>
              Reset Taxes to HQ
            </button>
          )}
        </div>
        {taxLocked && <p style={{ color: 'var(--ub-danger)', fontSize: '0.8rem' }}>HQ has locked branch tax overrides.</p>}

        {taxRules.length > 0 && (
          <div className={common.tableWrap} style={{ marginBottom: 16 }}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th className={common.numCol}>Rate</th>
                  <th>Calculation</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {taxRules.map((tr) => (
                  <tr key={tr.id}>
                    <td style={{ fontWeight: 600 }}>{tr.name}</td>
                    <td className={`${common.numCol} ${common.mono}`}>{(Number(tr.rateBps || 0) / 100).toFixed(2)}%</td>
                    <td>{tr.mode === 'inclusive' ? 'Tax-inclusive' : 'Tax-exclusive'}</td>
                    <td>
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.75rem' }}
                        onClick={() =>
                          persistTaxRules(taxRules.map((x) => (x.id === tr.id ? { ...x, enabled: !x.enabled } : x)))
                        }
                      >
                        <span className={`${common.statusText} ${tr.enabled ? common.statusConfirmed : common.statusNeutral}`}>
                          {tr.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className={common.btnGhost}
                        aria-label={`Delete ${tr.name}`}
                        onClick={() => persistTaxRules(taxRules.filter((x) => x.id !== tr.id))}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={handleAddTax} className={adminStyles.formGrid} style={{ alignItems: 'end' }}>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="tax-name">Tax Name</label>
            <input id="tax-name" className={common.input} placeholder="e.g., Sales Tax or VAT" value={newTax.name} onChange={(e) => setNewTax((p) => ({ ...p, name: e.target.value }))} required />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="tax-rate">Rate (%)</label>
            <input id="tax-rate" type="number" step="0.01" min="0" max="100" className={common.input} value={newTax.ratePct} onChange={(e) => setNewTax((p) => ({ ...p, ratePct: e.target.value }))} required />
          </div>
          <div className={common.fieldGroup}>
            <label className={common.label} htmlFor="tax-mode">Tax Mode</label>
            <select id="tax-mode" className={common.select} value={newTax.mode} onChange={(e) => setNewTax((p) => ({ ...p, mode: e.target.value }))}>
              <option value="exclusive">Exclusive (add to subtotal)</option>
              <option value="inclusive">Inclusive (included in price)</option>
            </select>
          </div>
          <button type="submit" className={common.btnPrimary} disabled={savingTax || taxLocked}>
            <Plus size={15} />
            Add Tax Rule
          </button>
        </form>
      </div>

      {/* FEE RULES */}
      <div className={common.card} style={{ padding: 20 }}>
        <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>Additional Fees</h3>
            <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
              Configure optional fixed or percentage booking, service, or convenience fees. Mark individual fees as taxable if required by local law.
            </p>
          </div>
          {branchId && onResetSetting && (
            <button type="button" className={common.btnSecondary} onClick={() => onResetSetting('feeRules')} disabled={feeLocked}>
              Reset Fees to HQ
            </button>
          )}
        </div>
        {feeLocked && <p style={{ color: 'var(--ub-danger)', fontSize: '0.8rem' }}>HQ has locked branch fee overrides.</p>}

        {feeRules.length > 0 && (
          <div className={common.tableWrap} style={{ marginBottom: 16 }}>
            <table className={common.table}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th className={common.numCol}>Charge</th>
                  <th>Taxable</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {feeRules.map((fr) => (
                  <tr key={fr.id}>
                    <td style={{ fontWeight: 600 }}>{fr.name}</td>
                    <td>{String(fr.feeType || 'booking_fee').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</td>
                    <td className={`${common.numCol} ${common.mono}`}>
                      {fr.calcType === 'percentage'
                        ? `${(Number(fr.rateBps || 0) / 100).toFixed(2)}%`
                        : `$${(Number(fr.amountMinor || 0) / 100).toFixed(2)}`}
                    </td>
                    <td>{fr.isTaxable ? 'Yes' : 'No'}</td>
                    <td>
                      <button
                        type="button"
                        className={common.btnGhost}
                        style={{ minHeight: 30, padding: '4px 8px', fontSize: '0.75rem' }}
                        onClick={() =>
                          persistFeeRules(feeRules.map((x) => (x.id === fr.id ? { ...x, enabled: !x.enabled } : x)))
                        }
                      >
                        <span className={`${common.statusText} ${fr.enabled ? common.statusConfirmed : common.statusNeutral}`}>
                          {fr.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className={common.btnGhost}
                        aria-label={`Delete ${fr.name}`}
                        onClick={() => persistFeeRules(feeRules.filter((x) => x.id !== fr.id))}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={handleAddFee} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={adminStyles.formGrid}>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="fee-name">Fee Name</label>
              <input id="fee-name" className={common.input} placeholder="e.g., Booking Fee" value={newFee.name} onChange={(e) => setNewFee((p) => ({ ...p, name: e.target.value }))} required />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="fee-type">Fee Category</label>
              <select id="fee-type" className={common.select} value={newFee.feeType} onChange={(e) => setNewFee((p) => ({ ...p, feeType: e.target.value }))}>
                <option value="booking_fee">Booking Fee</option>
                <option value="service_fee">Service Fee</option>
                <option value="convenience_fee">Convenience Fee</option>
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="fee-calc">Calculation</label>
              <select id="fee-calc" className={common.select} value={newFee.calcType} onChange={(e) => setNewFee((p) => ({ ...p, calcType: e.target.value }))}>
                <option value="fixed">Fixed Amount</option>
                <option value="percentage">Percentage (%)</option>
              </select>
            </div>
            {newFee.calcType === 'fixed' ? (
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="fee-amt">Amount</label>
                <input id="fee-amt" type="number" step="0.01" min="0" className={common.input} value={newFee.amountMajor} onChange={(e) => setNewFee((p) => ({ ...p, amountMajor: e.target.value }))} required />
              </div>
            ) : (
              <div className={common.fieldGroup}>
                <label className={common.label} htmlFor="fee-pct">Rate (%)</label>
                <input id="fee-pct" type="number" step="0.01" min="0" max="100" className={common.input} value={newFee.ratePct} onChange={(e) => setNewFee((p) => ({ ...p, ratePct: e.target.value }))} required />
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={Boolean(newFee.isTaxable)} onChange={(e) => setNewFee((p) => ({ ...p, isTaxable: e.target.checked }))} />
              Include this fee in taxable base
            </label>
            <button type="submit" className={common.btnPrimary} disabled={savingFee || feeLocked}>
              <Plus size={15} />
              Add Fee Rule
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
