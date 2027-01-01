/**
 * Configurable Client Auth Interface.
 * Host apps wire AiBit's existing JWT/session auth state here instead of creating duplicate login forms.
 */
export function createBookingAuthAdapter(custom = {}) {
  return {
    getCurrentUser: custom.getCurrentUser || (() => null),
    getHeaders: custom.getHeaders || (() => ({})),
    hasRole:
      custom.hasRole ||
      ((roles = []) => {
        const user = (custom.getCurrentUser ? custom.getCurrentUser() : null) || null;
        if (!user) return false;
        const userRoles = Array.isArray(user.roles) ? user.roles : user.role ? [user.role] : [];
        return roles.some((r) => userRoles.includes(r));
      }),
    onAuthRequired: custom.onAuthRequired || null,
  };
}
