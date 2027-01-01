'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';

function StatusIcon({ status }) {
  if (status === 'ready') return <CheckCircle2 size={18} color="var(--ub-success, #059669)" />;
  if (status === 'error') return <AlertCircle size={18} color="var(--ub-danger, #dc2626)" />;
  if (status === 'warning') return <AlertTriangle size={18} color="var(--ub-warning, #d97706)" />;
  return <Info size={18} color="var(--ub-text-muted, #64748b)" />;
}

export function AdminReadinessPanel({ adminApi, onNavigateTab, compact = false }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getSetupReadiness();
      setReport(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [adminApi]);

  useEffect(() => {
    load();
  }, [load]);

  if (compact) {
    if (loading || error || !report) return null;
    const errors = report.summary?.errorCount || 0;
    const warnings = report.summary?.warningCount || 0;
    if (errors === 0 && warnings === 0) return null;
    return (
      <div
        className={common.card}
        style={{
          padding: '12px 16px',
          marginBottom: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          borderLeftWidth: 3,
          borderLeftStyle: 'solid',
          borderLeftColor: errors > 0 ? 'var(--ub-danger)' : 'var(--ub-warning)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <StatusIcon status={errors > 0 ? 'error' : 'warning'} />
          <div style={{ fontSize: '0.875rem' }}>
            <strong>Setup needs attention:</strong>{' '}
            {errors > 0 && `${errors} required item${errors === 1 ? '' : 's'} incomplete`}
            {errors > 0 && warnings > 0 && ', '}
            {warnings > 0 && `${warnings} warning${warnings === 1 ? '' : 's'}`}
            {' '}before accepting live bookings smoothly.
          </div>
        </div>
        <button
          type="button"
          className={common.btnSecondary}
          style={{ fontSize: '0.8125rem' }}
          onClick={() => onNavigateTab?.('readiness')}
        >
          Open Checklist <ArrowRight size={14} />
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader
        title="Setup Readiness Checklist"
        description="Industry-aware checks verify your active preset has valid locations, offerings, assignments, and policies."
        actions={
          <button type="button" className={common.btnSecondary} onClick={load} disabled={loading}>
            <RefreshCw size={15} /> Refresh Checks
          </button>
        }
      />

      {error && (
        <div className={common.card} style={{ padding: 14, color: 'var(--ub-danger, #dc2626)' }}>
          {error}
        </div>
      )}

      {loading && !report && (
        <div className={common.card} style={{ padding: 20, color: 'var(--ub-text-muted)' }}>
          Checking configuration...
        </div>
      )}

      {report && (
        <>
          <div className={common.card} style={{ padding: 16, display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Booking Status
              </div>
              <div style={{ fontSize: '1.125rem', fontWeight: 700, color: report.canAcceptBookings ? 'var(--ub-success, #059669)' : 'var(--ub-danger, #dc2626)' }}>
                {report.canAcceptBookings ? 'Ready to Accept Bookings' : 'Action Required'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 18, marginLeft: 'auto', fontSize: '0.875rem' }}>
              <span><strong>{report.summary.readyCount}</strong> ready</span>
              <span><strong>{report.summary.warningCount}</strong> warnings</span>
              <span><strong>{report.summary.errorCount}</strong> required</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(report.checks || []).map((check) => (
              <div
                key={check.id}
                className={common.card}
                style={{
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flex: '1 1 280px' }}>
                  <div style={{ marginTop: 2 }}>
                    <StatusIcon status={check.status} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.9375rem' }}>{check.label}</div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', marginTop: 2 }}>{check.message}</div>
                  </div>
                </div>
                {check.tab && onNavigateTab && check.status !== 'info' && (
                  <button
                    type="button"
                    className={check.status === 'error' ? common.btnPrimary : common.btnSecondary}
                    style={{ fontSize: '0.8125rem' }}
                    onClick={() => onNavigateTab(check.tab)}
                  >
                    {check.status === 'ready' ? 'View' : 'Fix now'} <ArrowRight size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
