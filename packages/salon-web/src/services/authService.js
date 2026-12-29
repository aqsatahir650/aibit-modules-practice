import { validateDateOfBirth } from "../utils/validation";
import { api, getApiTokens, clearApiTokens, ensureValidSession } from "./apiClient";

export const GOOGLE_WEB_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

function toUser(actor, profile) {
  const lastProvider = localStorage.getItem("last_auth_provider");
  const hasPassword = actor?.hasPassword !== undefined
    ? Boolean(actor.hasPassword)
    : (lastProvider === "google" ? false : lastProvider === "email" ? true : undefined);

  return {
    id: actor.userId || actor.id,
    email: actor.email,
    hasPassword,
    provider: actor.provider || lastProvider,
    user_metadata: {
      role: actor.role,
      first_name: profile?.first_name,
      last_name: profile?.last_name,
      mobile: profile?.mobile,
      date_of_birth: profile?.date_of_birth,
      gender: profile?.gender,
      account_status: actor.accountStatus,
      hasPassword,
      provider: actor.provider || lastProvider,
    },
  };
}

function toSession(tokens, actor, profile) {
  return {
    access_token: tokens.accessToken || getApiTokens().access,
    refresh_token: tokens.refreshToken || getApiTokens().refresh,
    user: toUser(actor, profile),
  };
}

export const isUserAdmin = async (userId, actor) => {
  if (actor) return actor.role === "admin";
  if (!userId) return false;
  try {
    const me = await api.me();
    return me.role === "admin" && me.userId === userId;
  } catch {
    return false;
  }
};

export const isWebCustomer = async () => {
  try {
    const me = await api.me();
    return me.role === "customer";
  } catch {
    return false;
  }
};

export const signUpWebCustomer = async (userData) => {
  try {
    const email = String(userData.email || "").trim().toLowerCase();
    if (!email) return { success: false, error: "Email is required." };
    const dobValidation = validateDateOfBirth(userData.dateOfBirth, { minAge: 0, required: true });
    if (!dobValidation.isValid) return { success: false, error: dobValidation.message };

    const result = await api.register({
      email,
      password: userData.password,
      firstName: userData.firstName,
      lastName: userData.lastName,
      mobile: userData.mobile,
      countryCode: userData.countryCode,
      dateOfBirth: userData.dateOfBirth,
      gender: userData.gender,
    });

    // Backend skipped verification (no SMTP / REQUIRE_EMAIL_VERIFICATION=false)
    if (result?.verified || result?.delivery === "skipped") {
      return { success: true, needsVerification: false, verified: true, email };
    }

    // Do not auto-verify with exposed tokens — user must enter the emailed code
    return {
      success: true,
      needsVerification: true,
      needsEmailConfirmation: true,
      email,
      verificationToken: result.verificationToken || null,
      cooldownSeconds: result?.cooldownSeconds ?? null,
    };
  } catch (error) {
    return { success: false, error: error.message || "Sign up failed" };
  }
};

export const verifySignupOtp = async (email, token) => {
  try {
    const value = String(token || "").trim();
    if (!value) return { success: false, error: "Verification code is missing." };
    await api.verifyEmail(value, email);
    return { success: true, email };
  } catch (error) {
    return { success: false, error: error.message || "Verification failed" };
  }
};

export const resendSignupOtp = async (email) => {
  try {
    const target = String(email || "").trim().toLowerCase();
    if (!target) return { success: false, error: "Email is required." };
    const res = await api.resendVerification(target);
    return { success: true, cooldownSeconds: res?.cooldownSeconds ?? null };
  } catch (error) {
    return {
      success: false,
      error: error.message || "Failed to resend code",
      cooldownSeconds: error.details?.cooldownSeconds ?? error.details?.retryAfter ?? null,
    };
  }
};

