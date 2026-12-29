import type { FastifyReply, FastifyRequest } from "fastify";
import { errors } from "../common/errors/app-error.js";
import { ADMIN_PERMISSION_KEYS, CUSTOMER_ROLES, type AdminPermissionKey } from "../config/constants.js";
import type { Audience } from "../config/constants.js";
import { parseJson } from "../common/ids.js";

export function requireAudience(...allowed: Audience[]) {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!request.actor) throw errors.unauthorized();
    if (!allowed.includes(request.actor.audience)) throw errors.forbidden();
  };
}

export async function requireAdmin(request: FastifyRequest) {
  if (!request.actor) throw errors.unauthorized();
  if (request.actor.role !== "admin" || request.actor.audience !== "admin") {
    throw errors.forbidden("Admin access required");
  }
  if (request.actor.accountStatus !== "active") throw errors.forbidden("Account is inactive");
}

export async function requireSuperAdmin(request: FastifyRequest) {
  await requireAdmin(request);
  if (request.actor?.adminType !== "super_admin") throw errors.forbidden("Super admin access required");
}

export async function requireCustomer(request: FastifyRequest) {
  if (!request.actor) throw errors.unauthorized();
  if (!CUSTOMER_ROLES.includes(request.actor.role as (typeof CUSTOMER_ROLES)[number]) && request.actor.role !== "customer") {
    throw errors.forbidden("Customer access required");
  }
  if (request.actor.accountStatus !== "active") throw errors.forbidden("Account is inactive");
}

export function assertSalonAccess(request: FastifyRequest, salonId: string | null | undefined) {
  const actor = request.actor;
  if (!actor) throw errors.unauthorized();
  if (actor.role !== "admin") return;
  if (actor.adminType === "super_admin") return;
  if (!salonId || actor.salonId !== salonId) throw errors.forbidden("Cross-branch access denied");
}

/**
 * Module permissions for moderator (and optionally admin).
 * super_admin and admin (branch manager) get all keys.
 * moderator must have the key in actor.permissions.
 */
export function requirePermission(...keys: AdminPermissionKey[]) {
  return async (request: FastifyRequest) => {
    await requireAdmin(request);
    const actor = request.actor!;
    if (actor.adminType === "super_admin" || actor.adminType === "admin") return;
    const granted = new Set(actor.permissions ?? []);
    // Empty permissions list for moderator = no module access
    const ok = keys.some((k) => granted.has(k));
    if (!ok) throw errors.forbidden(`Missing permission: ${keys.join(" or ")}`);
  };
}

export function parseAdminPermissions(raw: unknown): AdminPermissionKey[] {
  const list = parseJson<string[]>(raw, []);
  const allowed = new Set<string>(ADMIN_PERMISSION_KEYS);
  return list.filter((k): k is AdminPermissionKey => allowed.has(k));
}
