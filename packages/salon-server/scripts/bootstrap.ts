import "../src/config/load-env.js";
import bcrypt from "bcryptjs";
import { createDb } from "../src/database/connection.js";
import { newId } from "../src/common/ids.js";
import { DEFAULT_SALON_BUSINESS_HOURS } from "../src/common/salon-business-hours.js";
import { defaultFeatureState } from "../src/config/feature-catalog.js";

function required(name: string): string {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required for bootstrap`);
  return value;
}

async function main() {
  const db = createDb();
  const branchMode = (process.env.BOOTSTRAP_BRANCH_MODE || "single").toLowerCase() === "multi" ? "multi" : "single";
  const salonName = process.env.BOOTSTRAP_SALON_NAME || "Salon";
  const adminEmail = required("BOOTSTRAP_ADMIN_EMAIL").toLowerCase();
  const adminPassword = required("BOOTSTRAP_ADMIN_PASSWORD");
  if (adminPassword.length < 10) throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 10 characters");

  const existingHq = await db("salons").where({ is_hq: 1 }).whereNull("deleted_at").first();
  let salonId = existingHq?.id as string | undefined;
  if (!salonId) {
    const existingAny = await db("salons").whereNull("deleted_at").orderBy("created_at", "asc").first();
    if (existingAny) {
      salonId = existingAny.id;
      await db("salons").where({ id: salonId }).update({ is_hq: 1 });
    } else {
      salonId = newId();
      const ref = `SAL-${new Date().getUTCFullYear()}${String(new Date().getUTCMonth() + 1).padStart(2, "0")}-0001`;
      await db("salons").insert({
        id: salonId,
        name: salonName,
        slug: salonName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "salon",
        email: process.env.BOOTSTRAP_SALON_EMAIL || null,
        phone: process.env.BOOTSTRAP_SALON_PHONE || null,
        location: process.env.BOOTSTRAP_SALON_ADDRESS || null,
        description: process.env.BOOTSTRAP_SALON_DESCRIPTION || null,
        business_hours: JSON.stringify(DEFAULT_SALON_BUSINESS_HOURS),
        currency: process.env.BOOTSTRAP_CURRENCY || "USD",
        timezone: process.env.BOOTSTRAP_TIMEZONE || "UTC",
        is_active: 1,
        is_hq: 1,
        salon_number: 1,
        year: new Date().getUTCFullYear(),
        month: new Date().getUTCMonth() + 1,
        reference_id: ref,
      });
    }
  }

  const policyTables = ["cancellation_policies", "reschedule_policies", "tax_policies", "missed_policies"] as const;
  for (const table of policyTables) {
    if (!(await db.schema.hasTable(table))) continue;
    const row = await db(table).where({ salon_id: salonId }).first();
    if (!row) await db(table).insert({ id: newId(), salon_id: salonId });
  }

  if (await db.schema.hasTable("solution_settings")) {
    const features = defaultFeatureState();
    features["salon.multibranch"] = branchMode === "multi";
    features["salon.demo"] = false;
    const featureRow = await db("solution_settings").where({ setting_key: "features" }).first();
    if (!featureRow) {
      await db("solution_settings").insert({
        setting_key: "features",
        setting_value: JSON.stringify(features),
      });
    }
    const businessRow = await db("solution_settings").where({ setting_key: "business" }).first();
    if (!businessRow) {
      await db("solution_settings").insert({
        setting_key: "business",
        setting_value: JSON.stringify({
          businessName: salonName,
          branchMode,
          currency: process.env.BOOTSTRAP_CURRENCY || "USD",
          timezone: process.env.BOOTSTRAP_TIMEZONE || "UTC",
        }),
      });
    }
  }

  const existingAdmin = await db("users").where({ email: adminEmail }).first();
  if (!existingAdmin) {
    const userId = newId();
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await db("users").insert({
      id: userId,
      email: adminEmail,
      password_hash: passwordHash,
      email_verified_at: db.fn.now(),
    });
    await db("profiles").insert({
      id: userId,
      email: adminEmail,
      first_name: process.env.BOOTSTRAP_ADMIN_FIRST_NAME || "Salon",
      last_name: process.env.BOOTSTRAP_ADMIN_LAST_NAME || "Admin",
      role: "admin",
      account_status: "active",
    });
    await db("admins").insert({
      id: newId(),
      user_id: userId,
      admin_type: "super_admin",
      role: "admin",
      permissions: JSON.stringify([]),
      is_active: 1,
      salon_id: null,
    });
    console.log(`Created super administrator ${adminEmail}`);
  } else {
    console.log(`Administrator ${adminEmail} already exists`);
  }

  console.log(`Bootstrap complete for salon ${salonId} (${branchMode}-branch)`);
  await db.destroy();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
