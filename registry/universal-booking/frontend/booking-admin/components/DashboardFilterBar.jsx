'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'month', label: 'Month' },
];

/**
 * Filter bar for the interactive admin dashboard.
 * Shares state directly with KPI summary cards, charts, Action Center, and drill-down drawers.
 */
export function DashboardFilterBar({
  filters,
  onChange,
  onReset,
  categories = [],
  services = [],
  staff = [],
  resources = [],
  showStaffFilter = true,
  showResourceFilter = true,
  terminology = {},
}) {
  const hasActiveFilter = Boolean(
    (filters.datePreset && filters.datePreset !== 'all') ||
    filters.fromDate ||
    filters.toDate ||
    filters.categoryId ||
    filters.serviceId ||
    filters.staffId ||
    filters.resourceId
  );

  const visibleServices = filters.categoryId
    ? services.filter((s) => Number(s.category_id) === Number(filters.categoryId))
    : services;

  return (
    <section className={adminStyles.filterBar} aria-label="Dashboard filters">
      <div className={adminStyles.filterField} style={{ flex: '0 0 auto', maxWidth: 'none' }}>
        <span className={adminStyles.filterLabel}>Date Range</span>
        <div className={adminStyles.filterPresetRow} role="group" aria-label="Quick date range presets">
          {DATE_PRESETS.map((dp) => {
            const active = (filters.datePreset || 'all') === dp.id && !filters.fromDate && !filters.toDate;
            return (
              <button
                key={dp.id}
                type="button"
                className={`${adminStyles.filterPresetBtn}${active ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                aria-pressed={active}
                onClick={() => onChange({ datePreset: dp.id, fromDate: '', toDate: '' })}
              >
                {dp.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className={adminStyles.filterField} style={{ maxWidth: 155 }}>
        <label htmlFor="dash-from-date" className={adminStyles.filterLabel}>From</label>
        <input
          id="dash-from-date"
          type="date"
          className={common.input}
          style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
          value={filters.fromDate || ''}
          onChange={(e) => onChange({ fromDate: e.target.value, datePreset: 'custom' })}
        />
      </div>

      <div className={adminStyles.filterField} style={{ maxWidth: 155 }}>
        <label htmlFor="dash-to-date" className={adminStyles.filterLabel}>To</label>
        <input
          id="dash-to-date"
          type="date"
          className={common.input}
          style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
          value={filters.toDate || ''}
          onChange={(e) => onChange({ toDate: e.target.value, datePreset: 'custom' })}
        />
      </div>

      {categories.length > 0 && (
        <div className={adminStyles.filterField}>
          <label htmlFor="dash-category" className={adminStyles.filterLabel}>Category</label>
          <select
            id="dash-category"
            className={common.select}
            style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
            value={filters.categoryId || ''}
            onChange={(e) => onChange({ categoryId: e.target.value, serviceId: '' })}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </select>
        </div>
      )}

      {visibleServices.length > 0 && (
        <div className={adminStyles.filterField}>
          <label htmlFor="dash-service" className={adminStyles.filterLabel}>
            {terminology.serviceSingular || 'Service'}
          </label>
          <select
            id="dash-service"
            className={common.select}
            style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
            value={filters.serviceId || ''}
            onChange={(e) => onChange({ serviceId: e.target.value })}
          >
            <option value="">All {terminology.servicePlural || 'Services'}</option>
            {visibleServices.map((s) => (
              <option key={s.id} value={String(s.id)}>{s.name}</option>
            ))}
          </select>
        </div>
      )}

      {showStaffFilter && staff.length > 0 && (
        <div className={adminStyles.filterField}>
          <label htmlFor="dash-staff" className={adminStyles.filterLabel}>
            {terminology.staffSingular || 'Professional'}
          </label>
          <select
            id="dash-staff"
            className={common.select}
            style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
            value={filters.staffId || ''}
            onChange={(e) => onChange({ staffId: e.target.value })}
          >
            <option value="">All {terminology.staffPlural || 'Staff'}</option>
            {staff.map((s) => (
              <option key={s.id} value={String(s.id)}>{s.display_name || s.name}</option>
            ))}
          </select>
        </div>
      )}

      {showResourceFilter && resources.length > 0 && (
        <div className={adminStyles.filterField}>
          <label htmlFor="dash-resource" className={adminStyles.filterLabel}>
            {terminology.resourceSingular || 'Resource'}
          </label>
          <select
            id="dash-resource"
            className={common.select}
            style={{ minHeight: 34, padding: '4px 8px', fontSize: '0.8rem' }}
            value={filters.resourceId || ''}
            onChange={(e) => onChange({ resourceId: e.target.value })}
          >
            <option value="">All {terminology.resourcePlural || 'Resources'}</option>
            {resources.map((r) => (
              <option key={r.id} value={String(r.id)}>{r.name}</option>
            ))}
          </select>
        </div>
      )}

      {hasActiveFilter && (
        <button
          type="button"
          className={common.btnGhost}
          style={{ minHeight: 34, padding: '6px 10px', fontSize: '0.78rem' }}
          onClick={onReset}
        >
          <RotateCcw size={13} aria-hidden="true" />
          Reset
        </button>
      )}
    </section>
  );
}
