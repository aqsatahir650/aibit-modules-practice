import { useCallback, useEffect, useState } from 'react';
import { useAuthAdminContext } from '../context/AdminAuthContext.jsx';
import { useAdminThemeContext } from '../context/AdminThemeContext.jsx';

export function useAuthAdmin() {
  return useAuthAdminContext();
}

export function useAdminTheme() {
  return useAdminThemeContext();
}

export function useAdminFeature(featureId) {
  const { features, serverConfig } = useAuthAdminContext();
  if (serverConfig?.admin?.enabled === false) return false;
  return Boolean(features?.[featureId]);
}

export function useAdminPermissions() {
  const { user, adminConfig } = useAuthAdminContext();
  const roles = user?.roles || [];
  const permissions = user?.permissions || [];

  const hasPermission = useCallback(
    (perm) => {
      if (!perm) return true;
      if (roles.includes('super_admin')) return true;
      return permissions.includes(perm);
    },
    [roles, permissions],
  );

  const hasAllPermissions = useCallback(
    (list = []) => list.every((p) => hasPermission(p)),
    [hasPermission],
  );

  return {
    roles,
    permissions,
    permissionKeys: adminConfig.permissions,
    hasPermission,
    hasAllPermissions,
  };
}

export function useAdminUsers(initialQuery = {}) {
  const { services, adminConfig } = useAuthAdminContext();
  const [query, setQuery] = useState({
    search: '',
    status: '',
    verified: '',
    roleSlug: '',
    sortBy: 'created_at',
    sortDir: 'desc',
    page: 1,
    pageSize: adminConfig.pagination.pageSize || 15,
    ...initialQuery,
  });
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchUsers = useCallback(
    async (override = null) => {
      const activeQuery = override || query;
      setLoading(true);
      setError(null);
      try {
        const res = await services.listUsers(activeQuery);
        setUsers(res.items || []);
        setTotal(Number(res.total || 0));
        return res;
      } catch (err) {
        setError(err?.message || 'Unable to load users.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [services, query],
  );

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  return {
    users,
    total,
    query,
    setQuery,
    loading,
    error,
    setError,
    reload: fetchUsers,
  };
}

export function useAdminRoles() {
  const { services } = useAuthAdminContext();
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.listRoles();
      setRoles(res.roles || []);
      return res.roles || [];
    } catch (err) {
      setError(err?.message || 'Unable to load roles.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [services]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { roles, loading, error, setError, reload };
}

export function useAdminPermissionsCatalog() {
  const { services } = useAuthAdminContext();
  const [permissions, setPermissions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.listPermissions();
      setPermissions(res.permissions || []);
      return res.permissions || [];
    } catch (err) {
      setError(err?.message || 'Unable to load permissions.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [services]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { permissions, loading, error, setError, reload };
}

export function useAdminInvitations(initialQuery = {}) {
  const { services } = useAuthAdminContext();
  const [query, setQuery] = useState({ status: '', search: '', ...initialQuery });
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.listInvitations(query);
      setInvitations(res.invitations || []);
      return res.invitations || [];
    } catch (err) {
      setError(err?.message || 'Unable to load invitations.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [services, query]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { invitations, query, setQuery, loading, error, setError, reload };
}

export function useAdminAuditLogs(initialQuery = {}) {
  const { services } = useAuthAdminContext();
  const [query, setQuery] = useState({
    search: '',
    eventType: '',
    severity: '',
    sortDir: 'desc',
    page: 1,
    pageSize: 20,
    ...initialQuery,
  });
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.listAuditLogs(query);
      setLogs(res.logs || []);
      setTotal(Number(res.total ?? (res.logs || []).length));
      return res;
    } catch (err) {
      setError(err?.message || 'Unable to load security audit logs.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [services, query]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { logs, total, query, setQuery, loading, error, reload };
}

export function useAdminAuthSettings() {
  const { services } = useAuthAdminContext();
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.getAuthSettings();
      setSettings(res.settings || null);
      return res.settings || null;
    } catch (err) {
      setError(err?.message || 'Unable to load authentication settings.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [services]);

  const updateSettings = useCallback(
    async (patch) => {
      setSaving(true);
      setError(null);
      try {
        const res = await services.updateAuthSettings(patch);
        setSettings(res.settings || null);
        return res.settings;
      } catch (err) {
        setError(err?.message || 'Failed to update authentication settings.');
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [services],
  );

  useEffect(() => {
    reload();
  }, [reload]);

  return { settings, loading, saving, error, setError, reload, updateSettings };
}
