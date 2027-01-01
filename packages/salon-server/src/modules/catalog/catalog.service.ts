import type { Knex } from "knex";
import { toPublicAssetUrl } from "../../common/assets.js";
import { errors } from "../../common/errors/app-error.js";
import { newId, parseJson } from "../../common/ids.js";
import { parsePagination } from "../../common/pagination.js";
import {
  DEFAULT_SALON_BUSINESS_HOURS,
  hasUsableSalonBusinessHours,
} from "../../common/salon-business-hours.js";
import { ReferenceService } from "../shared/reference.service.js";
import { EventBus } from "../../events/bus.js";

const SALON_FIELDS = [
  "name",
  "slug",
  "email",
  "phone",
  "country_code",
  "location",
  "city",
  "description",
  "footer_description",
  "image_urls",
  "map_image_urls",
  "business_hours",
  "additional_info",
  "default_professional_schedule",
  "latitude",
  "longitude",
  "currency",
  "ledger_currency",
  "timezone",
  "is_active",
  "is_hq",
  "privacy_policy",
  "terms_of_service",
  "terms_of_use",
  "contact_page",
  "logo_url",
  "social_links",
] as const;

const SALON_JSON_FIELDS = new Set([
  "image_urls",
  "map_image_urls",
  "business_hours",
  "additional_info",
  "default_professional_schedule",
  "social_links",
]);

const SOCIAL_LINK_LIMIT = 12;
const SOCIAL_URL_MAX = 300;
const SOCIAL_LABEL_MAX = 30;

function normalizeSocialLinks(value: unknown) {
  if (value === null) return [];
  let list = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      throw errors.validation("Social media links must be a list");
    }
  }
  if (!Array.isArray(list)) throw errors.validation("Social media links must be a list");
  if (list.length > SOCIAL_LINK_LIMIT) {
    throw errors.validation(`You can save up to ${SOCIAL_LINK_LIMIT} social media links`);
  }

  const seen = new Set<string>();
  return list.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw errors.validation("Each social media link must include a name and URL");
    }
    const row = item as Record<string, unknown>;
    const label = String(row.label ?? "").trim().replace(/\s+/g, " ").slice(0, SOCIAL_LABEL_MAX);
    const platform = String(row.platform ?? label)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    const url = String(row.url ?? "").trim();
    if (!label) throw errors.validation("Each social media link needs a name");
    if (!platform) throw errors.validation("Each social media link needs a valid name");
    if (seen.has(platform)) throw errors.validation(`Social media link "${label}" is already added`);
    seen.add(platform);
    if (url) {
      if (url.length > SOCIAL_URL_MAX) {
        throw errors.validation(`${label} link must be at most ${SOCIAL_URL_MAX} characters`);
      }
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw errors.validation(`${label} link must be a full URL starting with https://`);
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw errors.validation(`${label} link must start with https://`);
      }
    }
    return {
      id: String(row.id || platform || `social-${index + 1}`).slice(0, 60),
      platform,
      label,
      url,
    };
  });
}

const SERVICE_FIELDS = [
  "name",
  "description",
  "duration_minutes",
  "price_from",
  "base_currency",
  "category_id",
  "salon_id",
  "is_active",
] as const;

const PROFESSIONAL_FIELDS = ["name", "role", "salon_id", "image_url", "bio", "is_active"] as const;

function tinyInt(value: unknown, fallback = 1) {
  if (value === undefined) return fallback;
  if (value === false || value === 0 || value === "0") return 0;
  if (value === true || value === 1 || value === "1") return 1;
  return fallback;
}

function nullableId(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === "null") return null;
  return String(value);
}

function jsonColumn(value: unknown) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function pick(payload: Record<string, unknown>, keys: readonly string[]) {
  const row: Record<string, unknown> = {};
  for (const key of keys) {
    if (payload[key] !== undefined) row[key] = payload[key];
  }
  return row;
}

