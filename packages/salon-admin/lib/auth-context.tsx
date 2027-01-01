'use client';

import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { Profile } from './database.types';
import { api, tokenStore } from './api-client';
import type { AdminActor, AuthUser } from './auth-user';

export type { AdminActor, AuthUser } from './auth-user';
import {
  DEMO_CAMPAIGN_ENABLED,
  DEMO_MODE_CHANGE_EVENT,
  DEMO_AUTH_USER,
  DEMO_PROFILE,
  isDemoMode,
  exitDemoMode,
  enterDemoMode,
  bootstrapDemoReadSession,
  teardownDemoReadSession,
  signInDemoAdmin,
} from './demo';

interface AuthContextType {
  user: AuthUser | null;
  profile: Profile | null;
  actor: AdminActor | null;
  loading: boolean;
  isDemo: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  startDemo: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function applyDemoAuth(
  setUser: (u: AuthUser | null) => void,
  setProfile: (p: Profile | null) => void,
  setActor: (a: AdminActor | null) => void
) {
  setUser(DEMO_AUTH_USER);
  setProfile(DEMO_PROFILE);
  setActor({
    userId: DEMO_AUTH_USER.id,
    email: DEMO_AUTH_USER.email || 'demo@salonadmin.local',
    role: 'admin',
    adminType: 'super_admin',
    salonId: null,
    audience: 'admin',
    accountStatus: 'active',
  });
}

function toUser(actor: AdminActor, profile?: Record<string, any> | null): AuthUser {
  const first = profile?.first_name || '';
  const last = profile?.last_name || '';
  const fullName = `${first} ${last}`.trim();
  return {
    id: actor.userId,
    email: actor.email || profile?.email || null,
    phone: profile?.mobile || null,
    user_metadata: {
      full_name: fullName || actor.email?.split('@')[0] || 'Admin',
      first_name: first || 'Admin',
      last_name: last || 'User',
      avatar_url: profile?.profile_image_url || null,
    },
  };
}

function toProfile(actor: AdminActor, payload: any): Profile {
  const profile = payload?.profile || {};
  const admin = payload?.admin || {};
  const user = payload?.user || {};
  const metadataFullName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
  const [metaFirst = '', ...metaRest] = metadataFullName.split(/\s+/).filter(Boolean);
  return {
    id: actor.userId,
    first_name: profile.first_name || metaFirst || 'Admin',
    last_name: profile.last_name || metaRest.join(' ') || 'User',
    email: user.email || admin.email || actor.email,
    role: 'admin',
    mobile: admin.mobile || profile.mobile || null,
    country_code: admin.country_code || profile.country_code || null,
    date_of_birth: admin.date_of_birth || profile.date_of_birth || null,
    gender: admin.gender || profile.gender || null,
    profile_image_url: admin.profile_image_url || profile.profile_image_url || null,
    created_at: admin.created_at || profile.created_at || null,
    updated_at: admin.updated_at || profile.updated_at || null,
  };
}

function asActor(raw: any): AdminActor | null {
  if (!raw?.userId) return null;
  return {
    userId: raw.userId,
    email: raw.email,
    role: raw.role,
    adminType: raw.adminType ?? null,
    salonId: raw.salonId ?? null,
    audience: raw.audience,
    accountStatus: raw.accountStatus,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [actor, setActor] = useState<AdminActor | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDemo, setIsDemo] = useState(false);

  const syncDemoState = useCallback(() => {
    const active = DEMO_CAMPAIGN_ENABLED && isDemoMode();
    setIsDemo(active);
    if (active && !tokenStore.getAccessToken()) {
      applyDemoAuth(setUser, setProfile, setActor);
      setLoading(false);
    }
    return active;
  }, []);

  const hydrateSession = useCallback(async () => {
    if (!tokenStore.getAccessToken()) {
      setUser(null);
      setProfile(null);
      setActor(null);
      setLoading(false);
      return;
    }

    try {
      const [me, profilePayload] = await Promise.all([api.me(), api.profile()]);
      const nextActor = asActor(me);
      if (!nextActor || nextActor.role !== 'admin') {
        tokenStore.clear();
        setUser(null);
        setProfile(null);
        setActor(null);
        return;
      }
      const payload = profilePayload as any;
      setActor(nextActor);
      setUser(toUser(nextActor, payload?.profile));
      setProfile(toProfile(nextActor, payload));
    } catch {
      tokenStore.clear();
      setUser(null);
      setProfile(null);
      setActor(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (syncDemoState() && !tokenStore.getAccessToken()) {
      void bootstrapDemoReadSession().then(() => {
        if (tokenStore.getAccessToken()) {
          void hydrateSession();
        }
      });
      return;
    }

    void hydrateSession();

    const onDemoChange = () => {
      if (syncDemoState() && !tokenStore.getAccessToken()) {
        void bootstrapDemoReadSession().then(() => {
          if (tokenStore.getAccessToken()) void hydrateSession();
        });
        return;
      }
      void hydrateSession();
    };

    window.addEventListener(DEMO_MODE_CHANGE_EVENT, onDemoChange);
    return () => window.removeEventListener(DEMO_MODE_CHANGE_EVENT, onDemoChange);
  }, [hydrateSession, syncDemoState]);

  async function signIn(email: string, password: string) {
    if (isDemoMode()) {
      throw new Error('Already in demo mode. Exit demo to sign in with a real account.');
    }
    const data = await api.login(email, password);
    const nextActor = asActor(data.actor);
    if (!nextActor || nextActor.role !== 'admin') {
      await api.logout();
      throw new Error('This email is a customer account, not an admin login. Create a manager on the branch first.');
    }
    await hydrateSession();
  }

  async function signOut() {
    if (isDemoMode()) {
      await teardownDemoReadSession();
      exitDemoMode();
      setUser(null);
      setProfile(null);
      setActor(null);
      setIsDemo(false);
      return;
    }
    await api.logout();
    setUser(null);
    setProfile(null);
    setActor(null);
  }

  async function resetPassword(email: string) {
    await api.forgotPassword(email.trim().toLowerCase());
  }

  async function refreshProfile() {
    if (isDemoMode() && !tokenStore.getAccessToken()) {
      setProfile(DEMO_PROFILE);
      return;
    }
    await hydrateSession();
  }

  async function startDemo() {
    if (!DEMO_CAMPAIGN_ENABLED) return;

    enterDemoMode();
    applyDemoAuth(setUser, setProfile, setActor);
    setIsDemo(true);
    setLoading(false);

    await signInDemoAdmin();
    if (tokenStore.getAccessToken()) {
      await hydrateSession();
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        actor,
        loading,
        isDemo,
        signIn,
        signOut,
        resetPassword,
        refreshProfile,
        startDemo,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
