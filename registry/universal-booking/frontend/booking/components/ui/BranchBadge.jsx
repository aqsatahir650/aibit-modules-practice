'use client';

import React, { useMemo } from 'react';
import { Building2, Globe } from 'lucide-react';
import common from '../../styles/common.module.css';

/**
 * Renders readable branch/location ownership badges instead of ambiguous numeric counts.
 * Supports single branchId, array of branchIds, global scope, and missing-branch warnings.
 */
export function BranchBadge({
  branchId = null,
  branchIds = null,
  branches = [],
  globalLabel = 'Global',
  unassignedLabel = 'No branch assigned',
  warnEmpty = false,
  showIcon = true,
  maxVisible = 3,
}) {
  const nameMap = useMemo(() => {
    const map = new Map();
    for (const b of branches || []) {
      if (b && b.id != null) {
        map.set(String(b.id), b.name || b.code || `Branch #${b.id}`);
      }
    }
    return map;
  }, [branches]);

  const ids = useMemo(() => {
    if (Array.isArray(branchIds)) {
      return [...new Set(branchIds.filter((id) => id != null && id !== '').map(String))];
    }
    if (branchId != null && branchId !== '') {
      return [String(branchId)];
    }
    return [];
  }, [branchId, branchIds]);

  if (ids.length === 0) {
    if (warnEmpty) {
      return (
        <span className={`${common.branchChip} ${common.branchChipWarn}`}>
          {unassignedLabel}
        </span>
      );
    }
    return (
      <span className={`${common.branchChip} ${common.branchChipGlobal}`}>
        {showIcon && <Globe size={11} aria-hidden="true" />}
        <span>{globalLabel}</span>
      </span>
    );
  }

  const visible = ids.slice(0, maxVisible);
  const hiddenCount = ids.length - visible.length;

  return (
    <div className={common.branchList}>
      {visible.map((id) => {
        const label = nameMap.get(id) || `Branch #${id}`;
        return (
          <span key={id} className={common.branchChip} title={label}>
            {showIcon && <Building2 size={11} aria-hidden="true" />}
            <span>{label}</span>
          </span>
        );
      })}
      {hiddenCount > 0 && (
        <span
          className={common.branchChip}
          title={ids.slice(maxVisible).map((id) => nameMap.get(id) || `Branch #${id}`).join(', ')}
        >
          +{hiddenCount} more
        </span>
      )}
    </div>
  );
}
