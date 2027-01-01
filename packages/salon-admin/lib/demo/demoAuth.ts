import type { Profile } from '@/lib/database.types';
import type { AuthUser } from '@/lib/auth-user';

/** Stable demo user id — never exists in production auth. */
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

export const DEMO_AUTH_USER: AuthUser = {
  id: DEMO_USER_ID,
  email: 'demo@salonadmin.local',
  phone: '+10000000000',
  user_metadata: {
    full_name: 'Demo Admin',
    first_name: 'Demo',
    last_name: 'Admin',
    avatar_url: null,
  },
};

export const DEMO_PROFILE: Profile = {
  id: DEMO_USER_ID,
  first_name: 'Demo',
  last_name: 'Admin',
  email: 'demo@salonadmin.local',
  role: 'admin',
  mobile: '+10000000000',
  country_code: 'US',
  date_of_birth: null,
  gender: null,
  profile_image_url: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/** Admin row returned for demo user permission checks (e.g. super_admin page). */
export const DEMO_ADMIN_RECORD = {
  user_id: DEMO_USER_ID,
  email: 'demo@salonadmin.local',
  admin_type: 'super_admin' as const,
  mobile: '+10000000000',
  country_code: 'US',
  date_of_birth: null,
  gender: null,
  profile_image_url: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export function getDemoSession() {
  return {
    access_token: 'demo-access-token',
    refresh_token: 'demo-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer' as const,
    user: DEMO_AUTH_USER,
  };
}
