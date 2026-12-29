import type { Knex } from "knex";
import { FEATURE_BY_ID, FEATURE_CATALOG, defaultFeatureState, UNAVAILABLE_FEATURES } from "../../config/feature-catalog.js";
import { env } from "../../config/env.js";
import { errors } from "../../common/errors/app-error.js";
import { parseJson } from "../../common/ids.js";
import { setRuntimeBrandName } from "../mail/brand.js";

export type FeatureRuntimeState = {
  id: string;
  installed: boolean;
  enabled: boolean;
  configured: boolean;
  available: boolean;
};

export type PublicBusinessConfig = {
  businessName: string;
  businessDescription: string;
  websiteTitle: string;
  address: string;
  email: string;
  phone: string;
  locale: string;
  language: string;
  currency: string;
  timezone: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  customerWebUrl: string;
  adminWebUrl: string;
  publicBaseUrl: string;
  supportEmail: string;
  senderName: string;
  branchMode: "single" | "multi";
  defaultSalonId: string | null;
};

const SETTINGS_FEATURES = "features";
const SETTINGS_BUSINESS = "business";

function providerConfigured(featureId: string): boolean {
  if (featureId === "salon.payments.online" || featureId === "salon.payments.deposits") {
    return Boolean(env.STRIPE_SECRET_KEY);
  }
  if (featureId === "salon.oauth.google") return Boolean(env.GOOGLE_CLIENT_IDS);
  if (featureId === "salon.reminders" || featureId === "salon.campaigns") return true;
  if (featureId === "salon.demo") return Boolean(env.ENABLE_DEMO_MODE);
  return true;
}

export class SolutionService {
  constructor(private readonly db: Knex) {}

  async getStoredFeatures(): Promise<Record<string, boolean>> {
    const defaults = defaultFeatureState();
    if (!(await this.db.schema.hasTable("solution_settings"))) return defaults;
    const row = await this.db("solution_settings").where({ setting_key: SETTINGS_FEATURES }).first();
    const stored = parseJson<Record<string, boolean>>(row?.setting_value, {});
    const merged = { ...defaults, ...stored };
    for (const feature of FEATURE_CATALOG) {
      if (feature.required) merged[feature.id] = true;
    }
    return merged;
  }

  async getFeatureStates(): Promise<Record<string, FeatureRuntimeState>> {
    const enabledMap = await this.getStoredFeatures();
    const states: Record<string, FeatureRuntimeState> = {};
    for (const feature of FEATURE_CATALOG) {
      const enabled = feature.required ? true : Boolean(enabledMap[feature.id]);
      const configured = providerConfigured(feature.id);
      states[feature.id] = {
        id: feature.id,
        installed: true,
        enabled,
        configured,
        available: enabled && configured,
      };
    }
    return states;
  }

  async isEnabled(featureId: string): Promise<boolean> {
    const feature = FEATURE_BY_ID[featureId];
    if (!feature) return true;
    if (feature.required) return true;
    const states = await this.getFeatureStates();
    return Boolean(states[featureId]?.enabled);
  }

  async assertEnabled(featureId: string) {
    if (await this.isEnabled(featureId)) return;
    throw errors.featureDisabled(featureId);
  }

  async saveFeatures(next: Record<string, boolean>) {
    for (const featureId of Object.keys(next)) {
      if (!FEATURE_BY_ID[featureId]) throw errors.validation(`Unknown feature ${featureId}`);
    }
    const current = await this.getStoredFeatures();
    const merged = { ...current, ...next };
    for (const feature of FEATURE_CATALOG) {
      if (feature.required) merged[feature.id] = true;
      if (merged[feature.id] === false) {
        for (const other of FEATURE_CATALOG) {
          if (other.prerequisites.includes(feature.id) && merged[other.id] !== false && !other.required) {
            throw errors.validation(`Disable ${other.id} before disabling ${feature.id}`);
          }
        }
      }
      if (merged[feature.id] !== false) {
        for (const prereq of feature.prerequisites) {
          if (FEATURE_BY_ID[prereq] && merged[prereq] === false) {
            throw errors.validation(`${feature.id} requires ${prereq}`);
          }
        }
      }
    }
    for (const featureId of Object.keys(merged)) {
      if (!FEATURE_BY_ID[featureId]) delete merged[featureId];
    }
    if (merged["salon.multibranch"] === false) {
      const active = await this.db("salons").whereNull("deleted_at").andWhere({ is_active: 1 }).count<{ c: number }>("id as c").first();
      if (Number(active?.c ?? 0) > 1) {
        throw errors.business("Single-branch mode cannot be enabled while more than one active salon exists.");
      }
    }
    await this.upsert(SETTINGS_FEATURES, merged);
    if (typeof next["salon.multibranch"] === "boolean") {
      const business = await this.getBusinessOverrides();
      business.branchMode = merged["salon.multibranch"] ? "multi" : "single";
      await this.upsert(SETTINGS_BUSINESS, business);
    }
    return this.getPublicConfig();
  }