export const completeSignupProfile = async () => {
  try {
    const data = await api.profile();
    return { success: true, profile: data.profile };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const signInWebCustomer = async (email, password) => {
  try {
    const data = await api.login(String(email).trim().toLowerCase(), password);
    if (data.actor?.role === "admin") {
      await api.logout();
      return { success: false, error: "Admin accounts cannot use the customer site." };
    }
    localStorage.setItem("last_auth_provider", "email");
    const packed = await api.profile();
    return {
      success: true,
      user: toUser(data.actor, packed.profile),
      session: toSession(data, data.actor, packed.profile),
      profile: packed.profile,
      role: "customer",
    };
  } catch (error) {
    const errorMsg = error.message || "Invalid email or password";
    if (errorMsg.includes("verify your email")) {
      return { success: false, error: errorMsg, isEmailNotConfirmed: true };
    }
    return { success: false, error: errorMsg };
  }
};

export function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (src.includes("accounts.google.com/gsi/client") && window.google?.accounts?.id) {
      return resolve();
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (src.includes("accounts.google.com/gsi/client")) {
        if (window.google?.accounts?.id) return resolve();
        const checkInterval = setInterval(() => {
          if (window.google?.accounts?.id) {
            clearInterval(checkInterval);
            resolve();
          }
        }, 50);
        setTimeout(() => {
          clearInterval(checkInterval);
          resolve();
        }, 4000);
        return;
      }
      return resolve();
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export const signInWithGoogleWeb = async (idToken) => {
  try {
    let credential = idToken;
    let accessToken = null;

    if (!credential) {
      await loadScript("https://accounts.google.com/gsi/client");
      if (window.google?.accounts?.oauth2) {
        accessToken = await new Promise((resolve, reject) => {
          let settled = false;
          try {
            const client = window.google.accounts.oauth2.initTokenClient({
              client_id: GOOGLE_WEB_CLIENT_ID,
              scope: "openid email profile",
              callback: (response) => {
                if (settled) return;
                settled = true;
                if (response.error) {
                  reject(new Error(response.error_description || response.error));
                } else if (!response.access_token) {
                  reject(new Error("No access token returned from Google"));
                } else {
                  resolve(response.access_token);
                }
              },
              error_callback: (err) => {
                if (settled) return;
                settled = true;
                reject(new Error(err?.message || "Google sign-in popup was cancelled"));
              },
            });
            client.requestAccessToken({ prompt: "select_account" });
          } catch (err) {
            settled = true;
            reject(err);
          }
        });
      } else if (window.google?.accounts?.id) {
        credential = await new Promise((resolve, reject) => {
          let settled = false;
          window.google.accounts.id.initialize({
            client_id: GOOGLE_WEB_CLIENT_ID,
            callback: (response) => {
              if (settled) return;
              settled = true;
              resolve(response.credential);
            },
            auto_select: false,
          });
          window.google.accounts.id.prompt((notification) => {
            if (settled) return;
            if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
              settled = true;
              reject(new Error("Google sign-in was closed"));
            }
          });
        });
      } else {
        throw new Error("Google Identity Service is not loaded");
      }
    }

    const payload = accessToken
      ? { provider: "google", accessToken }
      : { provider: "google", idToken: credential };

    const data = await api.oauth(payload);
    localStorage.setItem("last_auth_provider", "google");
    const packed = await api.profile();
    return {
      success: true,
      user: toUser(data.actor, packed.profile),
      session: toSession(data, data.actor, packed.profile),
      profile: packed.profile,
      role: "customer",
    };
  } catch (error) {
    return { success: false, error: error.message || "Google sign-in failed" };
  }
};

export const signInWithFacebookWeb = async () => {
  try {
    const appId = import.meta.env.VITE_FACEBOOK_APP_ID;
    if (!appId) return { success: false, error: "Facebook login is not configured." };
    await loadScript("https://connect.facebook.net/en_US/sdk.js");
    await new Promise((resolve) => {
      window.FB.init({ appId, cookie: true, xfbml: false, version: "v21.0" });
      resolve();
    });
    const accessToken = await new Promise((resolve, reject) => {
      window.FB.login((response) => {
        if (response.authResponse?.accessToken) resolve(response.authResponse.accessToken);
        else reject(new Error("Facebook sign-in was cancelled"));
      }, { scope: "email,public_profile" });
    });
    const data = await api.oauth({ provider: "facebook", accessToken });
    const packed = await api.profile();
    return {
      success: true,
      user: toUser(data.actor, packed.profile),
      session: toSession(data, data.actor, packed.profile),
      profile: packed.profile,
      role: "customer",
    };
  } catch (error) {
    return { success: false, error: error.message || "Facebook sign-in failed" };
  }
};

export const processOAuthCallbackWeb = async () => ({ success: true });

export const getOrCreateProfile = async () => {
  const data = await api.profile();
  return data.profile;
};

export const getCurrentWebProfile = async () => {
  try {
    const data = await api.profile();
    return data.profile;
  } catch {
    return null;
  }
};

export const signOutWeb = async () => {
  localStorage.removeItem("last_auth_provider");
  await api.logout();
  return { success: true };
};

export const resetPasswordWeb = async (email) => {
  try {
    const data = await api.forgotPassword(String(email).trim().toLowerCase());
    if (data.resetToken) sessionStorage.setItem("api_reset_token", data.resetToken);
    return { success: true, resetToken: data.resetToken, cooldownSeconds: data?.cooldownSeconds ?? null };
  } catch (error) {
    return {
      success: false,
      error: error.message,
      cooldownSeconds: error.details?.cooldownSeconds ?? error.details?.retryAfter ?? null,
    };
  }
};

export const updatePasswordWeb = async (password, token) => {
  try {
    const value = token || sessionStorage.getItem("api_reset_token");
    if (value) {
      await api.resetPassword(value, password);
      sessionStorage.removeItem("api_reset_token");
      localStorage.setItem("last_auth_provider", "email");
      return { success: true };
    }
    await api.changePassword(undefined, password);
    localStorage.setItem("last_auth_provider", "email");
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const reactivateAccount = async (email, password) => signInWebCustomer(email, password);

export const deactivateAccount = async (password = '') => {
  try {
    if (password) {
      await api.deleteAccount(password);
    } else {
      // If no password provided (e.g. OAuth-only account), attempt deleteAccount with fallback
      try {
        await api.deleteAccount('');
      } catch {
        await api.updateProfile({ account_status: 'inactive' });
      }
    }
    try {
      await api.logout();
    } catch {
      // Ignore logout errors if session/token was already revoked by backend deletion
    }
    clearApiTokens();
    try {
      const { clearBookingLocalState } = await import('../utils/clearBookingLocalState');
      clearBookingLocalState();
    } catch {
      // ignore storage failures
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const getWebAuthState = async () => {
  // Cold start / resume: refresh access if needed (do not force login while refresh works).
  const sessionOk = await ensureValidSession().catch(() => false);
  let tokens = getApiTokens();
  if (!sessionOk && !tokens.access && !tokens.refresh) {
    return {
      isAuthenticated: false,
      transientError: false,
      user: null,
      session: null,
      profile: null,
      role: null,
    };
  }
  // Refresh may still be in flight in another tab — wait briefly for access.
  if (!tokens.access && tokens.refresh) {
    await new Promise((r) => setTimeout(r, 350));
    tokens = getApiTokens();
  }
  if (!tokens.access) {
    return {
      isAuthenticated: false,
      // Tokens still present (refresh only) — caller must not hard-logout.
      transientError: !!tokens.refresh,
      user: null,
      session: null,
      profile: null,
      role: null,
    };
  }
  try {
    const actor = await api.me();
    if (actor.role === "admin") {
      await api.logout();
      return {
        isAuthenticated: false,
        transientError: false,
        user: null,
        session: null,
        profile: null,
        role: null,
      };
    }
    const packed = await api.profile();
    const latest = getApiTokens();
    return {
      isAuthenticated: true,
      transientError: false,
      user: toUser(actor, packed.profile),
      session: toSession(
        { accessToken: latest.access, refreshToken: latest.refresh },
        actor,
        packed.profile
      ),
      profile: packed.profile,
      role: "customer",
    };
  } catch {
    const latest = getApiTokens();
    return {
      isAuthenticated: false,
      // Keep session alive across tabs when profile/me blips but tokens remain.
      transientError: !!(latest.access || latest.refresh),
      user: null,
      session: null,
      profile: null,
      role: null,
    };
  }
};
