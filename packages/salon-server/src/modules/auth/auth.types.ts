import type { AdminPermissionKey, Audience } from "../../config/constants.js";

export type Actor = {
  userId: string;
  email: string;
  role: "customer" | "admin";
  adminType: "super_admin" | "admin" | "moderator" | null;
  salonId: string | null;
  audience: Audience;
  accountStatus: "active" | "inactive";
  /** Moderator module keys; full for super_admin/admin */
  permissions?: AdminPermissionKey[];
  emailVerified?: boolean;
  /** True only when the user chose a password (not an OAuth random hash). */
  hasPassword?: boolean;
};

declare module "fastify" {
  interface FastifyRequest {
    actor?: Actor;
    salonScope?: string | null;
  }
}
