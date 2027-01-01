import type { Knex } from "knex";
import { newId } from "./ids.js";
import type { Actor } from "../modules/auth/auth.types.js";

export async function writeAuditLog(
  db: Knex,
  input: {
    actor?: Actor | null;
    salonId?: string | null;
    module: string;
    action: string;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: unknown;
  },
) {
  try {
    await db("audit_logs").insert({
      id: newId(),
      actor_user_id: input.actor?.userId ?? null,
      salon_id: input.salonId ?? input.actor?.salonId ?? null,
      module: input.module,
      action: input.action,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      metadata: input.metadata != null ? JSON.stringify(input.metadata) : null,
    });
  } catch {
    // Never fail the primary request because audit insert failed
  }
}
