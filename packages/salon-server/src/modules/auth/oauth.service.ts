import { createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { errors } from "../../common/errors/app-error.js";
import { env } from "../../config/env.js";

export type OAuthProvider = "google" | "apple" | "facebook";

export type OAuthIdentity = {
  provider: OAuthProvider;
  subject: string;
  email: string;
  emailVerified: boolean;
  firstName?: string;
  lastName?: string;
};

type GoogleTokenInfo = {
  aud?: string;
  azp?: string;
  audience?: string;
  sub?: string;
  user_id?: string;
  email?: string;
  email_verified?: string | boolean;
  verified_email?: string | boolean;
  given_name?: string;
  family_name?: string;
};

type FacebookProfile = {
  id?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
};

type AppleJwk = { kid: string; n: string; e: string; kty: string };

const googleClientIds = env.GOOGLE_CLIENT_IDS.split(",").map((s) => s.trim()).filter(Boolean);
const appleBundleIds = env.APPLE_BUNDLE_IDS.split(",").map((s) => s.trim()).filter(Boolean);

export async function verifyOAuthIdentity(input: {
  provider: OAuthProvider;
  idToken?: string;
  accessToken?: string;
}): Promise<OAuthIdentity> {
  if (input.provider === "google") return verifyGoogle(input);
  if (input.provider === "apple") return verifyApple(input.idToken || input.accessToken);
  return verifyFacebook(input.accessToken || input.idToken);
}

function looksLikeJwt(token: string): boolean {
  return token.split(".").length === 3;
}

function googleAudienceAllowed(payload: GoogleTokenInfo): boolean {
  if (!googleClientIds.length) return false;
  const candidates = [payload.aud, payload.audience, payload.azp].filter(Boolean).map(String);
  if (!candidates.length) return false;
  return candidates.some((id) => googleClientIds.includes(id));
}

async function googleUserInfo(accessToken: string): Promise<Partial<GoogleTokenInfo>> {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return {};
  return (await response.json()) as GoogleTokenInfo;
}

/**
 * Web GIS may send either:
 * - idToken (JWT credential from One Tap / button), or
 * - accessToken (from oauth2.initTokenClient / requestAccessToken) — salon.aibitsoft.com uses this.
 * Always validating with ?id_token= rejects access tokens → "Google token is invalid".
 */
async function verifyGoogle(input: { idToken?: string; accessToken?: string }): Promise<OAuthIdentity> {
  const token = input.idToken || input.accessToken;
  if (!token) throw errors.validation("Google idToken is required");

  const preferAccess =
    Boolean(input.accessToken && !input.idToken) || (Boolean(token) && !looksLikeJwt(token));

  let payload: GoogleTokenInfo;
  if (preferAccess) {
    const response = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
    );
    if (!response.ok) throw errors.unauthorized("Google token is invalid");
    payload = (await response.json()) as GoogleTokenInfo;
    if (!payload.email || !(payload.sub || payload.user_id)) {
      payload = { ...payload, ...(await googleUserInfo(token)) };
    }
  } else {
    const response = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
    );
    if (!response.ok) {
      // Fallback: some clients still put an access token in idToken.
      const accessResponse = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
      );
      if (!accessResponse.ok) throw errors.unauthorized("Google token is invalid");
      payload = (await accessResponse.json()) as GoogleTokenInfo;
      if (!payload.email || !(payload.sub || payload.user_id)) {
        payload = { ...payload, ...(await googleUserInfo(token)) };
      }
    } else {
      payload = (await response.json()) as GoogleTokenInfo;
    }
  }

  const subject = String(payload.sub || payload.user_id || "");
  const email = String(payload.email || "").toLowerCase();
  if (!subject || !email) throw errors.unauthorized("Google token is missing email");
  if (!googleAudienceAllowed(payload)) {
    throw errors.unauthorized("Google token audience is not allowed");
  }

  const emailVerified =
    payload.email_verified === true ||
    payload.email_verified === "true" ||
    payload.verified_email === true ||
    payload.verified_email === "true";

  return {
    provider: "google",
    subject,
    email,
    emailVerified,
    firstName: payload.given_name,
    lastName: payload.family_name,
  };
}

async function verifyApple(token?: string): Promise<OAuthIdentity> {
  if (!token) throw errors.validation("Apple idToken is required");
  const decoded = jwt.decode(token, { complete: true });
  if (!decoded || typeof decoded === "string" || !decoded.header.kid) {
    throw errors.unauthorized("Apple token is invalid");
  }
  const keysResponse = await fetch("https://appleid.apple.com/auth/keys");
  if (!keysResponse.ok) throw errors.external("Could not load Apple signing keys");
  const { keys } = (await keysResponse.json()) as { keys: AppleJwk[] };
  const jwk = keys.find((key) => key.kid === decoded.header.kid);
  if (!jwk) throw errors.unauthorized("Apple signing key not found");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, key, { algorithms: ["RS256"] }) as jwt.JwtPayload;
  } catch {
    throw errors.unauthorized("Apple token is invalid");
  }
  if (payload.iss !== "https://appleid.apple.com") throw errors.unauthorized("Apple token issuer is invalid");
  if (!appleBundleIds.length) throw errors.business("Apple login is not configured");
  if (!payload.aud || !appleBundleIds.includes(String(payload.aud))) {
    throw errors.unauthorized("Apple token audience is not allowed");
  }
  const email = String(payload.email || "").toLowerCase();
  if (!email) throw errors.unauthorized("Apple token is missing email");
  return {
    provider: "apple",
    subject: String(payload.sub),
    email,
    emailVerified: payload.email_verified === true || payload.email_verified === "true",
    firstName: undefined,
    lastName: undefined,
  };
}

async function verifyFacebook(token?: string): Promise<OAuthIdentity> {
  if (!env.FACEBOOK_APP_ID) throw errors.business("Facebook login is not configured");
  if (!token) throw errors.validation("Facebook accessToken is required");
  const url = new URL("https://graph.facebook.com/me");
  url.searchParams.set("fields", "id,email,first_name,last_name");
  url.searchParams.set("access_token", token);
  const response = await fetch(url);
  if (!response.ok) throw errors.unauthorized("Facebook token is invalid");
  const profile = (await response.json()) as FacebookProfile;
  if (!profile.id || !profile.email) throw errors.unauthorized("Facebook token is missing email");
  return {
    provider: "facebook",
    subject: profile.id,
    email: profile.email.toLowerCase(),
    emailVerified: true,
    firstName: profile.first_name,
    lastName: profile.last_name,
  };
}
