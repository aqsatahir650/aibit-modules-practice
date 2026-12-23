export function createAdminServices(http) {
  const buildQs = (params = {}) => {
    const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined);
    if (!entries.length) return '';
    return `?${new URLSearchParams(entries).toString()}`;
  };

  return {
    getAdminConfig: async () => {
      try {
        return await http.get('/admin/config');
      } catch (err) {
        if (err?.status === 404) {
          return http.get('/config');
        }
        throw err;
      }
    },
    getAdminMe: async () => {
      try {
        return await http.get('/admin/me');
      } catch (err) {
        if (err?.status === 404) {
          return http.get('/me');
        }
        throw err;
      }
    },
    getAdminHealth: () => http.get('/admin/health'),

    // Users
    listUsers: (params = {}) => http.get(`/admin/users${buildQs(params)}`),
    getUser: (userId) => http.get(`/admin/users/${userId}`),
    approveUser: (userId) => http.post(`/admin/users/${userId}/approve`),
    activateUser: (userId) => http.post(`/admin/users/${userId}/activate`),
    suspendUser: (userId, reason = null) => http.post(`/admin/users/${userId}/suspend`, { reason }),
    deactivateUser: (userId) => http.post(`/admin/users/${userId}/deactivate`),
    updateVerificationStatus: (userId, payload) => http.patch(`/admin/users/${userId}/verification`, payload),
    assignUserRoles: (userId, roles) => http.put(`/admin/users/${userId}/roles`, { roles }),
    revokeUserSessions: (userId) => http.post(`/admin/users/${userId}/revoke-sessions`),

    // Roles & Permissions
    listRoles: () => http.get('/admin/roles'),
    createRole: (payload) => http.post('/admin/roles', payload),
    updateRole: (roleId, payload) => http.patch(`/admin/roles/${roleId}`, payload),
    setRolePermissions: (roleId, permissions) => http.put(`/admin/roles/${roleId}/permissions`, { permissions }),
    listPermissions: () => http.get('/admin/permissions'),
    createPermission: (payload) => http.post('/admin/permissions', payload),

    // Invitations
    listInvitations: (params = {}) => http.get(`/admin/invitations${buildQs(params)}`),
    createInvitation: (payload) => http.post('/admin/invitations', payload),
    revokeInvitation: (invitationId) => http.delete(`/admin/invitations/${invitationId}`),

    // Audit Logs
    listAuditLogs: (params = {}) => http.get(`/admin/audit-logs${buildQs(params)}`),

    // Authorized Auth Settings
    getAuthSettings: () => http.get('/admin/settings'),
    updateAuthSettings: (patch) => http.patch('/admin/settings', patch),
  };
}
