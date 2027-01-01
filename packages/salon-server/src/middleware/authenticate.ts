import type { FastifyReply, FastifyRequest } from "fastify";
import { errors } from "../common/errors/app-error.js";
import { verifyAccessToken, verifySseTicket } from "../modules/auth/token.service.js";
import type { AuthService } from "../modules/auth/auth.service.js";

function readBearerOrQuery(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  const query = request.query as { access_token?: string; ticket?: string } | undefined;
  if (typeof query?.ticket === "string" && query.ticket.length > 0) return query.ticket;
  if (typeof query?.access_token === "string" && query.access_token.length > 0) return query.access_token;
  return null;
}

export function createAuthHooks(auth: AuthService) {
  async function resolveActor(request: FastifyRequest, token: string) {
    // Prefer short-lived SSE ticket; otherwise access JWT then re-load privileges from DB
    try {
      const ticket = verifySseTicket(token);
      return auth.me(ticket.userId, ticket.audience);
    } catch {
      // not an SSE ticket
    }
    let claims;
    try {
      claims = verifyAccessToken(token);
    } catch {
      throw errors.unauthorized("Invalid or expired token");
    }
    const actor = await auth.me(claims.userId, claims.audience);
    if (actor.accountStatus !== "active") {
      throw errors.forbidden("Account is inactive");
    }
    return actor;
  }

  async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
    const token = readBearerOrQuery(request);
    if (!token) throw errors.unauthorized();
    request.actor = await resolveActor(request, token);
  }

  async function optionalAuth(request: FastifyRequest) {
    const token = readBearerOrQuery(request);
    if (!token) return;
    try {
      request.actor = await resolveActor(request, token);
    } catch {
      request.actor = undefined;
    }
  }

  return { authenticate, optionalAuth };
}

/** @deprecated Prefer createAuthHooks — kept for unit tests that only need JWT parse */
export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  const token = readBearerOrQuery(request);
  if (!token) throw errors.unauthorized();
  try {
    request.actor = verifyAccessToken(token);
  } catch {
    throw errors.unauthorized("Invalid or expired token");
  }
}

export async function optionalAuth(request: FastifyRequest) {
  const token = readBearerOrQuery(request);
  if (!token) return;
  try {
    request.actor = verifyAccessToken(token);
  } catch {
    request.actor = undefined;
  }
}
