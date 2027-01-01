import { formatDisplayPhone } from '@/lib/phone-utils';
import type { AppointmentWithDetails } from '@/lib/database.types';

export type AuthUserDisplay = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  avatar_url?: string | null;
};

export type AuthNamesMap = Record<string, AuthUserDisplay>;

export function splitDisplayName(fullName: string): { first_name: string | null; last_name: string | null } {
  const trimmed = fullName.trim();
  if (!trimmed) return { first_name: null, last_name: null };

  if (trimmed.includes(' ')) {
    const parts = trimmed.split(/\s+/).filter(Boolean);
    return { first_name: parts[0] || null, last_name: parts.slice(1).join(' ') || null };
  }

  const spaced = trimmed.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (spaced.includes(' ')) {
    const parts = spaced.split(/\s+/).filter(Boolean);
    return { first_name: parts[0] || null, last_name: parts.slice(1).join(' ') || null };
  }

  return { first_name: trimmed, last_name: null };
}

export function parseAuthUserToDisplay(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): AuthUserDisplay {
  const meta = user.user_metadata || {};
  const metaFirst = typeof meta.first_name === 'string' ? meta.first_name : null;
  const metaLast = typeof meta.last_name === 'string' ? meta.last_name : null;
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    '';

  let first_name = metaFirst;
  let last_name = metaLast;
  if (!first_name && !last_name && fullName) {
    const split = splitDisplayName(fullName);
    first_name = split.first_name;
    last_name = split.last_name;
  }

  const email =
    (typeof meta.email === 'string' && meta.email) ||
    user.email ||
    null;

  const avatar_url =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;

  return { first_name, last_name, email, avatar_url };
}

function getWalkinContact(appointment: AppointmentWithDetails): any | null {
  const contact = (appointment as any).walkin_contact;
  if (!contact) return null;
  if (typeof contact === 'string') {
    try {
      return JSON.parse(contact);
    } catch {
      return null;
    }
  }
  return contact;
}

function getUserId(appointment: AppointmentWithDetails): string | null {
  return (appointment as any).user_id || (appointment as any).profile_id || null;
}

export function getCustomerDisplayName(
  appointment: AppointmentWithDetails,
  authNamesMap: AuthNamesMap = {}
): string {
  const profile = (appointment as any).profiles;
  const walkin = getWalkinContact(appointment);
  const userId = getUserId(appointment);
  const auth = userId ? authNamesMap[userId] : undefined;

  const profileName = `${profile?.first_name || ''} ${profile?.last_name || ''}`.trim();
  if (profileName) return profileName;

  const authName = `${auth?.first_name || ''} ${auth?.last_name || ''}`.trim();
  if (authName) return authName;

  const walkinName = `${walkin?.first_name || ''} ${walkin?.last_name || ''}`.trim();
  if (walkinName) return walkinName;

  if (profile?.email) return profile.email;
  if (auth?.email) return auth.email;
  if (walkin?.email) return walkin.email;
  if (walkin?.phone) return walkin.phone;

  return 'Customer';
}

export function getCustomerContactDetails(
  appointment: AppointmentWithDetails,
  authNamesMap: AuthNamesMap = {}
): { phone: string | null; email: string | null } {
  const profile = (appointment as any).profiles;
  const walkin = getWalkinContact(appointment);
  const userId = getUserId(appointment);
  const auth = userId ? authNamesMap[userId] : undefined;

  return {
    phone:
      formatDisplayPhone(profile?.country_code, profile?.mobile) ||
      formatDisplayPhone(null, walkin?.phone) ||
      null,
    email: profile?.email || walkin?.email || auth?.email || null,
  };
}

export function getCustomerContactLabel(
  appointment: AppointmentWithDetails,
  authNamesMap: AuthNamesMap = {}
): string {
  const { phone, email } = getCustomerContactDetails(appointment, authNamesMap);
  return phone || email || 'No contact';
}

export function collectUserIdsNeedingAuthDisplay(
  appointments: Array<{ profiles?: any; user_id?: string | null; profile_id?: string | null }>
): string[] {
  const ids = new Set<string>();
  appointments.forEach((appt) => {
    const profile = appt.profiles;
    const userId = appt.user_id || appt.profile_id;
    if (!profile || !userId) return;
    const needsName = !profile.first_name && !profile.last_name;
    const needsEmail = !profile.email;
    const needsPhone = !profile.mobile;
    if (needsName || needsEmail || needsPhone) ids.add(userId);
  });
  return Array.from(ids);
}

export async function fetchAuthNamesMap(_userIds: string[]): Promise<AuthNamesMap> {
  return {};
}