  async getBusinessOverrides(): Promise<Record<string, unknown>> {
    if (!(await this.db.schema.hasTable("solution_settings"))) return {};
    const row = await this.db("solution_settings").where({ setting_key: SETTINGS_BUSINESS }).first();
    return parseJson<Record<string, unknown>>(row?.setting_value, {});
  }

  async saveBusiness(patch: Record<string, unknown>) {
    const current = await this.getBusinessOverrides();
    const next = { ...current, ...patch };
    await this.upsert(SETTINGS_BUSINESS, next);
    const hq =
      (await this.db("salons").where({ is_hq: 1 }).whereNull("deleted_at").first()) ||
      (await this.db("salons").whereNull("deleted_at").orderBy("created_at", "asc").first());
    if (hq?.id) {
      const salonPatch: Record<string, unknown> = {};
      if (typeof patch.businessName === "string" && patch.businessName.trim()) salonPatch.name = patch.businessName.trim();
      if (typeof patch.currency === "string" && patch.currency.trim()) salonPatch.currency = patch.currency.trim().toUpperCase();
      if (typeof patch.timezone === "string" && patch.timezone.trim()) salonPatch.timezone = patch.timezone.trim();
      if (typeof patch.address === "string") salonPatch.location = patch.address;
      if (typeof patch.email === "string") salonPatch.email = patch.email;
      if (typeof patch.phone === "string") salonPatch.phone = patch.phone;
      if (typeof patch.logoUrl === "string") salonPatch.logo_url = patch.logoUrl;
      if (Object.keys(salonPatch).length) {
        await this.db("salons").where({ id: hq.id }).update(salonPatch);
      }
    }
    if (patch.branchMode === "single" || patch.branchMode === "multi") {
      const features = await this.getStoredFeatures();
      features["salon.multibranch"] = patch.branchMode === "multi";
      await this.saveFeatures(features);
    }
    return this.getPublicConfig();
  }

  async getPublicConfig() {
    const overrides = await this.getBusinessOverrides();
    const hq =
      (await this.db("salons").where({ is_hq: 1 }).whereNull("deleted_at").first()) ||
      (await this.db("salons").whereNull("deleted_at").orderBy("created_at", "asc").first());
    const features = await this.getFeatureStates();
    const branchMode =
      overrides.branchMode === "single" || features["salon.multibranch"]?.enabled === false ? "single" : "multi";
    const businessName = String(overrides.businessName || hq?.name || "Salon");
    setRuntimeBrandName(businessName);
    const business: PublicBusinessConfig = {
      businessName,
      businessDescription: String(overrides.businessDescription || hq?.description || ""),
      websiteTitle: String(overrides.websiteTitle || `${businessName} - Book Your Perfect Experience`),
      address: String(overrides.address || hq?.location || ""),
      email: String(overrides.email || hq?.email || ""),
      phone: String(overrides.phone || hq?.phone || ""),
      locale: String(overrides.locale || "en"),
      language: String(overrides.language || "en"),
      currency: String(overrides.currency || hq?.currency || "USD"),
      timezone: String(overrides.timezone || hq?.timezone || "UTC"),
      logoUrl: (overrides.logoUrl as string) || hq?.logo_url || null,
      faviconUrl: (overrides.faviconUrl as string) || null,
      customerWebUrl: env.CUSTOMER_WEB_URL,
      adminWebUrl: env.ADMIN_WEB_URL,
      publicBaseUrl: env.PUBLIC_BASE_URL,
      supportEmail: String(overrides.supportEmail || hq?.email || ""),
      senderName: String(overrides.senderName || businessName),
      branchMode,
      defaultSalonId: hq?.id ? String(hq.id) : null,
    };
    return {
      solutionId: "salon",
      version: "1.0.0",
      business,
      features,
      catalog: FEATURE_CATALOG.map(({ environment, ...feature }) => feature),
      unavailable: UNAVAILABLE_FEATURES,
      providers: {
        stripe: Boolean(env.STRIPE_SECRET_KEY),
        smtp: Boolean(env.SMTP_HOST),
        google: Boolean(env.GOOGLE_CLIENT_IDS),
        apple: Boolean(env.APPLE_BUNDLE_IDS),
        facebook: Boolean(env.FACEBOOK_APP_ID),
      },
    };
  }

  private async upsert(key: string, value: unknown) {
    const existing = await this.db("solution_settings").where({ setting_key: key }).first();
    const payload = { setting_key: key, setting_value: JSON.stringify(value), updated_at: this.db.fn.now() };
    if (existing) await this.db("solution_settings").where({ setting_key: key }).update(payload);
    else await this.db("solution_settings").insert({ ...payload, created_at: this.db.fn.now() });
  }
}
