import type { Knex } from "knex";

/**
 * BUG-007 / Issue 7: one phone → one account.
 * Adds profiles.phone_key (E.164-style dial+national), dedupes existing rows, unique index.
 */

function dialFromCountry(countryCode: string | null | undefined): string {
  const raw = String(countryCode || "").trim().toUpperCase();
  if (!raw) return "";
  const iso: Record<string, string> = {
    PK: "92",
    US: "1",
    CA: "1",
    GB: "44",
    UK: "44",
    IN: "91",
    AU: "61",
    AE: "971",
    SA: "966",
  };
  if (iso[raw]) return iso[raw];
  return raw.replace(/\D/g, "");
}

function phoneKey(mobile: string | null | undefined, countryCode: string | null | undefined): string | null {
  const digits = String(mobile || "").replace(/\D/g, "");
  if (!digits) return null;
  const dial = dialFromCountry(countryCode);
  return dial ? `${dial}${digits}` : digits;
}

export async function up(knex: Knex): Promise<void> {
  const hasCol = await knex.schema.hasColumn("profiles", "phone_key");
  if (!hasCol) {
    await knex.schema.alterTable("profiles", (t) => {
      t.string("phone_key", 32).nullable().after("country_code");
    });
  }

  const rows: Array<{
    id: string;
    mobile: string | null;
    country_code: string | null;
    created_at?: Date | string;
  }> = await knex("profiles").select("id", "mobile", "country_code", "created_at");

  for (const row of rows) {
    const key = phoneKey(row.mobile, row.country_code);
    await knex("profiles").where({ id: row.id }).update({ phone_key: key });
  }

  // Dedupe: keep earliest verified owner per phone_key; clear the rest.
  const keyed: Array<{
    id: string;
    phone_key: string;
    created_at: Date | string;
    email_verified_at: Date | string | null;
  }> = await knex("profiles as p")
    .leftJoin("users as u", "u.id", "p.id")
    .whereNotNull("p.phone_key")
    .select("p.id", "p.phone_key", "p.created_at", "u.email_verified_at");

  const groups = new Map<string, typeof keyed>();
  for (const row of keyed) {
    const key = String(row.phone_key);
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }

  for (const [, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => {
      const aVer = a.email_verified_at ? 0 : 1;
      const bVer = b.email_verified_at ? 0 : 1;
      if (aVer !== bVer) return aVer - bVer;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
    const [, ...losers] = list;
    const loserIds = losers.map((r) => r.id);
    if (loserIds.length) {
      await knex("profiles").whereIn("id", loserIds).update({ mobile: null, phone_key: null });
    }
  }

  await knex.raw(`
    ALTER TABLE profiles
      ADD UNIQUE KEY uq_profiles_phone_key (phone_key)
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE profiles DROP INDEX uq_profiles_phone_key`).catch(() => undefined);
  const hasCol = await knex.schema.hasColumn("profiles", "phone_key");
  if (hasCol) {
    await knex.schema.alterTable("profiles", (t) => {
      t.dropColumn("phone_key");
    });
  }
}
