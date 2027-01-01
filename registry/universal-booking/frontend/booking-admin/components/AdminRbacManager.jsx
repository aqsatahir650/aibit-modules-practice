'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Edit3, X, UserPlus, ShieldCheck, Building2 } from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import { ConfirmDialog } from '../../booking/components/ui/ConfirmDialog.jsx';
import { Modal } from '../../booking/components/ui/Modal.jsx';

const SYSTEM_ROLES = new Set(['super_admin', 'admin', 'branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff']);
const BRANCH_SCOPED_ROLES = new Set(['branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff']);

const PERMISSION_GROUPS = [
  {
    label: 'Bookings & Front Desk',
    items: [
      { key: 'booking:admin', label: 'Manage bookings & workflows' },
      { key: 'booking:front_desk', label: 'Front desk & walk-in queue' },
      { key: 'booking:staff', label: 'Staff schedule portal' },
      { key: 'booking:read_all', label: 'Read all branch bookings' },
    ],
  },
  {
    label: 'Catalog, Locations & Resources',
    items: [
      { key: 'catalog:manage', label: 'Manage services & categories' },
      { key: 'branches:manage', label: 'Manage locations & hours' },
      { key: 'staff:manage', label: 'Manage staff & shifts' },
      { key: 'resources:manage', label: 'Manage rooms & equipment' },
    ],
  },
  {
    label: 'Payments, Refunds & Dues',
    items: [
      { key: 'payments:record', label: 'Record manual payments' },
      { key: 'payments:refund', label: 'Issue refunds' },
      { key: 'dues:waive', label: 'Waive fees & dues' },
    ],
  },
  {
    label: 'Governance & Reporting',
    items: [
      { key: 'policies:manage', label: 'Manage policies & settings' },
      { key: 'reports:view', label: 'View reports & CSV export' },
      { key: 'rbac:manage', label: 'Manage roles & permissions' },
      { key: '*', label: 'Full unrestricted access (*)' },
    ],
  },
];

