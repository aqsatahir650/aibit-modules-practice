import type { FastifyRequest } from "fastify";
import type { Knex } from "knex";
import { createHash } from "node:crypto";
import { newId } from "./ids.js";
import { errors } from "./errors/app-error.js";

function hashBody(body: unknown): string {
  return createHash("sha256").update(JSON.stringify(body ?? null)).digest("hex");
}

export function readIdempotencyKey(request: FastifyRequest): string | null {
  const header = request.headers["idempotency-key"];
  if (typeof header === "string" && header.trim()) return header.trim().slice(0, 128);
  return null;
}

export async function beginIdempotent<T>(
  db: Knex,
  input: {
    userId: string | null;
    key: string | null;
    body: unknown;
    run: () => Promise<T>;
  },
): Promise<{ cached: boolean; result: T }> {
  if (!input.key || !input.userId) {
    return { cached: false, result: await input.run() };
  }

  const requestHash = hashBody(input.body);
  const existing = await db("idempotency_keys")
    .where({ user_id: input.userId, key: input.key })
    .first();

  if (existing) {
    if (existing.request_hash !== requestHash) {
      throw errors.conflict("Idempotency-Key was reused with a different payload");
    }
    if (existing.response_json) {
      const parsed =
        typeof existing.response_json === "string"
          ? JSON.parse(existing.response_json)
          : existing.response_json;
      return { cached: true, result: parsed as T };
    }
  }

  const result = await input.run();

  if (!existing) {
    try {
      await db("idempotency_keys").insert({
        id: newId(),
        user_id: input.userId,
        key: input.key,
        request_hash: requestHash,
        response_json: JSON.stringify(result),
      });
    } catch {
      // Unique race: another request stored first — re-read
      const again = await db("idempotency_keys").where({ user_id: input.userId, key: input.key }).first();
      if (again?.response_json) {
        const parsed =
          typeof again.response_json === "string" ? JSON.parse(again.response_json) : again.response_json;
        return { cached: true, result: parsed as T };
      }
    }
  } else {
    await db("idempotency_keys")
      .where({ id: existing.id })
      .update({ response_json: JSON.stringify(result) });
  }

  return { cached: false, result };
}