function salonRow(payload: Record<string, unknown>) {
  const row: Record<string, unknown> = {};
  for (const key of SALON_FIELDS) {
    if (key === "is_hq") continue; // Strictly prevent modifications to HQ status via API
    if (payload[key] === undefined) continue;
    if (key === "social_links") row[key] = jsonColumn(normalizeSocialLinks(payload[key]));
    else if (SALON_JSON_FIELDS.has(key)) row[key] = jsonColumn(payload[key]);
    else if (key === "is_active") row[key] = tinyInt(payload[key]);
    else row[key] = payload[key];
  }
  return row;
}

function serviceRow(payload: Record<string, unknown>) {
  const picked = pick(payload, SERVICE_FIELDS);
  const row: Record<string, unknown> = { ...picked };
  if (picked.salon_id !== undefined) row.salon_id = nullableId(picked.salon_id);
  if (picked.category_id !== undefined) row.category_id = nullableId(picked.category_id);
  if (picked.is_active !== undefined) row.is_active = tinyInt(picked.is_active);
  if (picked.description === null) row.description = null;
  return row;
}

function professionalRow(payload: Record<string, unknown>) {
  const picked = pick(payload, PROFESSIONAL_FIELDS);
  const row: Record<string, unknown> = { ...picked };
  if (picked.salon_id !== undefined) row.salon_id = nullableId(picked.salon_id);
  if (picked.image_url !== undefined) row.image_url = picked.image_url || null;
  if (picked.bio === null) row.bio = null;
  if (picked.is_active !== undefined) row.is_active = tinyInt(picked.is_active);
  return row;
}

