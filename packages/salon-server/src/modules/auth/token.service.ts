import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import type { Audience } from "../../config/constants.js";
import type { Actor } from "./auth.types.js";

/** Parse JWT-style TTL (`15m`, `30d`, `1h`, `90s`) into seconds. */
export function parseDurationToSeconds(input: string, fallbackSeconds: number): number {
  const raw = String(input || "").trim();
  const match = raw.match(/^(\d+)\s*([smhd])$/i);
  if (!match) return fallbackSeconds;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return fallbackSeconds;
  const unit = match[2].toLowerCase();
  const mult = unit === "s" ? 1 : unit === "m" ? 60 : unit === "h" ? 3600 : 86_400;
  return Math.floor(amount * mult);
}

export function accessTokenTtlSeconds(): number {
  return parseDurationToSeconds(env.JWT_ACCESS_TTL, 15 * 60);
}

export function refreshTokenTtlSeconds(): number {
  return parseDurationToSeconds(env.JWT_REFRESH_TTL, 30 * 24 * 3600);
}

export function signAccessToken(actor: Actor): string {
  return jwt.sign(actor, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions["expiresIn"] });
}

export function signRefreshToken(userId: string, audience: Audience): string {
  return jwt.sign({ sub: userId, audience, jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as jwt.SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): Actor {
  return jwt.verify(token, env.JWT_ACCESS_SECRET) as Actor;
}

export function verifyRefreshToken(token: string): { sub: string; audience: Audience } {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as { sub: string; audience: Audience };
}

/** Short-lived ticket for SSE (avoids putting long-lived access tokens in query strings). */
export function signSseTicket(userId: string, audience: Audience): string {
  return jwt.sign({ sub: userId, audience, purpose: "sse", jti: randomUUID() }, env.JWT_ACCESS_SECRET, {
    expiresIn: "90s",
  });
}

export function verifySseTicket(token: string): { userId: string; audience: Audience } {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
    sub?: string;
    audience?: Audience;
    purpose?: string;
    userId?: string;
  };
  if (payload.purpose !== "sse" || !payload.sub || !payload.audience) {
    throw new Error("Invalid SSE ticket");
  }
  return { userId: payload.sub, audience: payload.audience };
}