function formatRoleLabel(key) {
  return String(key || '').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

export function AdminRbacManager({
  rbacMatrix = {},
  accessUsers = [],
  roleAssignments = [],
  branches = [],
  staff = [],
  terminology = {},
  singleLocationMode = false,
  onSaveRole,
  onDeleteRole,
  onSaveAssignments,
  onSaveAccessUser,
  onDeleteAccessUser,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [roleKey, setRoleKey] = useState('');
  const [selectedPerms, setSelectedPerms] = useState([]);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  // Admin & Staff branch access modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUserEmail, setEditingUserEmail] = useState(null);
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    roleKey: 'branch_admin',
    branchIds: [],
    permissions: [],
    isActive: true,
  });
  const [userError, setUserError] = useState('');
  const [userBusy, setUserBusy] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState(null);

  // Legacy quick assignment fallback if API not supplied
  const [assignEmail, setAssignEmail] = useState('');
  const [assignRole, setAssignRole] = useState('branch_admin');
  const [assignBusy, setAssignBusy] = useState(false);

  const roleKeys = useMemo(() => Object.keys(rbacMatrix || {}), [rbacMatrix]);
  const branchSingular = terminology.branchSingular || 'Location';
  const branchPlural = terminology.branchPlural || 'Locations';
  const branchMap = useMemo(
    () => new Map((branches || []).map((b) => [Number(b.id), b.name])),
    [branches]
  );

  const hasDirectoryApi = typeof onSaveAccessUser === 'function';

  const openCreate = () => {
    setIsEditing(false);
    setRoleKey('');
    setSelectedPerms(['booking:read_all']);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (key, perms) => {
    setIsEditing(true);
    setRoleKey(key);
    setSelectedPerms(Array.isArray(perms) ? [...perms] : []);
    setFormError('');
    setModalOpen(true);
  };

  const togglePerm = (perm) => {
    setSelectedPerms((prev) => {
      if (perm === '*') {
        return prev.includes('*') ? [] : ['*'];
      }
      const withoutWild = prev.filter((p) => p !== '*');
      return withoutWild.includes(perm)
        ? withoutWild.filter((p) => p !== perm)
        : [...withoutWild, perm];
    });
  };

  const handleSaveRole = async (e) => {
    e.preventDefault();
    const normalized = roleKey
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!/^[a-z][a-z0-9_]{1,48}$/.test(normalized)) {
      setFormError('Role key must start with a letter and use only lowercase letters, numbers, or underscores.');
      return;
    }
    if (!isEditing && roleKeys.includes(normalized)) {
      setFormError(`Role "${normalized}" already exists. Edit it from the table instead.`);
      return;
    }
    setFormError('');
    setBusy(true);
    try {
      await onSaveRole({ roleKey: normalized, permissions: selectedPerms });
      setModalOpen(false);
    } catch (err) {
      setFormError(err.message || 'Failed to save role.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await onDeleteRole(deleteTarget);
      const filtered = (roleAssignments || []).filter((a) => a.roleKey !== deleteTarget);
      if (filtered.length !== (roleAssignments || []).length && onSaveAssignments) {
        await onSaveAssignments(filtered);
      }
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const openCreateUser = () => {
    setEditingUserEmail(null);
    setUserForm({
      name: '',
      email: '',
      roleKey: singleLocationMode ? 'admin' : 'branch_admin',
      branchIds: singleLocationMode && branches[0]?.id ? [Number(branches[0].id)] : [],
      permissions: [],
      isActive: true,
    });
    setUserError('');
    setUserModalOpen(true);
  };

  const openEditUser = (u) => {
    setEditingUserEmail(u.email);
    setUserForm({
      name: u.name || '',
      email: u.email || '',
      roleKey: u.roleKey || 'branch_admin',
      branchIds: Array.isArray(u.branchIds) ? u.branchIds.map(Number) : [],
      permissions: Array.isArray(u.permissions) ? [...u.permissions] : [],
      isActive: u.isActive !== false,
    });
    setUserError('');
    setUserModalOpen(true);
  };

  const toggleUserBranch = (branchId) => {
    const num = Number(branchId);
    setUserForm((prev) => ({
      ...prev,
      branchIds: prev.branchIds.includes(num)
        ? prev.branchIds.filter((id) => id !== num)
        : [...prev.branchIds, num],
    }));
  };

  const toggleUserPermission = (perm) => {
    setUserForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    const email = userForm.email.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setUserError('Enter a valid email address.');
      return;
    }
    const isScopedRole = BRANCH_SCOPED_ROLES.has(userForm.roleKey);
    const resolvedBranches =
      userForm.roleKey === 'super_admin' || userForm.roleKey === 'admin'
        ? userForm.roleKey === 'super_admin' ? [] : userForm.branchIds
        : singleLocationMode && userForm.branchIds.length === 0 && branches[0]?.id
        ? [Number(branches[0].id)]
        : userForm.branchIds;
    if (isScopedRole && resolvedBranches.length === 0) {
      setUserError(`Assign at least one ${branchSingular.toLowerCase()} for a ${formatRoleLabel(userForm.roleKey)}.`);
      return;
    }
    setUserError('');
    setUserBusy(true);
    try {
      await onSaveAccessUser({
        name: userForm.name.trim(),
        email,
        roleKey: userForm.roleKey,
        branchIds: resolvedBranches,
        permissions: userForm.permissions,
        isActive: userForm.isActive,
      });
      setUserModalOpen(false);
    } catch (err) {
      setUserError(err.message || 'Could not save access assignment.');
    } finally {
      setUserBusy(false);
    }
  };

  const handleToggleUserActive = async (u) => {
    if (!hasDirectoryApi) return;
    setUserBusy(true);
    try {
      await onSaveAccessUser({
        ...u,
        isActive: u.isActive === false,
      });
    } finally {
      setUserBusy(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget || !onDeleteAccessUser) return;
    setUserBusy(true);
    try {
      await onDeleteAccessUser(deleteUserTarget.email);
      setDeleteUserTarget(null);
    } finally {
      setUserBusy(false);
    }
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    const email = assignEmail.trim().toLowerCase();
    if (!email || !assignRole) return;
    setAssignBusy(true);
    try {
      const next = [
        ...(roleAssignments || []).filter((a) => String(a.email || '').toLowerCase() !== email),
        { email, roleKey: assignRole, assignedAt: new Date().toISOString() },
      ];
      await onSaveAssignments(next);
      setAssignEmail('');
    } finally {
      setAssignBusy(false);
    }
  };

  const handleRemoveAssignment = async (email) => {
    setAssignBusy(true);
    try {
      const next = (roleAssignments || []).filter((a) => String(a.email || '').toLowerCase() !== String(email).toLowerCase());
      await onSaveAssignments(next);
    } finally {
      setAssignBusy(false);
    }
  };

  const userRequiresBranches = BRANCH_SCOPED_ROLES.has(userForm.roleKey);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* Administrator & Staff Access Directory */}
      <div className={common.card} style={{ padding: 20 }}>
        <div className={common.sectionHeader} style={{ marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.0625rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} style={{ color: 'var(--ub-primary)' }} aria-hidden="true" />
              Admin & Staff Access Assignments
            </h3>
            <p className={common.subtitle} style={{ marginTop: 4 }}>
              Assign roles, authorized {branchPlural.toLowerCase()}, and optional permission overrides by account email.
              Sign-in and passwords stay managed by your host Authentication system.
            </p>
          </div>
          {hasDirectoryApi && (
            <button type="button" className={common.btnPrimary} onClick={openCreateUser}>
              <UserPlus size={15} />
              Add Admin / Staff Access
            </button>
          )}
        </div>

        {hasDirectoryApi ? (
          (accessUsers || []).length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--ub-text-subtle)' }}>
              No branch access records configured yet. Add an email to assign a Branch Admin, Manager, Receptionist, or Staff member to specific {branchPlural.toLowerCase()}.
            </p>
          ) : (
            <div className={common.tableWrap}>
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    {!singleLocationMode && <th>Assigned {branchPlural}</th>}
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {accessUsers.map((u) => {
                    const isGlobal = u.roleKey === 'super_admin' || (u.roleKey === 'admin' && (!u.branchIds || u.branchIds.length === 0));
                    const branchNames = (u.branchIds || [])
                      .map((id) => branchMap.get(Number(id)) || `${branchSingular} #${id}`);
                    return (
                      <tr key={u.email}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{u.name || u.email}</div>
                          <div className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                            {u.email}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{formatRoleLabel(u.roleKey)}</div>
                          {Array.isArray(u.permissions) && u.permissions.length > 0 && (
                            <div className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>
                              +{u.permissions.length} custom perm{u.permissions.length === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>
                        {!singleLocationMode && (
                          <td>
                            {isGlobal ? (
                              <span className={common.badge} data-tone="info">
                                All {branchPlural}
                              </span>
                            ) : branchNames.length === 0 ? (
                              <span className={common.badge} data-tone="danger">
                                No access assigned
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                {branchNames.map((name) => (
                                  <span key={name} className={common.badge} data-tone="neutral">
                                    <Building2 size={11} aria-hidden="true" />
                                    {name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        )}
                        <td>
                          <span className={common.badge} data-tone={u.isActive !== false ? 'success' : 'neutral'}>
                            {u.isActive !== false ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button type="button" className={common.btnSecondary} onClick={() => openEditUser(u)}>
                              <Edit3 size={14} />
                              Edit
                            </button>
                            <button
                              type="button"
                              className={common.btnSecondary}
                              disabled={userBusy}
                              onClick={() => handleToggleUserActive(u)}
                            >
                              {u.isActive !== false ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              className={common.btnGhost}
                              style={{ color: 'var(--ub-danger)' }}
                              onClick={() => setDeleteUserTarget(u)}
                              aria-label={`Remove access for ${u.email}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <form onSubmit={handleAssignSubmit} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div className={common.fieldGroup} style={{ flex: '1 1 240px' }}>
              <label className={common.label} htmlFor="rbac-assign-email">Team Member Email</label>
              <input
                id="rbac-assign-email"
                type="email"
                list="rbac-staff-emails"
                className={common.input}
                placeholder="name@company.com"
                value={assignEmail}
                onChange={(e) => setAssignEmail(e.target.value)}
                required
              />
              <datalist id="rbac-staff-emails">
                {staff.filter((s) => s.email).map((s) => (
                  <option key={s.id} value={s.email}>{s.display_name}</option>
                ))}
              </datalist>
            </div>
            <div className={common.fieldGroup} style={{ minWidth: 200 }}>
              <label className={common.label} htmlFor="rbac-assign-role">Role</label>
              <select
                id="rbac-assign-role"
                className={common.select}
                value={assignRole}
                onChange={(e) => setAssignRole(e.target.value)}
              >
                {roleKeys.map((k) => (
                  <option key={k} value={k}>{formatRoleLabel(k)}</option>
                ))}
              </select>
            </div>
            <button type="submit" className={common.btnPrimary} disabled={assignBusy}>
              <UserPlus size={15} />
              Assign Role
            </button>
          </form>
        )}
      </div>

      {/* Roles & Permissions Matrix */}
      <div>
        <div className={common.sectionHeader} style={{ marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>Roles & Permissions Matrix</h3>
            <p className={common.subtitle} style={{ marginTop: 4 }}>
              Create custom roles, update permission sets, or delete unused custom roles. Built-in system roles remain protected from deletion.
            </p>
          </div>
          <button type="button" className={common.btnPrimary} onClick={openCreate}>
            <Plus size={16} />
            Add Role
          </button>
        </div>

        <div className={common.tableWrap}>
          <table className={common.table}>
            <thead>
              <tr>
                <th>Role</th>
                <th>Type</th>
                <th>Assigned Permissions</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(rbacMatrix).map(([key, perms]) => {
                const isSystem = SYSTEM_ROLES.has(key);
                const list = Array.isArray(perms) ? perms : [];
                return (
                  <tr key={key}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{formatRoleLabel(key)}</div>
                      <div className={common.mono} style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>{key}</div>
                    </td>
                    <td style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)' }}>
                      {isSystem ? 'System' : 'Custom'}
                    </td>
                    <td className={common.mono} style={{ fontSize: '0.75rem' }}>
                      {list.length ? list.join(' · ') : 'None assigned'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button type="button" className={common.btnSecondary} onClick={() => openEdit(key, list)}>
                          <Edit3 size={14} />
                          Edit
                        </button>
                        {!isSystem && (
                          <button
                            type="button"
                            className={common.btnGhost}
                            style={{ color: 'var(--ub-danger)' }}
                            onClick={() => setDeleteTarget(key)}
                            aria-label={`Delete role ${key}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Admin or Staff Branch Access Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUserEmail ? `Edit Access: ${userForm.name || editingUserEmail}` : 'Add Admin / Staff Access'}
        subtitle="Configure role, assigned locations, and optional extra permissions. Existing host login credentials are used."
        size="md"
      >
        <form onSubmit={handleSaveUser} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {userError && (
            <p className={common.errorText} style={{ margin: 0, fontSize: '0.8125rem' }}>{userError}</p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="rbac-user-name">Full Name</label>
              <input
                id="rbac-user-name"
                className={common.input}
                placeholder="e.g., Jordan Lee"
                value={userForm.name}
                onChange={(e) => setUserForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="rbac-user-email">Account Email <span className={common.requiredMark}>*</span></label>
              <input
                id="rbac-user-email"
                type="email"
                list="rbac-user-staff-emails"
                className={common.input}
                placeholder="jordan@business.com"
                disabled={Boolean(editingUserEmail)}
                value={userForm.email}
                onChange={(e) => setUserForm((p) => ({ ...p, email: e.target.value }))}
                required
              />
              <datalist id="rbac-user-staff-emails">
                {staff.filter((s) => s.email).map((s) => (
                  <option key={s.id} value={s.email}>{s.display_name}</option>
                ))}
              </datalist>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div className={common.fieldGroup}>
              <label className={common.label} htmlFor="rbac-user-role">Role <span className={common.requiredMark}>*</span></label>
              <select
                id="rbac-user-role"
                className={common.select}
                value={userForm.roleKey}
                onChange={(e) => setUserForm((p) => ({ ...p, roleKey: e.target.value }))}
              >
                {roleKeys.map((k) => (
                  <option key={k} value={k}>{formatRoleLabel(k)}</option>
                ))}
              </select>
            </div>
            <div className={common.fieldGroup}>
              <label className={common.label}>Account Status</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 38, fontSize: '0.875rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={userForm.isActive}
                  onChange={(e) => setUserForm((p) => ({ ...p, isActive: e.target.checked }))}
                />
                <span>{userForm.isActive ? 'Active — can access assigned locations' : 'Deactivated — blocked from access'}</span>
              </label>
            </div>
          </div>

          {!singleLocationMode && userForm.roleKey !== 'super_admin' && (
            <div className={common.fieldGroup}>
              <label className={common.label}>
                Authorized {branchPlural} {userRequiresBranches && <span className={common.requiredMark}>*</span>}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8, padding: 12, borderRadius: 'var(--ub-radius-md)', border: '1px solid var(--ub-border)', background: 'var(--ub-surface-subtle)' }}>
                {branches.length === 0 ? (
                  <span style={{ fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>No {branchPlural.toLowerCase()} created yet.</span>
                ) : (
                  branches.map((br) => (
                    <label key={br.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={userForm.branchIds.includes(Number(br.id))}
                        onChange={() => toggleUserBranch(br.id)}
                      />
                      <span>{br.name}{br.is_active === 0 ? ' (Archived)' : ''}</span>
                    </label>
                  ))
                )}
              </div>
              {userForm.roleKey === 'admin' && (
                <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                  Leave all unchecked to grant access across every {branchSingular.toLowerCase()} in this business.
                </span>
              )}
            </div>
          )}

          <div className={common.fieldGroup}>
            <label className={common.label}>Optional Extra Permission Overrides</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 200, overflowY: 'auto', padding: 12, borderRadius: 'var(--ub-radius-md)', border: '1px solid var(--ub-border)' }}>
              {PERMISSION_GROUPS.map((group) => (
                <div key={group.label}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--ub-text-subtle)', marginBottom: 4 }}>
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 6 }}>
                    {group.items.filter((it) => it.key !== '*').map((item) => (
                      <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8125rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={userForm.permissions.includes(item.key)}
                          onChange={() => toggleUserPermission(item.key)}
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
            <button type="button" className={common.btnSecondary} onClick={() => setUserModalOpen(false)}>Cancel</button>
            <button type="submit" className={common.btnPrimary} disabled={userBusy}>
              {userBusy ? 'Saving...' : editingUserEmail ? 'Save Changes' : 'Save Access'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Role Modal */}
      {modalOpen && (
        <div className={common.modalBackdrop} role="dialog" aria-modal="true" aria-label={isEditing ? 'Edit Role Permissions' : 'Create New Role'}>
          <form className={common.modalPanel} style={{ maxWidth: 640, maxHeight: '88vh', overflowY: 'auto' }} onSubmit={handleSaveRole}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 className={common.title} style={{ fontSize: '1.2rem' }}>
                  {isEditing ? `Edit Role: ${formatRoleLabel(roleKey)}` : 'Create New Role'}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8125rem', color: 'var(--ub-text-subtle)' }}>
                  Select the permissions granted to users assigned this role.
                </p>
              </div>
              <button type="button" className={common.btnGhost} onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>

            {formError && (
              <p className={common.errorText} style={{ marginBottom: 12, fontSize: '0.8125rem' }}>{formError}</p>
            )}

            <div className={common.fieldGroup} style={{ marginBottom: 16 }}>
              <label className={common.label} htmlFor="rbac-role-key">Role Key <span className={common.requiredMark}>*</span></label>
              <input
                id="rbac-role-key"
                className={common.input}
                placeholder="e.g., shift_lead, finance_viewer"
                value={roleKey}
                disabled={isEditing}
                onChange={(e) => setRoleKey(e.target.value)}
                required
              />
              {!isEditing && (
                <span style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                  Lowercase letters, numbers, and underscores only (automatically normalized).
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {PERMISSION_GROUPS.map((group) => (
                <div key={group.label} style={{ borderTop: '1px solid var(--ub-border)', paddingTop: 12 }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--ub-text-subtle)', marginBottom: 8 }}>
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 8 }}>
                    {group.items.map((item) => {
                      const lockedSuper = isEditing && roleKey === 'super_admin' && item.key === '*';
                      const checked = selectedPerms.includes('*') && item.key !== '*' ? true : selectedPerms.includes(item.key);
                      return (
                        <label key={item.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.875rem', cursor: lockedSuper ? 'not-allowed' : 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={lockedSuper || (selectedPerms.includes('*') && item.key !== '*')}
                            onChange={() => togglePerm(item.key)}
                            style={{ marginTop: 3 }}
                          />
                          <span>
                            <span style={{ display: 'block', fontWeight: 500 }}>{item.label}</span>
                            <span className={common.mono} style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)' }}>{item.key}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className={common.btnSecondary} onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="submit" className={common.btnPrimary} disabled={busy}>
                {busy ? 'Saving...' : isEditing ? 'Save Permissions' : 'Create Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete role "${formatRoleLabel(deleteTarget)}"?`}
        message="This removes the custom role and any team member assignments referencing it. Existing built-in roles are not affected."
        confirmLabel="Delete Role"
        destructive
        loading={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        title={`Remove access for "${deleteUserTarget?.email}"?`}
        message="This removes their booking role and branch assignment override immediately."
        confirmLabel="Remove Access"
        destructive
        loading={userBusy}
        onConfirm={handleConfirmDeleteUser}
        onCancel={() => setDeleteUserTarget(null)}
      />
    </div>
  );
}