/** Trim + collapse spaces — catalog names compare case-insensitively. */
function normalizeCatalogName(name: unknown): string {
  return String(name ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function applySalonScope(
  q: Knex.QueryBuilder,
  salonId: string | null | undefined,
) {
  if (salonId) return q.andWhere({ salon_id: salonId });
  return q.whereNull("salon_id");
}

/** Rewrite stale LAN/localhost upload hosts to current PUBLIC_BASE_URL. */
function mapUrlList(value: unknown): unknown {
  const list = parseJson<unknown[]>(value, []);
  if (!Array.isArray(list) || !list.length) return value;
  return list.map((item) => {
    if (typeof item !== "string") return item;
    return toPublicAssetUrl(item) ?? item;
  });
}

function withPublicSalonUrls<T extends Record<string, unknown>>(salon: T): T {
  const logo = salon.logo_url as string | null | undefined;
  const social = parseJson<unknown[]>(salon.social_links, []);
  return {
    ...salon,
    logo_url: toPublicAssetUrl(logo) ?? logo ?? null,
    image_urls: mapUrlList(salon.image_urls),
    map_image_urls: mapUrlList(salon.map_image_urls),
    social_links: Array.isArray(social) ? social : [],
  };
}

export class CatalogService {
  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService,
    private readonly events?: EventBus,
  ) {}

  private notifyCatalog(entity: string, salonId?: string | null, id?: string | null) {
    this.events?.emit("catalog.changed", { entity, salonId: salonId ?? null, id: id ?? null });
  }

  /** Public notify after an external transaction commits (e.g. salon + admin create). */
  announceCatalogChange(entity: string, salonId?: string | null, id?: string | null) {
    this.notifyCatalog(entity, salonId, id);
  }

  async listSalons(includeDeleted = false, activeOnly = false) {
    let q = this.db("salons");
    // Admins keep inactive (hidden) salons for HQ toggle/manage; customers only see active.
    if (!includeDeleted) q = q.whereNull("deleted_at");
    if (activeOnly) q = q.andWhere({ is_active: 1 });
    // Sort by HQ flag first. If none are HQ, fallback to the oldest created branch instead of alphabetical.
    const rows = await q.orderBy("is_hq", "desc").orderBy("created_at", "asc").orderBy("name", "asc");
    return rows.map((row) => withPublicSalonUrls(row as Record<string, unknown>));
  }

  async getSalon(id: string) {
    const salon = await this.db("salons").where({ id }).first();
    if (!salon) throw errors.notFound("Salon not found");
    return withPublicSalonUrls(salon as Record<string, unknown>);
  }

  async upsertSalon(
    payload: Record<string, unknown>,
    id?: string,
    trx?: Knex | Knex.Transaction
  ) {
    const db = trx ?? this.db;
    const fields = salonRow(payload);
    if (typeof fields.logo_url === "string") {
      fields.logo_url = toPublicAssetUrl(fields.logo_url) ?? fields.logo_url;
    }
    if (id) {
      await db("salons").where({ id }).update({ ...fields, updated_at: db.fn.now() });
      if (!trx) this.notifyCatalog("salon", id, id);
      return db("salons").where({ id }).first().then((salon) => {
        if (!salon) throw errors.notFound("Salon not found");
        return withPublicSalonUrls(salon as Record<string, unknown>);
      });
    }
    const ref = await this.references.next("salon", db);
    // New branches must be bookable once pros/services exist. "Start fresh" and
    // other creates that omit hours previously left business_hours NULL, which
    // booking treats as every day closed until Salon Profile → Save Hours.
    if (!hasUsableSalonBusinessHours(fields.business_hours)) {
      fields.business_hours = jsonColumn(DEFAULT_SALON_BUSINESS_HOURS);
    }
    // Stamp ledger to the create-time currency (stable amount denomination).
    const createCurrency = String(fields.currency || "USD").trim().toUpperCase() || "USD";
    if (!fields.ledger_currency) {
      fields.ledger_currency = createCurrency;
    } else {
      fields.ledger_currency = String(fields.ledger_currency).trim().toUpperCase() || createCurrency;
    }
    const row = {
      id: newId(),
      ...fields,
      salon_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
      is_active: fields.is_active ?? 1,
      is_hq: 0, // Force new branches to always be sub-branches
    };
    await db("salons").insert(row);
    const salonId = row.id as string;
    await db("cancellation_policies").insert({ id: newId(), salon_id: salonId });
    await db("reschedule_policies").insert({ id: newId(), salon_id: salonId });
    await db("missed_policies").insert({
      id: newId(),
      salon_id: salonId,
      fee_policy_enabled: 1,
      fee_percentage: 10,
    });
    await db("tax_policies").insert({ id: newId(), salon_id: salonId, tax_percentage: 0, tax_enabled: 0 });
    // New branches start with all active HQ/shared services enabled; branch admins can manage via Offering.
    await this.seedHqServicesForBranch(salonId, db);
    if (!trx) this.notifyCatalog("salon", salonId, salonId);
    const salon = await db("salons").where({ id: salonId }).first();
    if (!salon) throw errors.notFound("Salon not found");
    return withPublicSalonUrls(salon as Record<string, unknown>);
  }

  /** Enable every active HQ/shared catalog service for a branch. */
  async seedHqServicesForBranch(
    salonId: string,
    trx?: Knex | Knex.Transaction
  ): Promise<number> {
    const db = trx ?? this.db;
    let hqServices = await db("services")
      .whereNull("salon_id")
      .where({ is_active: 1 })
      .select("id");

    // Legacy DBs still attach the shared catalog to the is_hq salon row.
    if (!hqServices.length) {
      const hqSalon = await db("salons")
        .where({ is_hq: 1 })
        .whereNull("deleted_at")
        .first();
      if (hqSalon?.id) {
        await db("services").where({ salon_id: hqSalon.id }).update({ salon_id: null });
        await db("service_categories").where({ salon_id: hqSalon.id }).update({ salon_id: null });
        hqServices = await db("services")
          .whereNull("salon_id")
          .where({ is_active: 1 })
          .select("id");
      }
    }

    if (!hqServices.length) return 0;

    const existing = await db("branch_services")
      .where({ salon_id: salonId })
      .whereIn(
        "service_id",
        hqServices.map((s) => s.id)
      )
      .select("service_id");
    const already = new Set(existing.map((r) => String(r.service_id)));

    const rows = hqServices
      .filter((s) => !already.has(String(s.id)))
      .map((s) => ({
        id: newId(),
        salon_id: salonId,
        service_id: s.id,
        is_active: 1,
      }));

    if (!rows.length) return 0;

    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      await db("branch_services").insert(rows.slice(i, i + chunkSize));
    }
    if (!trx) this.notifyCatalog("service", salonId, null);
    return rows.length;
  }

  async softDeleteSalon(id: string) {
    const open = await this.db("appointments")
      .where({ salon_id: id })
      .whereIn("status", ["pending", "confirmed"])
      .andWhere("appointment_date", ">=", new Date().toISOString().slice(0, 10))
      .first();
    if (open) throw errors.business("Cannot archive a branch with upcoming appointments");
    await this.db("salons").where({ id }).update({
      deleted_at: this.db.fn.now(),
      is_active: 0,
      slug: this.db.raw("CONCAT(COALESCE(slug, id), '-removed')"),
    });
    await this.db("admins").where({ salon_id: id }).update({ is_active: 0 });
    this.notifyCatalog("salon", id, id);
    return { id, archived: true };
  }

  async listCategories(salonId?: string | null, includeAllHq = false) {
    let q = this.db("service_categories");
    if (salonId) {
      const salon = await this.db("salons").where({ id: salonId }).first();
      const isHqSalon = Boolean(salon?.is_hq);

      if (isHqSalon || includeAllHq) {
        q = q.where((b) => b.where({ salon_id: salonId }).orWhereNull("salon_id"));
      } else {
        const enabledHqSubQuery = this.db("branch_services")
          .select("service_id")
          .where({ salon_id: salonId, is_active: 1 });

        const activeCategoryIdsQuery = this.db("services")
          .distinct("category_id")
          .whereNotNull("category_id")
          .where((b) =>
            b.where({ salon_id: salonId, is_active: 1 })
             .orWhere((hq) => hq.whereNull("salon_id").where({ is_active: 1 }).whereIn("id", enabledHqSubQuery))
          );

        q = q.whereIn("id", activeCategoryIdsQuery);
      }
    }
    return q.orderBy("sort_order");
  }

  async assertUniqueCategoryName(
    name: string,
    salonId: string | null | undefined,
    excludeId?: string,
  ) {
    const normalized = normalizeCatalogName(name);
    if (!normalized) throw errors.validation("Category name is required");

    let q = this.db("service_categories").whereRaw("LOWER(TRIM(name)) = ?", [
      normalized.toLowerCase(),
    ]);
    q = applySalonScope(q, salonId ?? null);
    if (excludeId) q = q.andWhereNot({ id: excludeId });
    const existing = await q.first();
    if (existing) {
      throw errors.conflict(`A category named "${normalized}" already exists`);
    }
    return normalized;
  }

  async assertUniqueServiceName(
    name: string,
    salonId: string | null | undefined,
    excludeId?: string,
  ) {
    const normalized = normalizeCatalogName(name);
    if (!normalized) throw errors.validation("Service name is required");

    let q = this.db("services").whereRaw("LOWER(TRIM(name)) = ?", [
      normalized.toLowerCase(),
    ]);
    q = applySalonScope(q, salonId ?? null);
    if (excludeId) q = q.andWhereNot({ id: excludeId });
    const existing = await q.first();
    if (existing) {
      throw errors.conflict(`A service named "${normalized}" already exists`);
    }
    return normalized;
  }

  async saveCategory(payload: { name: string; salonId?: string | null; description?: string; icon?: string; sortOrder?: number }, id?: string) {
    if (id) {
      const existing = await this.db("service_categories").where({ id }).first();
      if (!existing) throw errors.notFound("Category not found");
      // Ownership is fixed at create time — name-only edits must not wipe salon_id to null.
      const nextSalonId = (existing.salon_id as string | null) ?? null;
      const normalizedName = await this.assertUniqueCategoryName(
        payload.name,
        nextSalonId,
        id,
      );
      await this.db("service_categories").where({ id }).update({
        name: normalizedName,
        description: payload.description ?? null,
        icon: payload.icon ?? null,
        sort_order: payload.sortOrder ?? existing.sort_order ?? 0,
      });
      this.notifyCatalog("category", nextSalonId, id);
      return this.db("service_categories").where({ id }).first();
    }
    const salonId = payload.salonId ?? null;
    const normalizedName = await this.assertUniqueCategoryName(payload.name, salonId);
    const ref = await this.references.next("category");
    const row = {
      id: newId(),
      name: normalizedName,
      salon_id: salonId,
      description: payload.description ?? null,
      icon: payload.icon ?? null,
      sort_order: payload.sortOrder ?? 0,
      category_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
    };
    await this.db("service_categories").insert(row);
    this.notifyCatalog("category", salonId, row.id);
    return row;
  }

  async deleteCategory(id: string) {
    const inUse = await this.db("services").where({ category_id: id }).first();
    if (inUse) throw errors.business("Cannot delete a category that still has services");
    const existing = await this.db("service_categories").where({ id }).first();
    await this.db("service_categories").where({ id }).del();
    this.notifyCatalog("category", existing?.salon_id ?? null, id);
    return { id, deleted: true };
  }

  async deleteService(id: string) {
    const existing = await this.db("services").where({ id }).first();
    if (!existing) throw errors.notFound("Service not found");

    // Clean up relations
    await this.db("branch_services").where({ service_id: id }).del();
    await this.db("hero_offer_services").where({ service_id: id }).del();
    await this.db("user_favorite_services").where({ service_id: id }).del();

    await this.db("services").where({ id }).del();
    this.notifyCatalog("service", existing?.salon_id ?? null, id);
    return { id, deleted: true };
  }

  /**
   * Drop service↔offer links for live offers.
   * - salonId set: only offers at that branch
   * - salonId null/undefined: all offers (global deactivate / delete)
   * Never touches appointments — booked visits keep their service snapshots.
   */
  async unlinkServicesFromOffers(
    serviceIds: string[],
    salonId?: string | null,
  ): Promise<number> {
    const ids = [...new Set(serviceIds.map((id) => String(id || "").trim()).filter(Boolean))];
    if (!ids.length) return 0;

    let offerQuery = this.db("hero_offers").select("id");
    if (salonId) offerQuery = offerQuery.where({ salon_id: salonId });
    const offers: Array<{ id: string }> = await offerQuery;
    const offerIds = offers.map((o) => o.id);
    if (!offerIds.length) return 0;

    const deleted = await this.db("hero_offer_services")
      .whereIn("offer_id", offerIds)
      .whereIn("service_id", ids)
      .del();
    return Number(deleted) || 0;
  }

  async listServices(salonId?: string | null, activeOnly = true, includeAllHq = false) {
    let q = this.db("services");
    if (salonId) {
      const salon = await this.db("salons").where({ id: salonId }).first();
      const isHqSalon = Boolean(salon?.is_hq);

      if (isHqSalon || includeAllHq) {
        q = q.where((b) => b.where({ salon_id: salonId }).orWhereNull("salon_id"));
      } else {
        const enabledHqSubQuery = this.db("branch_services")
          .select("service_id")
          .where({ salon_id: salonId, is_active: 1 });

        q = q.where((b) =>
          b.where({ salon_id: salonId }).orWhere((hq) => hq.whereNull("salon_id").whereIn("id", enabledHqSubQuery))
        );
      }
    }
    if (activeOnly) q = q.andWhere({ is_active: 1 });
    return q.orderBy("name");
  }

  async getBranchServiceIds(salonId: string): Promise<string[]> {
    const rows = await this.db("branch_services")
      .where({ salon_id: salonId, is_active: 1 })
      .select("service_id");
    return rows.map((r) => r.service_id);
  }

  async toggleBranchService(salonId: string, serviceId: string, enabled: boolean) {
    const existing = await this.db("branch_services")
      .where({ salon_id: salonId, service_id: serviceId })
      .first();

    if (existing) {
      await this.db("branch_services")
        .where({ salon_id: salonId, service_id: serviceId })
        .update({
          is_active: enabled ? 1 : 0,
          updated_at: this.db.fn.now(),
        });
    } else if (enabled) {
      await this.db("branch_services").insert({
        id: newId(),
        salon_id: salonId,
        service_id: serviceId,
        is_active: 1,
      });
    }

    // BUG-017: removed/disabled at branch → drop from that branch's live offers only.
    if (!enabled) {
      await this.unlinkServicesFromOffers([serviceId], salonId);
    }

    this.notifyCatalog("service", salonId, serviceId);
    return { salon_id: salonId, service_id: serviceId, is_active: enabled };
  }

  async batchSetBranchServices(
    salonId: string,
    payload: {
      categoryId?: string;
      enableAll?: boolean;
      disableAll?: boolean;
      serviceIds?: string[];
      enabled?: boolean;
    }
  ) {
    const isEnable = payload.enabled ?? (payload.disableAll ? false : true);

    let targetServiceIds: string[] = [];
    if (payload.serviceIds && payload.serviceIds.length > 0) {
      targetServiceIds = payload.serviceIds;
    } else if (payload.categoryId) {
      const svcs = await this.db("services")
        .whereNull("salon_id")
        .where({ category_id: payload.categoryId, is_active: 1 })
        .select("id");
      targetServiceIds = svcs.map((s) => s.id);
    } else if (payload.enableAll || payload.disableAll) {
      const svcs = await this.db("services")
        .whereNull("salon_id")
        .where({ is_active: 1 })
        .select("id");
      targetServiceIds = svcs.map((s) => s.id);
    }

    if (targetServiceIds.length === 0) {
      return { affectedCount: 0 };
    }

    for (const serviceId of targetServiceIds) {
      const existing = await this.db("branch_services")
        .where({ salon_id: salonId, service_id: serviceId })
        .first();

      if (existing) {
        await this.db("branch_services")
          .where({ salon_id: salonId, service_id: serviceId })
          .update({
            is_active: isEnable ? 1 : 0,
            updated_at: this.db.fn.now(),
          });
      } else if (isEnable) {
        await this.db("branch_services").insert({
          id: newId(),
          salon_id: salonId,
          service_id: serviceId,
          is_active: 1,
        });
      }
    }

    // BUG-017: batch-disable at branch → strip from that branch's live offers.
    if (!isEnable && targetServiceIds.length) {
      await this.unlinkServicesFromOffers(targetServiceIds, salonId);
    }

    this.notifyCatalog("service", salonId, null);
    return { affectedCount: targetServiceIds.length, enabled: isEnable };
  }

  async saveService(payload: Record<string, unknown>, id?: string) {
    const fields = serviceRow(payload);
    if (fields.price_from != null && Number(fields.price_from) <= 0) {
      throw errors.validation("Price must be greater than 0");
    }
    if (fields.duration_minutes != null && Number(fields.duration_minutes) < 1) {
      throw errors.validation("Duration must be at least 1 minute");
    }
    if (!fields.base_currency) {
      const salonId = fields.salon_id ? String(fields.salon_id) : null;
      const salon = salonId
        ? await this.db("salons").where({ id: salonId }).first()
        : null;
      let currency = salon?.currency ? String(salon.currency) : "";
      if (!currency && (await this.db.schema.hasTable("solution_settings"))) {
        const settings = await this.db("solution_settings").where({ setting_key: "business" }).first();
        try {
          const parsed = settings?.setting_value;
          const business = typeof parsed === "string" ? JSON.parse(parsed) : parsed;
          currency = String(business?.currency || "");
        } catch {
          currency = "";
        }
      }
      fields.base_currency = (currency || "USD").toUpperCase();
    }
    if (id) {
      const existing = await this.db("services").where({ id }).first();
      if (!existing) throw errors.notFound("Service not found");
      const nextSalonId =
        fields.salon_id !== undefined
          ? (fields.salon_id as string | null)
          : (existing.salon_id as string | null) ?? null;
      const nextName =
        fields.name !== undefined ? fields.name : existing.name;
      fields.name = await this.assertUniqueServiceName(
        String(nextName ?? ""),
        nextSalonId,
        id,
      );
      const wasActive = Number(existing.is_active) !== 0;
      await this.db("services").where({ id }).update(fields);
      const updated = await this.db("services").where({ id }).first();

      // Global/branch deactivate: remove from live offers. Booked appointments untouched.
      const nowInactive =
        fields.is_active !== undefined && Number(fields.is_active) === 0 && wasActive;
      if (nowInactive) {
        const scopeSalon =
          updated?.salon_id != null
            ? String(updated.salon_id)
            : existing.salon_id != null
              ? String(existing.salon_id)
              : null;
        // HQ catalog service (salon_id null) → unlink from every salon's offers.
        await this.unlinkServicesFromOffers([id], scopeSalon);
      }

      this.notifyCatalog(
        "service",
        (updated?.salon_id as string | null) ?? nextSalonId,
        id,
      );
      return updated;
    }
    const salonId = (fields.salon_id as string | null | undefined) ?? null;
    fields.name = await this.assertUniqueServiceName(
      String(fields.name ?? ""),
      salonId,
    );
    const ref = await this.references.next("service");
    const row = {
      id: newId(),
      ...fields,
      service_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
    };
    await this.db("services").insert(row);
    this.notifyCatalog("service", salonId, row.id as string);
    return row;
  }

  async listProfessionals(salonId?: string | null, activeOnly = true) {
    let q = this.db("professionals");
    if (salonId) q = q.where({ salon_id: salonId });
    if (activeOnly) q = q.andWhere({ is_active: 1 });
    const items = await q.orderBy("name");
    const ids = items.map((p) => p.id);
    const specs = ids.length ? await this.db("professional_specializations").whereIn("professional_id", ids) : [];
    return items.map((p) => ({
      ...p,
      specializations: specs
        .filter((s) => s.professional_id === p.id)
        .map((s) => ({
          ...s,
          // MySQL JSON/text column — always expose as a string[] for admin + customer clients.
          excluded_service_ids: parseJson<string[]>(s.excluded_service_ids, []),
        })),
    }));
  }

  async saveProfessional(payload: Record<string, unknown>, id?: string) {
    const fields = professionalRow(payload);
    if (id) {
      await this.db("professionals").where({ id }).update(fields);
      const updated = await this.db("professionals").where({ id }).first();
      this.notifyCatalog("professional", (updated?.salon_id as string | null) ?? (fields.salon_id as string | null) ?? null, id);
      return updated;
    }
    const ref = await this.references.next("professional");
    const row = {
      id: newId(),
      ...fields,
      professional_number: ref.number,
      year: ref.year,
      month: ref.month,
      reference_id: ref.referenceId,
    };
    await this.db("professionals").insert(row);
    this.notifyCatalog("professional", (fields.salon_id as string | null) ?? null, row.id as string);
    return row;
  }

  async setSpecializations(
    professionalId: string,
    categoryIds: string[],
    exclusionsByCategory: Record<string, string[]> = {}
  ) {
    if (!professionalId || professionalId === "undefined") {
      throw errors.validation("Professional is required before specializations can be saved.");
    }
    const professional = await this.db("professionals").where({ id: professionalId }).first();
    if (!professional) throw errors.notFound("Professional not found");
    await this.db("professional_specializations").where({ professional_id: professionalId }).del();
    if (categoryIds.length === 0) {
      this.notifyCatalog("professional", professional.salon_id ?? null, professionalId);
      return [];
    }
    const rows = categoryIds.map((category_id) => {
      const raw = exclusionsByCategory[category_id];
      const excluded = Array.isArray(raw)
        ? Array.from(new Set(raw.map(String).filter(Boolean)))
        : [];
      return {
        id: newId(),
        professional_id: professionalId,
        category_id,
        excluded_service_ids: JSON.stringify(excluded),
      };
    });
    await this.db("professional_specializations").insert(rows);
    this.notifyCatalog("professional", professional.salon_id ?? null, professionalId);
    return rows.map((row) => ({
      ...row,
      excluded_service_ids: parseJson<string[]>(row.excluded_service_ids, []),
    }));
  }

  async getSchedule(professionalId: string) {
    const row = await this.db("professional_schedules").where({ professional_id: professionalId }).first();
    if (!row) return null;
    return {
      ...row,
      schedule: parseJson(row.schedule, row.schedule),
    };
  }

  async saveSchedule(professionalId: string, schedule: unknown) {
    const existing = await this.getSchedule(professionalId);
    const json = typeof schedule === "string" ? schedule : JSON.stringify(schedule);
    if (existing) {
      await this.db("professional_schedules").where({ professional_id: professionalId }).update({ schedule: json });
    } else {
      await this.db("professional_schedules").insert({ professional_id: professionalId, schedule: json });
    }
    const saved = await this.getSchedule(professionalId);
    const professional = await this.db("professionals").where({ id: professionalId }).first();
    this.notifyCatalog("professional", professional?.salon_id ?? null, professionalId);
    return saved;
  }

  async listCustomers(query: Record<string, unknown>, salonId?: string | null) {
    const { page, pageSize, offset } = parsePagination(query);
    const includeCounts = String(query.includeCounts || "") === "1";
    const filters = (builder: Knex.QueryBuilder) => {
      builder.whereIn("role", ["customer", "web_customer"]);
      if (query.status) builder.andWhere({ account_status: String(query.status) });
      if (salonId) {
        // Preferred branch OR has booked at this branch (avoids client downloading all appointments)
        builder.andWhere((b) => {
          b.where("preferred_salon_id", salonId).orWhereIn(
            "id",
            this.db("appointments").select("user_id").where({ salon_id: salonId }).whereNotNull("user_id"),
          );
        });
      }
      if (query.q) {
        const term = `%${String(query.q)}%`;
        builder.andWhere((b) =>
          b
            .where("first_name", "like", term)
            .orWhere("last_name", "like", term)
            .orWhere("email", "like", term)
            .orWhere("mobile", "like", term)
            .orWhere("reference_id", "like", term)
            .orWhere("id", "like", `${String(query.q).replace(/[%_]/g, "")}%`)
        );
      }
      if (String(query.outstanding || "") === "1") {
        builder.whereIn(
          "id",
          this.db("appointment_payments")
            .where("collection_status", "outstanding")
            .where("direction", "charge")
            .whereIn("payment_type", ["reschedule_fee", "cancellation_fee", "missed_fee"])
            .whereNotNull("user_id")
            .select("user_id"),
        );
      }
    };
    const totalRow = await this.db("profiles").modify(filters).count({ c: "*" }).first();
    const items = await this.db("profiles").modify(filters).orderBy("created_at", "desc").limit(pageSize).offset(offset);
    const mapped = items.map((row: Record<string, unknown>) => ({
      ...row,
      profile_image_url: toPublicAssetUrl(row.profile_image_url as string | null) ?? row.profile_image_url,
    }));

    if (!includeCounts || !mapped.length) {
      return { items: mapped, page, pageSize, total: Number(totalRow?.c ?? 0) };
    }

    const ids = mapped.map((row: { id: string }) => row.id);
    let countQ = this.db("appointments")
      .whereIn("user_id", ids)
      .groupBy("user_id")
      .select("user_id")
      .count({ c: "*" });
    if (salonId) countQ = countQ.andWhere({ salon_id: salonId });
    const countRows = await countQ;
    const counts: Record<string, number> = {};
    for (const row of countRows as Array<{ user_id: string; c: number | string }>) {
      counts[row.user_id] = Number(row.c || 0);
    }
    const withCounts = mapped.map((row: { id: string }) => ({
      ...row,
      appointment_count: counts[row.id] || 0,
    }));
    return { items: withCounts, page, pageSize, total: Number(totalRow?.c ?? 0) };
  }

  async getCustomer(
    userId: string,
    salonId?: string | null,
    actor?: { role?: string; adminType?: string | null; salonId?: string | null },
  ) {
    const profile = await this.db("profiles").where({ id: userId }).first();
    if (!profile) throw errors.notFound("Customer not found");
    if (!["customer", "web_customer"].includes(String(profile.role))) {
      throw errors.notFound("Customer not found");
    }
    if (actor?.role === "admin" && actor.adminType !== "super_admin") {
      const scopedSalon = salonId || actor.salonId;
      if (!scopedSalon) throw errors.forbidden("Cross-branch access denied");
      const booked = await this.db("appointments").where({ user_id: userId, salon_id: scopedSalon }).first();
      if (String(profile.preferred_salon_id || "") !== String(scopedSalon) && !booked) {
        throw errors.forbidden("Cross-branch access denied");
      }
    }
    return {
      ...profile,
      profile_image_url: toPublicAssetUrl(profile.profile_image_url) ?? profile.profile_image_url,
    };
  }

  async setCustomerStatus(userId: string, status: "active" | "inactive") {
    await this.db("profiles").where({ id: userId }).update({
      account_status: status,
      deactivated_at: status === "inactive" ? this.db.fn.now() : null,
    });
    return this.db("profiles").where({ id: userId }).first();
  }

  parseMaybeJson(value: unknown) {
    return parseJson(value, value);
  }
}
