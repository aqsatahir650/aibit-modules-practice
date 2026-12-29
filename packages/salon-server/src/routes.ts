import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { writeAuditLog } from "./common/audit.js";
import { errors } from "./common/errors/app-error.js";
import { created, ok } from "./common/http/response.js";
import { parseBody } from "./common/http/validation.js";
import { beginIdempotent, readIdempotencyKey } from "./common/idempotency.js";
import { newId } from "./common/ids.js";
import { evaluateDurationSplit } from "./common/day-capacity.js";
import { resolvePromoFromDb } from "./common/pricing.js";
import { UPLOAD_BUCKETS, type UploadBucket } from "./config/constants.js";
import { newPasswordSchema } from "./common/validation-rules.js";
import type { Container } from "./container.js";
import {
  branchSummaries,
  customerSummary,
  dashboardOverview,
  paymentsLedgerSummary,
  reportDetail,
} from "./modules/platform/admin-analytics.js";
import { createAuthHooks } from "./middleware/authenticate.js";
import {
  assertSalonAccess,
  requireAdmin,
  requirePermission,
  requireSuperAdmin,
} from "./middleware/authorize.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import type { Actor } from "./modules/auth/auth.types.js";
import { enforceFeatureForRequest } from "./middleware/feature-guard.js";

const uuidOrNull = z.union([z.string().uuid(), z.null()]).optional();
const optionalText = z.string().nullable().optional();
const boolish = z.union([z.boolean(), z.literal(0), z.literal(1)]).optional();

/** Query: `?excludeAppointmentIds=a,b` or repeated `?excludeAppointmentIds=a&excludeAppointmentIds=b`. */
const uuidListFromQuery = z.preprocess((val) => {
  if (val == null || val === "") return undefined;
  const raw = Array.isArray(val) ? val : [val];
  const ids = [
    ...new Set(
      raw
        .flatMap((v) => String(v).split(","))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  return ids.length ? ids : undefined;
}, z.array(z.string().uuid()).optional());

const categoryBody = z.object({
  name: z.string().trim().min(1, "Name is required"),
  salonId: uuidOrNull,
  salon_id: uuidOrNull,
  description: optionalText,
  icon: optionalText,
  sortOrder: z.coerce.number().int().optional(),
  sort_order: z.coerce.number().int().optional(),
}).transform((body) => ({
  name: body.name,
  salonId: body.salonId ?? body.salon_id ?? null,
  description: body.description ?? undefined,
  icon: body.icon ?? undefined,
  sortOrder: body.sortOrder ?? body.sort_order,
}));

const serviceBody = z.object({
  name: z.string().trim().min(1, "Name is required"),
  duration_minutes: z.coerce.number().int().min(1, "Duration is required"),
  price_from: z.coerce.number().gt(0, "Price must be greater than 0"),
  salon_id: uuidOrNull,
  category_id: uuidOrNull,
  description: optionalText,
  base_currency: z.string().optional(),
  is_active: boolish,
});

const professionalBody = z.object({
  name: z.string().trim().min(1, "Full name is required"),
  role: z.string().trim().min(1, "Role is required"),
  salon_id: uuidOrNull,
  bio: optionalText,
  image_url: optionalText,
  is_active: boolish,
});

function salonScope(request: {
  actor?: { adminType: string | null; salonId: string | null; role?: string };
  headers: Record<string, unknown>;
  query: unknown;
}) {
  const header = request.headers["x-salon-id"];
  const querySalon = (request.query as { salonId?: string })?.salonId;
  // Branch admins are locked to their salon — ignore forged headers
  if (request.actor?.adminType && request.actor.adminType !== "super_admin") {
    return request.actor.salonId;
  }
  return (typeof header === "string" && header) || querySalon || request.actor?.salonId || null;
}

/** Branch admins cannot choose another salon_id — force their assigned branch. */
function forceBranchSalonId<T extends { salonId?: string | null; salon_id?: string | null }>(
  request: { actor?: Actor },
  body: T,
): T {
  const actor = request.actor;
  if (actor?.role === "admin" && actor.adminType !== "super_admin" && actor.salonId) {
    return { ...body, salonId: actor.salonId, salon_id: actor.salonId };
  }
  return body;
}

async function requireEntitySalon(
  request: FastifyRequest,
  db: Container["db"],
  table: string,
  id: string,
  notFoundMessage: string,
) {
  const actualTable =
    table === "offers"
      ? "hero_offers"
      : table === "categories"
        ? "service_categories"
        : table;
  const row = await db(actualTable).where({ id }).first();
  if (!row) throw errors.notFound(notFoundMessage);
  assertSalonAccess(request, (row as { salon_id?: string | null }).salon_id ?? null);
  return row as { salon_id?: string | null; [key: string]: unknown };
}

export async function registerRoutes(app: FastifyInstance, c: Container) {
  const { authenticate, optionalAuth } = createAuthHooks(c.auth);
  const auth = new AuthController(c.auth);

  app.addHook("preHandler", async (req) => {
    await enforceFeatureForRequest(req, c.solution);
  });

  app.get("/health", async (_req, reply) =>
    ok(reply, {
      status: "ok",
      database: "mysql",
      message: "Salon API",
    })
  );

  app.get("/api/v1/solution/config", async (_req, reply) => {
    return ok(reply, await c.solution.getPublicConfig());
  });
  app.put("/api/v1/solution/features", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z.record(z.boolean()).parse(req.body ?? {});
    return ok(reply, await c.solution.saveFeatures(body));
  });
  app.put("/api/v1/solution/business", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z.record(z.unknown()).parse(req.body ?? {});
    return ok(reply, await c.solution.saveBusiness(body));
  });

  app.get("/api/v1/auth/email-policy", auth.emailPolicy);
  app.post("/api/v1/auth/register", auth.register);
  app.post("/api/v1/auth/verify-email", auth.verifyEmail);
  app.post("/api/v1/auth/resend-verification", auth.resendVerification);
  app.post("/api/v1/auth/login", auth.login);
  app.post("/api/v1/auth/refresh", auth.refresh);
  app.post("/api/v1/auth/logout", auth.logout);
  app.post("/api/v1/auth/forgot-password", auth.forgot);
  app.post("/api/v1/auth/reset-password", auth.reset);
  app.post("/api/v1/auth/verify-reset-otp", auth.verifyResetOtp);
  app.get("/api/v1/auth/me", { preHandler: authenticate }, auth.me);
  app.post("/api/v1/auth/oauth", auth.oauth);
  app.get("/api/v1/auth/profile", { preHandler: authenticate }, auth.profile);
  app.patch("/api/v1/auth/profile", { preHandler: authenticate }, auth.updateProfile);
  app.post("/api/v1/auth/change-password", { preHandler: authenticate }, auth.changePassword);
  app.post("/api/v1/auth/delete-account", { preHandler: authenticate }, auth.deleteAccount);

  app.get("/api/v1/salons", { preHandler: optionalAuth }, async (req, reply) => {
    const includeDeleted = req.actor?.adminType === "super_admin" && (req.query as { includeDeleted?: string }).includeDeleted === "true";
    // Customers / anonymous: only Active branches. Admins still receive Hidden for Branches management.
    const activeOnly = req.actor?.role !== "admin";
    return ok(reply, await c.catalog.listSalons(includeDeleted, activeOnly));
  });
  app.get("/api/v1/salons/:id", { preHandler: optionalAuth }, async (req, reply) => {
    const salon = await c.catalog.getSalon((req.params as { id: string }).id);
    const isHidden =
      salon.is_active === 0 || salon.is_active === false || salon.is_active === "0";
    if (isHidden && req.actor?.role !== "admin") {
      throw errors.notFound("Salon not found");
    }
    return ok(reply, salon);
  });
  app.post("/api/v1/salons", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z.object({ name: z.string(), slug: z.string().optional(), city: z.string().optional(), currency: z.string().optional() }).passthrough().parse(req.body);
    const salon = await c.catalog.upsertSalon(body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: (salon as { id?: string })?.id ?? null,
      module: "settings",
      action: "salon.create",
      entityType: "salon",
      entityId: (salon as { id?: string })?.id ?? null,
    });
    return created(reply, salon);
  });

  /**
   * Atomic branch create: salon + Branch Admin in one DB transaction.
   * If the manager email is taken (e.g. customer), nothing is committed.
   */
  app.post("/api/v1/salons/with-admin", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z
      .object({
        name: z.string().min(1),
        slug: z.string().optional(),
        city: z.string().optional().nullable(),
        currency: z.string().optional(),
        location: z.string().optional().nullable(),
        email: z.string().optional().nullable(),
        phone: z.string().optional().nullable(),
        description: z.string().optional().nullable(),
        is_active: z.boolean().optional(),
        business_hours: z.unknown().optional().nullable(),
        manager: z.object({
          email: z.string().email(),
          password: newPasswordSchema,
          displayName: z.string().min(1),
          mobile: z.string().optional(),
          countryCode: z.string().optional(),
        }),
      })
      .passthrough()
      .parse(req.body);

    const { manager, ...salonFields } = body;

    const result = await c.db.transaction(async (trx) => {
      await c.platform.assertAdminEmailAvailable(manager.email, trx);
      const salon = await c.catalog.upsertSalon(
        {
          ...salonFields,
          is_active: salonFields.is_active !== false,
        },
        undefined,
        trx
      );
      const salonId = String((salon as { id: string }).id);
      const admin = await c.platform.createAdmin(
        {
          email: manager.email,
          password: manager.password,
          displayName: manager.displayName,
          adminType: "admin",
          salonId,
          mobile: manager.mobile,
          countryCode: manager.countryCode,
          createdBy: req.actor!.userId,
        },
        trx
      );
      return { salon, admin };
    });

    const salonId = String((result.salon as { id: string }).id);
    c.catalog.announceCatalogChange("salon", salonId, salonId);
    c.catalog.announceCatalogChange("service", salonId, null);

    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId,
      module: "settings",
      action: "salon.create_with_admin",
      entityType: "salon",
      entityId: salonId,
    });
    return created(reply, result.salon);
  });

  app.get("/api/v1/admins/email-available", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const email = z.string().email().parse((req.query as { email?: string }).email);
    try {
      await c.platform.assertAdminEmailAvailable(email);
      return ok(reply, { available: true });
    } catch (err: any) {
      if (err?.code === "CONFLICT" || err?.statusCode === 409) {
        return ok(reply, { available: false, message: err.message });
      }
      throw err;
    }
  });
  app.patch("/api/v1/salons/:id", { preHandler: [authenticate, requirePermission("settings")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    assertSalonAccess(req, id);
    const body = z.object({}).passthrough().parse(req.body);
    const salon = await c.catalog.upsertSalon(body, id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: id,
      module: "settings",
      action: "salon.update",
      entityType: "salon",
      entityId: id,
    });
    return ok(reply, salon);
  });
  app.delete("/api/v1/salons/:id", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const result = await c.catalog.softDeleteSalon(id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: id,
      module: "settings",
      action: "salon.delete",
      entityType: "salon",
      entityId: id,
    });
    return ok(reply, result);
  });

  // ─── Public Legal Policy Endpoints ───────────────────────────────────────────
  // No auth required — safe to share with mobile/3rd-party developers.
  // Query param: ?salonId=<uuid>  (falls back to the HQ salon if omitted)
  // ─────────────────────────────────────────────────────────────────────────────
  async function resolvePolicySalon(salonId?: string) {
    if (salonId) {
      const row = await c.db("salons").where({ id: salonId, is_active: 1 }).whereNull("deleted_at").first();
      if (!row) throw errors.notFound("Salon not found");
      return row;
    }
    const hq = await c.db("salons").where({ is_hq: 1, is_active: 1 }).whereNull("deleted_at").first();
    return hq ?? await c.db("salons").where({ is_active: 1 }).whereNull("deleted_at").orderBy("created_at", "asc").first();
  }

  app.get("/api/v1/legal/privacy-policy", async (req, reply) => {
    const { salonId } = req.query as { salonId?: string };
    const salon = await resolvePolicySalon(salonId);
    return ok(reply, { salon_id: salon.id, salon_name: salon.name, content: salon.privacy_policy ?? null });
  });

  app.get("/api/v1/legal/terms-of-service", async (req, reply) => {
    const { salonId } = req.query as { salonId?: string };
    const salon = await resolvePolicySalon(salonId);
    return ok(reply, { salon_id: salon.id, salon_name: salon.name, content: salon.terms_of_service ?? null });
  });

  app.get("/api/v1/legal/terms-of-use", async (req, reply) => {
    const { salonId } = req.query as { salonId?: string };
    const salon = await resolvePolicySalon(salonId);
    return ok(reply, { salon_id: salon.id, salon_name: salon.name, content: salon.terms_of_use ?? null });
  });

  app.get("/api/v1/legal/contact", async (req, reply) => {
    const { salonId } = req.query as { salonId?: string };
    const salon = await resolvePolicySalon(salonId);
    return ok(reply, { salon_id: salon.id, salon_name: salon.name, content: salon.contact_page ?? null });
  });

  // Convenience: fetch all policies in one request
  app.get("/api/v1/legal", async (req, reply) => {
    const { salonId } = req.query as { salonId?: string };
    const salon = await resolvePolicySalon(salonId);
    return ok(reply, {
      salon_id: salon.id,
      salon_name: salon.name,
      privacy_policy: salon.privacy_policy ?? null,
      terms_of_service: salon.terms_of_service ?? null,
      terms_of_use: salon.terms_of_use ?? null,
      contact_page: salon.contact_page ?? null,
    });
  });

  app.get("/api/v1/categories", { preHandler: optionalAuth }, async (req, reply) => {
    const query = req.query as { includeAllHq?: string };
    const includeAllHq = query.includeAllHq === "true";
    return ok(reply, await c.catalog.listCategories(salonScope(req), includeAllHq));
  });
  app.post("/api/v1/categories", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const body = forceBranchSalonId(req, parseBody(categoryBody, req.body));
    assertSalonAccess(req, body.salonId);
    const createdRow = await c.catalog.saveCategory(body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salonId,
      module: "services",
      action: "category.create",
      entityType: "category",
      entityId: (createdRow as { id?: string })?.id ?? null,
    });
    return created(reply, createdRow);
  });
  app.patch("/api/v1/categories/:id", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "service_categories", id, "Category not found");
    const body = forceBranchSalonId(req, parseBody(categoryBody, req.body));
    assertSalonAccess(req, body.salonId ?? existing.salon_id ?? null);
    const updated = await c.catalog.saveCategory(body, id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salonId ?? existing.salon_id ?? null,
      module: "services",
      action: "category.update",
      entityType: "category",
      entityId: id,
    });
    return ok(reply, updated);
  });
  app.delete("/api/v1/categories/:id", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "service_categories", id, "Category not found");
    const result = await c.catalog.deleteCategory(id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id ?? null,
      module: "services",
      action: "category.delete",
      entityType: "category",
      entityId: id,
    });
    return ok(reply, result);
  });

  app.get("/api/v1/services", { preHandler: optionalAuth }, async (req, reply) => {
    const query = req.query as { includeInactive?: string; includeAllHq?: string };
    const activeOnly = query.includeInactive !== "true";
    const includeAllHq = query.includeAllHq === "true";
    return ok(reply, await c.catalog.listServices(salonScope(req), activeOnly, includeAllHq));
  });

  app.get("/api/v1/salons/:id/branch-services", { preHandler: optionalAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const serviceIds = await c.catalog.getBranchServiceIds(id);
    return ok(reply, serviceIds);
  });

  app.post("/api/v1/salons/:id/branch-services/toggle", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    assertSalonAccess(req, id);
    const body = req.body as { serviceId: string; enabled: boolean };
    const result = await c.catalog.toggleBranchService(id, body.serviceId, Boolean(body.enabled));
    return ok(reply, result);
  });

  app.post("/api/v1/salons/:id/branch-services/batch", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    assertSalonAccess(req, id);
    const body = req.body as {
      categoryId?: string;
      enableAll?: boolean;
      disableAll?: boolean;
      serviceIds?: string[];
      enabled?: boolean;
    };
    const result = await c.catalog.batchSetBranchServices(id, body);
    return ok(reply, result);
  });
  app.post("/api/v1/services", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const body = forceBranchSalonId(req, parseBody(serviceBody, req.body));
    assertSalonAccess(req, body.salon_id ?? null);
    const createdRow = await c.catalog.saveService(body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salon_id ?? null,
      module: "services",
      action: "service.create",
      entityType: "service",
      entityId: (createdRow as { id?: string })?.id ?? null,
    });
    return created(reply, createdRow);
  });
  app.patch("/api/v1/services/:id", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "services", id, "Service not found");
    const body = forceBranchSalonId(req, parseBody(z.object({}).passthrough(), req.body) as Record<string, unknown>);
    if (body.salon_id !== undefined) assertSalonAccess(req, body.salon_id as string | null);
    const updated = await c.catalog.saveService(body, id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: (body.salon_id as string | null | undefined) ?? existing.salon_id ?? null,
      module: "services",
      action: "service.update",
      entityType: "service",
      entityId: id,
    });
    return ok(reply, updated);
  });
  app.delete("/api/v1/services/:id", { preHandler: [authenticate, requirePermission("services")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "services", id, "Service not found");
    const result = await c.catalog.deleteService(id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id ?? null,
      module: "services",
      action: "service.delete",
      entityType: "service",
      entityId: id,
    });
    return ok(reply, result);
  });

  app.get("/api/v1/professionals", { preHandler: optionalAuth }, async (req, reply) => {
    const activeOnly = (req.query as { includeInactive?: string }).includeInactive !== "true";
    return ok(reply, await c.catalog.listProfessionals(salonScope(req), activeOnly));
  });
  app.post("/api/v1/professionals", { preHandler: [authenticate, requirePermission("professionals")] }, async (req, reply) => {
    const body = forceBranchSalonId(req, parseBody(professionalBody, req.body));
    assertSalonAccess(req, body.salon_id ?? null);
    const createdRow = await c.catalog.saveProfessional(body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salon_id ?? null,
      module: "professionals",
      action: "professional.create",
      entityType: "professional",
      entityId: (createdRow as { id?: string })?.id ?? null,
    });
    return created(reply, createdRow);
  });
  app.patch("/api/v1/professionals/:id", { preHandler: [authenticate, requirePermission("professionals")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "professionals", id, "Professional not found");
    const body = forceBranchSalonId(req, parseBody(z.object({}).passthrough(), req.body) as Record<string, unknown>);
    if (body.salon_id !== undefined) assertSalonAccess(req, body.salon_id as string | null);
    const updated = await c.catalog.saveProfessional(body, id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: (body.salon_id as string | null | undefined) ?? existing.salon_id ?? null,
      module: "professionals",
      action: "professional.update",
      entityType: "professional",
      entityId: id,
    });
    return ok(reply, updated);
  });
  app.put("/api/v1/professionals/:id/specializations", { preHandler: [authenticate, requirePermission("professionals")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    await requireEntitySalon(req, c.db, "professionals", id, "Professional not found");
    const body = parseBody(
      z.object({
        categoryIds: z.array(z.string().uuid()),
        /** categoryId → serviceIds this professional does NOT offer */
        exclusions: z.record(z.string().uuid(), z.array(z.string().uuid())).optional(),
      }),
      req.body
    );
    return ok(reply, await c.catalog.setSpecializations(id, body.categoryIds, body.exclusions ?? {}));
  });
  app.get("/api/v1/professionals/:id/schedule", async (req, reply) => {
    return ok(reply, await c.catalog.getSchedule((req.params as { id: string }).id));
  });
  app.put("/api/v1/professionals/:id/schedule", { preHandler: [authenticate, requirePermission("professionals")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    await requireEntitySalon(req, c.db, "professionals", id, "Professional not found");
    return ok(reply, await c.catalog.saveSchedule(id, req.body));
  });

  app.get("/api/v1/appointments/availability", { preHandler: optionalAuth }, async (req, reply) => {
    const query = z
      .object({
        date: z.string(),
        professionalIds: z.string(),
        durationMinutes: z.coerce.number().optional(),
        salonId: z.string().uuid().optional(),
        excludeAppointmentId: z.string().uuid().optional(),
        excludeAppointmentIds: uuidListFromQuery,
        /** When true, include customer busy intervals for the date (all branches). */
        includeUserBusy: z
          .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
          .optional(),
        /**
         * Admin adjust flow: customer whose slots must not overlap existing bookings
         * at any branch. Customers may omit this (uses their own auth user id).
         */
        customerUserId: z.string().uuid().optional(),
        /**
         * Cart-aware UI: include slotDetails with BOOKED / CART_CONFLICT / OUTSIDE_HOURS.
         * Requires salonId + auth or X-Guest-Cart-Token. Does not affect other customers.
         */
        includeCartConflicts: z
          .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
          .optional(),
        /** When editing an existing cart line, exclude it from CART_CONFLICT. */
        editingCartItemId: z.string().uuid().optional(),
        /**
         * Personalized empty-state diagnostics (free windows, max bookable, emptyReason).
         * Additive: without this flag response shape is unchanged.
         */
        includeDiagnostics: z
          .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
          .optional(),
        /**
         * With includeDiagnostics: scan other active salon professionals for bestAlternative.
         * Requires salonId. Default scoped to professionalIds only.
         */
        suggestAlternatives: z
          .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
          .optional(),
      })
      .parse(req.query);
    const excludeAppointmentIds = [
      ...new Set([
        ...(query.excludeAppointmentId ? [query.excludeAppointmentId] : []),
        ...(query.excludeAppointmentIds || []),
      ]),
    ];
    const wantCartConflicts =
      query.includeCartConflicts === "1" || query.includeCartConflicts === "true";
    const wantUserBusy = query.includeUserBusy === "1" || query.includeUserBusy === "true";
    const wantDiagnostics =
      query.includeDiagnostics === "1" || query.includeDiagnostics === "true";
    const wantSuggestAlternatives =
      query.suggestAlternatives === "1" || query.suggestAlternatives === "true";

    let cartConflicts: Array<{ startTime: string; endTime: string; cartItemId: string }> = [];
    if (wantCartConflicts && query.salonId) {
      const blocks = await c.cart.getCartTimeBlocks({
        salonId: query.salonId,
        date: query.date,
        actor: req.actor,
        headers: req.headers as Record<string, unknown>,
        excludeCartItemId: query.editingCartItemId ?? null,
      });
      cartConflicts = blocks.map((b) => ({
        startTime: b.startTime,
        endTime: b.endTime,
        cartItemId: b.cartItemId,
      }));
    }

    let busyUserId: string | null = null;
    if (wantUserBusy || wantDiagnostics) {
      if (req.actor?.role === "customer" && req.actor.userId) {
        busyUserId = req.actor.userId;
      } else if (
        req.actor?.role === "admin" &&
        query.customerUserId &&
        (req.actor.adminType === "super_admin" || Boolean(req.actor.salonId))
      ) {
        busyUserId = query.customerUserId;
      }
    }

    let userBusy: Awaited<ReturnType<typeof c.appointments.getUserBusyIntervals>> = [];
    if (busyUserId) {
      userBusy = await c.appointments.getUserBusyIntervals(
        busyUserId,
        query.date,
        excludeAppointmentIds,
      );
    }

    // Apply user-busy to selectable slots when caller asked for userBusy and/or diagnostics
    // so empty UI matches personalized reasons (opt-in; default path unchanged).
    const applyUserBusyToSlots = Boolean(busyUserId) && (wantUserBusy || wantDiagnostics);

    const availabilityResult = await c.appointments.availability({
      date: query.date,
      professionalIds: query.professionalIds.split(",").filter(Boolean),
      durationMinutes: query.durationMinutes,
      salonId: query.salonId,
      excludeAppointmentId: query.excludeAppointmentId,
      excludeAppointmentIds,
      includeSlotDetails: wantCartConflicts,
      cartConflicts,
      userBusyIntervals: wantDiagnostics || applyUserBusyToSlots ? userBusy : [],
      applyUserBusyToSlots,
      includeDiagnostics: wantDiagnostics,
      suggestAlternatives: wantSuggestAlternatives,
    });

    if (wantDiagnostics) {
      const wrapped = availabilityResult as {
        professionals: unknown[];
        diagnostics?: unknown;
      };
      // Include userBusy when we resolved a customer (auth / admin customerUserId).
      if (busyUserId) {
        return ok(reply, {
          professionals: wrapped.professionals,
          userBusy,
          diagnostics: wrapped.diagnostics,
        });
      }
      return ok(reply, {
        professionals: wrapped.professionals,
        diagnostics: wrapped.diagnostics,
      });
    }

    // BC: includeUserBusy only wraps when a user id was resolved (same as pre-diagnostics).
    if (wantUserBusy && busyUserId) {
      const professionals = Array.isArray(availabilityResult)
        ? availabilityResult
        : (availabilityResult as { professionals: unknown[] }).professionals;
      return ok(reply, { professionals, userBusy });
    }

    return ok(reply, availabilityResult);
  });

  app.post("/api/v1/bookings/quote", { preHandler: optionalAuth }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid(),
        serviceIds: z.array(z.string().uuid()).min(1),
        offerId: z.string().uuid().optional(),
        promoCode: z.string().optional(),
      })
      .parse(req.body);
    return ok(reply, await c.payments.quoteBooking({ ...body, userId: req.actor?.userId ?? null }));
  });

  // ---------------------------------------------------------------------------
  // Persistent booking cart (customer app + website). Drafts only — no slot lock.
  // Auth: Bearer customer JWT and/or X-Guest-Cart-Token. Checkout requires login.
  // ---------------------------------------------------------------------------
  const cartServiceLineSchema = z.object({
    serviceId: z.string().uuid().optional(),
    service_id: z.string().uuid().optional(),
    professionalId: z.string().uuid().nullable().optional(),
    professional_id: z.string().uuid().nullable().optional(),
    allowAnyProfessional: z.boolean().optional(),
    allow_any_professional: z.boolean().optional(),
    date: z.string().min(8),
    startTime: z.string().optional(),
    start_time: z.string().optional(),
    endTime: z.string().optional(),
    end_time: z.string().optional(),
    dayNumber: z.coerce.number().int().min(1).optional(),
    day_number: z.coerce.number().int().min(1).optional(),
    durationMinutes: z.coerce.number().int().positive().optional(),
    duration_minutes: z.coerce.number().int().positive().optional(),
    priceSnapshot: z.coerce.number().optional(),
    price_snapshot: z.coerce.number().optional(),
  });

  const cartItemBodySchema = z.object({
    bookingType: z.enum(["normal", "multi_day", "offer"]).optional(),
    booking_type: z.enum(["normal", "multi_day", "offer"]).optional(),
    salonId: z.string().uuid().optional(),
    salon_id: z.string().uuid().optional(),
    offerId: z.string().uuid().nullable().optional(),
    offer_id: z.string().uuid().nullable().optional(),
    schedulingMode: z.enum(["continuous", "per_service"]).optional(),
    scheduling_mode: z.enum(["continuous", "per_service"]).optional(),
    packageManageMode: z.enum(["all", "per_day"]).nullable().optional(),
    package_manage_mode: z.enum(["all", "per_day"]).nullable().optional(),
    services: z.array(cartServiceLineSchema).min(1).optional(),
    daySelections: z
      .array(
        z.object({
          dayNumber: z.coerce.number().int().min(1).optional(),
          day_number: z.coerce.number().int().min(1).optional(),
          date: z.string().min(8),
          startTime: z.string().optional(),
          start_time: z.string().optional(),
          endTime: z.string().optional(),
          end_time: z.string().optional(),
        }),
      )
      .optional(),
    day_selections: z.array(z.record(z.unknown())).optional(),
    pricingSnapshot: z.record(z.unknown()).nullable().optional(),
    pricing_snapshot: z.record(z.unknown()).nullable().optional(),
    offerPolicySnapshot: z.record(z.unknown()).nullable().optional(),
    offer_policy_snapshot: z.record(z.unknown()).nullable().optional(),
    // Targeted PATCH fields
    serviceId: z.string().uuid().optional(),
    service_id: z.string().uuid().optional(),
    professionalId: z.string().uuid().nullable().optional(),
    professional_id: z.string().uuid().nullable().optional(),
    allowAnyProfessional: z.boolean().optional(),
    allow_any_professional: z.boolean().optional(),
    date: z.string().optional(),
    startTime: z.string().optional(),
    start_time: z.string().optional(),
    endTime: z.string().optional(),
    end_time: z.string().optional(),
    durationMinutes: z.coerce.number().optional(),
    duration_minutes: z.coerce.number().optional(),
    dayNumber: z.coerce.number().int().optional(),
    day_number: z.coerce.number().int().optional(),
  });

  app.get("/api/v1/cart", { preHandler: optionalAuth }, async (req, reply) => {
    const query = z.object({ salonId: z.string().uuid().optional(), salon_id: z.string().uuid().optional() }).parse(req.query);
    const salonId = query.salonId ?? query.salon_id;
    if (!salonId) throw errors.validation("salon_id is required");
    const cart = await c.cart.getCart({
      salonId,
      actor: req.actor,
      headers: req.headers as Record<string, unknown>,
    });
    if (cart.guestToken) reply.header("X-Guest-Cart-Token", cart.guestToken);
    return ok(reply, cart);
  });

  app.post("/api/v1/cart/items", { preHandler: optionalAuth }, async (req, reply) => {
    const body = cartItemBodySchema.parse(req.body ?? {});
    const salonId = body.salonId ?? body.salon_id;
    if (!salonId) throw errors.validation("salon_id is required");
    if (!body.services?.length) throw errors.validation("services are required");
    const cart = await c.cart.addItem({
      actor: req.actor,
      headers: req.headers as Record<string, unknown>,
      body: body as Record<string, unknown>,
    });
    if (cart.guestToken) reply.header("X-Guest-Cart-Token", cart.guestToken);
    return created(reply, cart);
  });

  app.patch("/api/v1/cart/items/:id", { preHandler: optionalAuth }, async (req, reply) => {
    const body = cartItemBodySchema.parse(req.body ?? {});
    const cart = await c.cart.updateItem({
      itemId: (req.params as { id: string }).id,
      actor: req.actor,
      headers: req.headers as Record<string, unknown>,
      body: body as Record<string, unknown>,
    });
    return ok(reply, cart);
  });

  app.delete("/api/v1/cart/items/:id", { preHandler: optionalAuth }, async (req, reply) => {
    const cart = await c.cart.removeItem({
      itemId: (req.params as { id: string }).id,
      actor: req.actor,
      headers: req.headers as Record<string, unknown>,
    });
    return ok(reply, cart);
  });

  app.delete("/api/v1/cart", { preHandler: optionalAuth }, async (req, reply) => {
    const query = z
      .object({ salonId: z.string().uuid().optional(), salon_id: z.string().uuid().optional() })
      .parse(req.query);
    const body = z
      .object({ salonId: z.string().uuid().optional(), salon_id: z.string().uuid().optional() })
      .parse(req.body ?? {});
    const salonId = query.salonId ?? query.salon_id ?? body.salonId ?? body.salon_id;
    if (!salonId) throw errors.validation("salon_id is required");
    const cart = await c.cart.clearCart({
      salonId,
      actor: req.actor,
      headers: req.headers as Record<string, unknown>,
    });
    return ok(reply, cart);
  });

  app.post("/api/v1/cart/merge", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid().optional(),
        salon_id: z.string().uuid().optional(),
        guestToken: z.string().min(8).optional(),
        guest_token: z.string().min(8).optional(),
        guestCartId: z.string().uuid().optional(),
        guest_cart_id: z.string().uuid().optional(),
      })
      .parse(req.body ?? {});
    const salonId = body.salonId ?? body.salon_id;
    if (!salonId) throw errors.validation("salon_id is required");
    let guestToken = body.guestToken ?? body.guest_token ?? null;
    const guestCartId = body.guestCartId ?? body.guest_cart_id;
    if (!guestToken && guestCartId) {
      const guestCart = await c.db("booking_carts").where({ id: guestCartId }).first();
      guestToken = guestCart?.guest_token ? String(guestCart.guest_token) : null;
    }
    const cart = await c.cart.merge({
      actor: req.actor!,
      salonId,
      guestToken,
      headers: req.headers as Record<string, unknown>,
    });
    return ok(reply, cart);
  });

  app.post("/api/v1/cart/validate", { preHandler: optionalAuth }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid().optional(),
        salon_id: z.string().uuid().optional(),
        itemIds: z.array(z.string().uuid()).optional(),
        item_ids: z.array(z.string().uuid()).optional(),
        paymentMethod: z.enum(["cash", "card"]).optional(),
        payment_method: z.enum(["cash", "card"]).optional(),
      })
      .parse(req.body ?? {});
    const salonId = body.salonId ?? body.salon_id;
    if (!salonId) throw errors.validation("salon_id is required");
    return ok(
      reply,
      await c.cart.validate({
        salonId,
        actor: req.actor,
        headers: req.headers as Record<string, unknown>,
        itemIds: body.itemIds ?? body.item_ids ?? null,
        paymentMethod: body.paymentMethod ?? body.payment_method ?? null,
      }),
    );
  });

  app.post("/api/v1/cart/checkout", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid().optional(),
        salon_id: z.string().uuid().optional(),
        itemIds: z.array(z.string().uuid()).min(1).optional(),
        item_ids: z.array(z.string().uuid()).min(1).optional(),
        paymentMethod: z.enum(["cash", "card"]).optional(),
        payment_method: z.enum(["cash", "card"]).optional(),
        paymentIntentId: z.string().nullable().optional(),
        payment_intent_id: z.string().nullable().optional(),
      })
      .parse(req.body ?? {});
    const salonId = body.salonId ?? body.salon_id;
    const itemIds = body.itemIds ?? body.item_ids;
    if (!salonId) throw errors.validation("salon_id is required");
    if (!itemIds?.length) throw errors.validation("item_ids is required");
    const result = await c.cart.checkout({
      actor: req.actor!,
      salonId,
      itemIds,
      paymentMethod: body.paymentMethod ?? body.payment_method ?? "cash",
      paymentIntentId: body.paymentIntentId ?? body.payment_intent_id ?? null,
    });
    return ok(reply, result);
  });

  /**
   * Preview whether a customer-chosen multi-day service split fits salon open hours
   * on each date. Offer packages should omit this call (or pass offerId to skip).
   * Does not create appointments — use before multi-day non-offer checkout.
   */
  app.post("/api/v1/appointments/duration-split-preview", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid(),
        offerId: z.string().uuid().optional().nullable(),
        days: z
          .array(
            z.object({
              dayNumber: z.coerce.number().int().min(1),
              date: z.string().min(8),
            }),
          )
          .min(1),
        services: z
          .array(
            z.object({
              serviceId: z.string().uuid(),
              dayNumber: z.coerce.number().int().min(1),
              durationMinutes: z.coerce.number().int().positive().optional(),
            }),
          )
          .min(1),
      })
      .parse(req.body);
    assertSalonAccess(req, body.salonId);
    return ok(
      reply,
      await evaluateDurationSplit(c.db, {
        salonId: body.salonId,
        offerId: body.offerId ?? null,
        days: body.days,
        services: body.services,
      }),
    );
  });

  app.post("/api/v1/promos/validate", { preHandler: optionalAuth }, async (req, reply) => {
    const body = z.object({ code: z.string() }).parse(req.body);
    const promo = await resolvePromoFromDb(c.db, body.code, req.actor?.userId ?? null);
    if (!promo) throw errors.validation("Invalid promo code");
    return ok(reply, promo);
  });

  app.get("/api/v1/appointments", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.list(req.actor!, req.query as Record<string, unknown>, salonScope(req)));
  });
  /** Admin tables: one page of booking blocks. Must stay above /appointments/:id. */
  app.get("/api/v1/appointments/ledger", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.listLedger(req.actor!, req.query as Record<string, unknown>, salonScope(req)));
  });
  app.get("/api/v1/appointments/payments-summary", { preHandler: [authenticate, requirePermission("payments")] }, async (req, reply) => {
    const from = String((req.query as { from?: string }).from || "").slice(0, 10);
    return ok(reply, await paymentsLedgerSummary(c.db, salonScope(req), from || "2000-01-01"));
  });
  /**
   * Admin KPI/tab aggregates for a date window (no decorated ledger).
   * Must be registered before /appointments/:id so "summary" is not parsed as an id.
   */
  app.get("/api/v1/appointments/summary", { preHandler: authenticate }, async (req, reply) => {
    return ok(
      reply,
      await c.appointments.summary(req.actor!, req.query as Record<string, unknown>, salonScope(req)),
    );
  });
  /**
   * Desk POS: customer busy windows for a date (CRM = all branches).
   * Must be registered before /appointments/:id so "customer-busy" is not parsed as an id.
   */
  app.get("/api/v1/appointments/customer-busy", { preHandler: authenticate }, async (req, reply) => {
    const query = z
      .object({
        date: z.string().min(8),
        salonId: z.string().uuid(),
        customerUserId: z.string().uuid().optional(),
        excludeAppointmentId: z.string().uuid().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
      })
      .parse(req.query);
    assertSalonAccess(req, query.salonId);
    const intervals = await c.appointments.listCustomerBusyForDesk({
      actor: req.actor!,
      date: query.date,
      salonId: query.salonId,
      customerUserId: query.customerUserId || null,
      walkinContact:
        query.phone || query.email
          ? { phone: query.phone || null, email: query.email || null }
          : null,
      excludeAppointmentId: query.excludeAppointmentId || null,
    });
    return ok(reply, { intervals });
  });
  /**
   * Desk POS: authoritative overlap preview using catalog durations (create parity).
   */
  app.post("/api/v1/appointments/customer-overlap-check", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        salonId: z.string().uuid(),
        appointmentDate: z.string().min(8),
        startTime: z.string().min(4),
        services: z
          .array(
            z.object({
              id: z.string().uuid(),
              scheduled_start_time: z.string().optional().nullable(),
              scheduled_end_time: z.string().optional().nullable(),
            }),
          )
          .min(1),
        customerUserId: z.string().uuid().optional().nullable(),
        walkinContact: z.record(z.unknown()).optional().nullable(),
        excludeAppointmentId: z.string().uuid().optional().nullable(),
      })
      .parse(req.body);
    assertSalonAccess(req, body.salonId);
    const result = await c.appointments.checkCustomerVisitOverlap({
      actor: req.actor!,
      salonId: body.salonId,
      appointmentDate: body.appointmentDate,
      startTime: body.startTime,
      services: body.services,
      customerUserId: body.customerUserId || null,
      walkinContact: body.walkinContact || null,
      excludeAppointmentId: body.excludeAppointmentId || null,
    });
    return ok(reply, result);
  });
  app.get("/api/v1/appointments/:id", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.getById(req.actor!, (req.params as { id: string }).id));
  });
  app.post("/api/v1/appointments", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({
      salonId: z.string().uuid(),
      appointmentDate: z.string(),
      startTime: z.string(),
      services: z.array(z.object({
        id: z.string(),
        name: z.string(),
        duration_minutes: z.number(),
        price: z.number(),
        professional_id: z.string().optional(),
        /** Per-service times for schedule-by-service (gaps allowed). */
        scheduled_start_time: z.string().optional(),
        scheduled_end_time: z.string().optional(),
      })).min(1),
      professionalId: z.string().uuid().optional(),
      paymentMethod: z.enum(["cash", "card", "other"]).default("cash"),
      offerId: z.string().uuid().optional(),
      groupBookingId: z.string().uuid().optional(),
      notes: z.string().optional(),
      walkinContact: z.record(z.unknown()).optional(),
      isPaymentHold: z.boolean().optional(),
      paymentIntentId: z.string().optional(),
      totalAmount: z.coerce.number().optional(),
      customerUserId: z.string().uuid().optional(),
      promoCode: z.string().optional(),
      /** When replacing an existing visit (reschedule), ignore it for overlap checks. */
      excludeAppointmentId: z.string().uuid().optional(),
      /** Admin desk (POS): mark paid without Stripe — cash/card collected at counter. */
      markCollected: z.boolean().optional(),
      /** Booking channel: pos | customer | admin (optional; inferred from actor when omitted). */
      bookingSource: z.enum(["pos", "customer", "admin"]).optional(),
    }).parse(req.body);
    assertSalonAccess(req, body.salonId);
    const { result } = await beginIdempotent(c.db, {
      userId: req.actor!.userId,
      key: readIdempotencyKey(req),
      body,
      run: () => c.appointments.create({ actor: req.actor!, ...body }),
    });
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salonId,
      module: "appointments",
      action: "appointment.create",
      entityType: "appointment",
      entityId: (result as { id?: string })?.id ?? null,
      metadata: { paymentMethod: body.paymentMethod, bookingSource: body.bookingSource ?? null },
    });
    return created(reply, result);
  });
  app.post("/api/v1/appointments/:id/confirm-payment", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ paymentIntentId: z.string() }).parse(req.body);
    return ok(reply, await c.appointments.confirmHold(req.actor!, (req.params as { id: string }).id, body.paymentIntentId));
  });
  app.post("/api/v1/appointments/:id/confirm-reschedule-fee", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ paymentIntentId: z.string() }).parse(req.body);
    return ok(reply, await c.appointments.confirmRescheduleFee(req.actor!, (req.params as { id: string }).id, body.paymentIntentId));
  });
  app.get("/api/v1/appointments/:id/cancel-preview", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.cancelPreview(req.actor!, (req.params as { id: string }).id));
  });
  app.get("/api/v1/appointments/:id/missed-preview", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.missedPreview(req.actor!, (req.params as { id: string }).id));
  });
  app.get("/api/v1/appointments/:id/reschedule-preview", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.appointments.reschedulePreview(req.actor!, (req.params as { id: string }).id));
  });
  app.get("/api/v1/appointments/group/:groupId/cancel-preview", { preHandler: authenticate }, async (req, reply) => {
    return ok(
      reply,
      await c.appointments.cancelGroupPreview(req.actor!, (req.params as { groupId: string }).groupId),
    );
  });
  app.post("/api/v1/appointments/group/:groupId/cancel", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ reason: z.string().optional(), applyPolicy: z.boolean().optional() }).parse(req.body ?? {});
    return ok(
      reply,
      await c.appointments.cancelGroup(
        req.actor!,
        (req.params as { groupId: string }).groupId,
        body.reason,
        body.applyPolicy ?? true,
      ),
    );
  });
  /** Admin: mark cash visit collected without forcing appointment status change. */
  app.post("/api/v1/appointments/:id/collect-cash", { preHandler: authenticate }, async (req, reply) => {
    if (req.actor!.role !== "admin") {
      return reply.code(403).send({ error: { message: "Admin only" } });
    }
    return ok(reply, await c.appointments.markCashCollected(req.actor!, (req.params as { id: string }).id));
  });
  /** Cancel whole Package MAIN (delegates to existing group cancel). */
  app.post("/api/v1/main-bookings/:mainId/cancel", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ reason: z.string().optional(), applyPolicy: z.boolean().optional() }).parse(req.body ?? {});
    const mainId = (req.params as { mainId: string }).mainId;
    const main =
      (await c.mainBookings.getById(mainId)) ||
      (await c.mainBookings.getByReference(mainId));
    if (!main) throw errors.notFound("Main booking not found");
    if (String(main.booking_type) !== "package") {
      throw errors.business(
        "Only Package (BUN) bookings can be cancelled as a whole. Cancel Multi-visit days or Single bookings individually."
      );
    }
    return ok(
      reply,
      await c.appointments.cancelGroup(
        req.actor!,
        String(main.group_booking_id),
        body.reason,
        body.applyPolicy ?? true,
      ),
    );
  });
  app.get("/api/v1/main-bookings/:mainId", { preHandler: authenticate }, async (req, reply) => {
    const mainId = (req.params as { mainId: string }).mainId;
    const main =
      (await c.mainBookings.getById(mainId)) ||
      (await c.mainBookings.getByReference(mainId));
    if (!main) throw errors.notFound("Main booking not found");
    const visits = await c.mainBookings.listVisits(String(main.id));
    const decorated = await Promise.all(
      visits.map(async (v: { id: string }) => c.appointments.getById(req.actor!, v.id)),
    );
    return ok(reply, {
      ...main,
      label:
        main.booking_type === "package"
          ? "Package"
          : main.booking_type === "single"
            ? "Single"
            : "Multi-visit",
      visits: decorated,
    });
  });
  app.post("/api/v1/appointments/:id/cancel", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ reason: z.string().optional(), applyPolicy: z.boolean().optional() }).parse(req.body ?? {});
    return ok(reply, await c.appointments.cancel(req.actor!, (req.params as { id: string }).id, body.reason, body.applyPolicy ?? true));
  });
  app.post("/api/v1/appointments/:id/reschedule", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ appointmentDate: z.string(), startTime: z.string(), professionalId: z.string().uuid().optional() }).parse(req.body);
    return ok(reply, await c.appointments.reschedule(req.actor!, (req.params as { id: string }).id, body));
  });
  app.post("/api/v1/appointments/:id/notify-admin-change", { preHandler: [authenticate, requirePermission("appointments")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const body = z.object({ message: z.string().min(1), title: z.string().optional() }).parse(req.body);
    const existing = await c.db("appointments").where({ id }).first();
    if (!existing) throw errors.notFound("Appointment not found");
    assertSalonAccess(req, existing.salon_id);
    return ok(reply, await c.appointments.notifyAdminChange(req.actor!, id, body));
  });
  app.patch("/api/v1/appointments/:id", { preHandler: [authenticate, requirePermission("appointments")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const body = z
      .object({
        appointmentDate: z.string().optional(),
        startTime: z.string().optional(),
        professionalId: z.string().uuid().optional(),
        replaceProfessionalId: z.string().uuid().optional(),
        services: z.array(z.record(z.any())).optional(),
        notesAppend: z.string().optional(),
      })
      .parse(req.body ?? {});
    const existing = await c.db("appointments").where({ id }).first();
    if (!existing) throw errors.notFound("Appointment not found");
    assertSalonAccess(req, existing.salon_id);
    const updated = await c.appointments.adminAdjust(req.actor!, id, body as any);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id,
      module: "appointments",
      action: "appointment.admin_adjust",
      entityType: "appointment",
      entityId: id,
      metadata: {
        appointmentDate: body.appointmentDate,
        startTime: body.startTime,
        professionalId: body.professionalId,
        replaceProfessionalId: body.replaceProfessionalId,
      },
    });
    return ok(reply, updated);
  });
  app.patch("/api/v1/appointments/:id/status", { preHandler: [authenticate, requirePermission("appointments")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const body = z
      .object({
        status: z.string(),
        reason: z.string().optional(),
        notifyCustomer: z.boolean().optional(),
      })
      .parse(req.body);
    const existing = await c.db("appointments").where({ id }).first();
    if (!existing) throw errors.notFound("Appointment not found");
    assertSalonAccess(req, existing.salon_id);
    const updated = await c.appointments.updateStatus(req.actor!, id, body.status, body.reason, {
      notifyCustomer: body.notifyCustomer,
    });
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id,
      module: "appointments",
      action: "appointment.status",
      entityType: "appointment",
      entityId: id,
      metadata: { status: body.status, reason: body.reason ?? null },
    });
    return ok(reply, updated);
  });

  app.post("/api/v1/payments/intents", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        appointmentId: z.string().uuid().optional(),
        salonId: z.string().uuid().optional(),
        serviceIds: z.array(z.string().uuid()).optional(),
        offerId: z.string().uuid().optional(),
        promoCode: z.string().optional(),
        currency: z.string().optional(),
        payNowOnly: z.boolean().optional(),
        /** Ignored — kept for backward compatibility with older clients */
        amountUsd: z.number().optional(),
      })
      .parse(req.body);
    const { result } = await beginIdempotent(c.db, {
      userId: req.actor!.userId,
      key: readIdempotencyKey(req),
      body,
      run: () => c.payments.createBookingIntent({ ...body, userId: req.actor!.userId }),
    });
    return created(reply, result);
  });
  app.post("/api/v1/payments/reschedule-fee", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        appointmentId: z.string().uuid(),
        currency: z.string().optional(),
        amountUsd: z.number().optional(),
        feePercentage: z.number().optional(),
      })
      .parse(req.body);
    return created(reply, await c.payments.createRescheduleIntent({
      ...body,
      userId: req.actor!.userId,
      isAdmin: req.actor!.role === "admin",
      salonId: req.actor!.salonId,
      superAdmin: req.actor!.adminType === "super_admin",
    }));
  });
  app.post("/api/v1/payments/refunds", { preHandler: [authenticate, requirePermission("payments")] }, async (req, reply) => {
    const body = z
      .object({
        appointmentId: z.string().uuid(),
        applyPolicy: z.boolean().optional(),
        /** Ignored — amount always server-computed */
        paymentIntentId: z.string().optional(),
        refundAmountCents: z.number().optional(),
      })
      .parse(req.body);
    const appt = await c.db("appointments").where({ id: body.appointmentId }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    assertSalonAccess(req, appt.salon_id);
    const result = await c.payments.refundForAppointment({
      appointmentId: body.appointmentId,
      applyPolicy: body.applyPolicy,
      isAdmin: true,
    });
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: appt.salon_id,
      module: "payments",
      action: "refund",
      entityType: "appointment",
      entityId: body.appointmentId,
    });
    return ok(reply, result);
  });
  app.get("/api/v1/payments", { preHandler: [authenticate, requirePermission("payments")] }, async (req, reply) => {
    const query = req.query as { from?: string; to?: string; appointmentIds?: string };
    const appointmentIds = String(query.appointmentIds || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 500);
    return ok(
      reply,
      await c.payments.list(
        salonScope(req),
        query.from,
        query.to,
        appointmentIds.length ? appointmentIds : undefined,
      ),
    );
  });

  // ── Outstanding cash policy fees (reschedule / cancellation due at venue) ──
  app.get("/api/v1/payments/outstanding", { preHandler: authenticate }, async (req, reply) => {
    const query = req.query as { userId?: string; salonId?: string };
    const isStaff = req.actor!.role === "admin";
    const requestedUserId = query.userId ? String(query.userId) : "";
    if (requestedUserId && requestedUserId !== req.actor!.userId && !isStaff) {
      throw errors.forbidden();
    }
    const userId = isStaff && requestedUserId ? requestedUserId : req.actor!.userId;
    const salonId = isStaff ? query.salonId || salonScope(req) : null;
    return ok(reply, await c.outstandingFees.summarizeForUser(userId, { salonId }));
  });

  app.get(
    "/api/v1/payments/outstanding/customers",
    { preHandler: [authenticate, requirePermission("customers")] },
    async (req, reply) => {
      return ok(reply, await c.outstandingFees.listCustomersWithOutstanding(salonScope(req)));
    }
  );

  app.post(
    "/api/v1/payments/outstanding/collect",
    { preHandler: [authenticate, requirePermission("customers")] },
    async (req, reply) => {
      const body = z
        .object({
          userId: z.string().uuid(),
          feeIds: z.array(z.string().uuid()).optional(),
          salonId: z.string().uuid().optional(),
        })
        .parse(req.body);
      const summary = await c.outstandingFees.collectFees({
        userId: body.userId,
        feeIds: body.feeIds,
        via: "cash_desk",
        actorUserId: req.actor!.userId,
        salonId: body.salonId || salonScope(req),
      });
      await writeAuditLog(c.db, {
        actor: req.actor,
        salonId: body.salonId || salonScope(req),
        module: "payments",
        action: "outstanding.collect_cash",
        entityType: "user",
        entityId: body.userId,
        metadata: { feeIds: body.feeIds || null, totalUsd: summary.totalUsd },
      });
      return ok(reply, summary);
    }
  );

  app.post(
    "/api/v1/payments/outstanding/waive",
    { preHandler: [authenticate, requirePermission("customers")] },
    async (req, reply) => {
      const body = z
        .object({
          userId: z.string().uuid(),
          feeIds: z.array(z.string().uuid()).optional(),
          reason: z.string().min(2).max(500),
          salonId: z.string().uuid().optional(),
        })
        .parse(req.body);
      const summary = await c.outstandingFees.waiveFees({
        userId: body.userId,
        feeIds: body.feeIds,
        reason: body.reason,
        actorUserId: req.actor!.userId,
        salonId: body.salonId || salonScope(req),
      });
      await writeAuditLog(c.db, {
        actor: req.actor,
        salonId: body.salonId || salonScope(req),
        module: "payments",
        action: "outstanding.waive",
        entityType: "user",
        entityId: body.userId,
        metadata: { feeIds: body.feeIds || null, reason: body.reason },
      });
      return ok(reply, summary);
    }
  );

  app.post("/api/v1/payments/outstanding/intent", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        userId: z.string().uuid().optional(),
        feeIds: z.array(z.string().uuid()).optional(),
        currency: z.string().optional(),
      })
      .parse(req.body);
    const isStaff = req.actor!.role === "admin";
    const userId = isStaff && body.userId ? body.userId : req.actor!.userId;
    if (userId !== req.actor!.userId && !isStaff) throw errors.forbidden();
    const summary = await c.outstandingFees.summarizeForUser(userId);
    const fees = body.feeIds?.length
      ? summary.fees.filter((f) => body.feeIds!.includes(f.id))
      : summary.fees;
    const amountUsd = fees.reduce((s, f) => s + f.amount_usd, 0);
    if (amountUsd <= 0.009) throw errors.business("No outstanding fees to pay");
    return created(
      reply,
      await c.payments.createOutstandingFeesIntent({
        userId,
        amountUsd,
        currency: body.currency,
        feeIds: fees.map((f) => f.id),
      })
    );
  });

  app.post("/api/v1/payments/outstanding/confirm", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        paymentIntentId: z.string().min(3),
        userId: z.string().uuid().optional(),
        feeIds: z.array(z.string().uuid()).optional(),
      })
      .parse(req.body);
    const isStaff = req.actor!.role === "admin";
    const userId = isStaff && body.userId ? body.userId : req.actor!.userId;
    if (userId !== req.actor!.userId && !isStaff) throw errors.forbidden();

    const intent = await c.payments.retrieveIntent(body.paymentIntentId);
    const statusOk =
      intent.status === "succeeded" ||
      (c.payments.allowsTestPayments() && String(body.paymentIntentId).startsWith("pi_test_"));
    if (!statusOk) throw errors.business("Payment has not succeeded");
    const metaUserId = String((intent as { metadata?: { user_id?: string } }).metadata?.user_id || "");
    if (metaUserId && metaUserId !== userId) throw errors.forbidden("PaymentIntent does not belong to this customer");

    const metaFeeIds = String((intent as { metadata?: { fee_ids?: string } }).metadata?.fee_ids || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const feeIds = body.feeIds?.length ? body.feeIds : metaFeeIds.length ? metaFeeIds : undefined;

    const summary = await c.outstandingFees.collectFees({
      userId,
      feeIds,
      via: "customer_card",
      actorUserId: req.actor!.userId,
      paymentIntentId: body.paymentIntentId,
    });
    return ok(reply, summary);
  });

  app.post("/api/v1/payments/stripe/webhook", { config: { rateLimit: false } }, async (req, reply) => {
    const rawBody = (req as { rawBody?: Buffer }).rawBody;
    if (!rawBody) throw errors.validation("Missing raw body for Stripe webhook");
    const signature = req.headers["stripe-signature"];
    return ok(
      reply,
      await c.payments.handleStripeWebhook(rawBody, typeof signature === "string" ? signature : undefined),
    );
  });

  // Global brand theme (all branches). Public GET; write = super_admin only.
  app.get("/api/v1/theme", { preHandler: optionalAuth }, async (_req, reply) => {
    return ok(reply, await c.platform.getBrandTheme());
  });
  app.put("/api/v1/theme", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z
      .object({
        mode: z.enum(["default", "custom"]),
        colors: z.record(z.string()).nullable().optional(),
      })
      .parse(req.body ?? {});
    const result = await c.platform.saveBrandTheme(req.actor!.userId, body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: null,
      module: "settings",
      action: "theme.update",
      entityType: "app_theme",
      entityId: "global",
      metadata: { mode: body.mode },
    });
    return ok(reply, result);
  });
  app.post("/api/v1/theme/reset", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const result = await c.platform.resetBrandTheme(req.actor!.userId);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: null,
      module: "settings",
      action: "theme.reset",
      entityType: "app_theme",
      entityId: "global",
    });
    return ok(reply, result);
  });

  // Custom Saved Theme Presets / Designs
  app.get("/api/v1/theme/presets", { preHandler: [authenticate, requireSuperAdmin] }, async (_req, reply) => {
    return ok(reply, await c.platform.listThemePresets());
  });
  app.post("/api/v1/theme/presets", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z
      .object({
        name: z.string().min(1).max(100),
        colors: z.record(z.string()).optional(),
      })
      .parse(req.body ?? {});
    const result = await c.platform.createThemePreset(req.actor!.userId, body);
    return created(reply, result);
  });
  app.put("/api/v1/theme/presets/:id", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().min(1).max(100).optional(),
        colors: z.record(z.string()).optional(),
      })
      .parse(req.body ?? {});
    const result = await c.platform.updateThemePreset(id, body);
    return ok(reply, result);
  });
  app.delete("/api/v1/theme/presets/:id", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const result = await c.platform.deleteThemePreset(id);
    return ok(reply, result);
  });

  app.get("/api/v1/policies", { preHandler: optionalAuth }, async (req, reply) => {
    const salonId = salonScope(req);
    if (!salonId) return ok(reply, { cancellation: null, reschedule: null, missed: null, tax: null });
    return ok(reply, await c.platform.getPolicies(salonId));
  });
  app.put("/api/v1/policies", { preHandler: [authenticate, requirePermission("settings")] }, async (req, reply) => {
    const salonId = salonScope(req);
    if (!salonId) throw errors.validation("Select a branch before saving policies.");
    assertSalonAccess(req, salonId);
    const result = await c.platform.savePolicies(salonId, z.object({}).passthrough().parse(req.body));
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId,
      module: "settings",
      action: "policies.update",
      entityType: "salon",
      entityId: salonId,
    });
    return ok(reply, result);
  });

  app.get("/api/v1/offers", { preHandler: optionalAuth }, async (req, reply) => {
    return ok(reply, await c.platform.listOffers(salonScope(req), req.actor?.role !== "admin"));
  });
  /**
   * Offer booking totals without downloading appointment rows.
   * Must be registered before /offers/:id.
   */
  app.get("/api/v1/offers/booked-counts", { preHandler: authenticate }, async (req, reply) => {
    const query = req.query as Record<string, unknown>;
    const from = query.from != null && String(query.from).trim() !== "" ? String(query.from) : null;
    return ok(reply, await c.platform.offerBookedCounts(salonScope(req), from));
  });
  app.post("/api/v1/offers", { preHandler: [authenticate, requirePermission("offers")] }, async (req, reply) => {
    const body = forceBranchSalonId(
      req,
      z.object({
        salon_id: z.string().uuid(),
        title: z.string(),
        image_url: z.string(),
        discount_percent: z.number().default(0),
        cta_label: z.string().default("Book now"),
        payment_methods: z.enum(["cash", "card", "both"]).default("both"),
        services: z.array(z.object({ serviceId: z.string().uuid(), dayNumber: z.number().optional() })).default([]),
      }).passthrough().parse(req.body),
    );
    assertSalonAccess(req, body.salon_id);
    const { services, ...offer } = body;
    const createdRow = await c.platform.saveOffer(offer, services);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salon_id,
      module: "offers",
      action: "offer.create",
      entityType: "offer",
      entityId: (createdRow as { id?: string })?.id ?? null,
    });
    return created(reply, createdRow);
  });
  app.patch("/api/v1/offers/:id", { preHandler: [authenticate, requirePermission("offers")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "hero_offers", id, "Offer not found");
    const body = forceBranchSalonId(
      req,
      z.object({
        salon_id: z.string().uuid().optional(),
        title: z.string().optional(),
        image_url: z.string().optional(),
        services: z.array(z.object({ serviceId: z.string().uuid(), dayNumber: z.number().optional() })).optional(),
      }).passthrough().parse(req.body),
    );
    if (body.salon_id !== undefined) assertSalonAccess(req, body.salon_id);
    const { services, ...offer } = body;
    // Preserve existing service links on partial updates (e.g. activate/deactivate).
    const updated = await c.platform.saveOffer(
      offer,
      body.services !== undefined ? services ?? [] : undefined,
      id,
    );
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salon_id ?? existing.salon_id ?? null,
      module: "offers",
      action: "offer.update",
      entityType: "offer",
      entityId: id,
    });
    return ok(reply, updated);
  });
  app.delete("/api/v1/offers/:id", { preHandler: [authenticate, requirePermission("offers")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await requireEntitySalon(req, c.db, "hero_offers", id, "Offer not found");
    const result = await c.platform.deleteOffer(id);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id ?? null,
      module: "offers",
      action: "offer.delete",
      entityType: "offer",
      entityId: id,
    });
    return ok(reply, result);
  });

  app.get("/api/v1/reviews", { preHandler: optionalAuth }, async (req, reply) => {
    return ok(reply, await c.platform.listReviews(salonScope(req), req.actor?.role === "admin"));
  });
  app.post("/api/v1/reviews", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({
      professionalId: z.string().uuid(),
      appointmentId: z.string().uuid().optional(),
      salonId: z.string().uuid().optional(),
      rating: z.number().min(1).max(5),
      reviewText: z.string().optional(),
      reviewerName: z.string().optional(),
      reviewerAvatar: z.string().trim().min(1).optional(),
    }).parse(req.body);
    return created(reply, await c.platform.addReview({
      ...body,
      userId: req.actor!.userId,
      isAdmin: req.actor!.role === "admin",
    }));
  });
  app.patch("/api/v1/reviews/:id", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    const body = z.object({ isHidden: z.boolean() }).parse(req.body);
    const reviewId = (req.params as { id: string }).id;
    const review = await c.platform.setReviewHidden(reviewId, body.isHidden, salonScope(req), req.actor!);
    return ok(reply, review);
  });

  app.get("/api/v1/favorites", { preHandler: authenticate }, async (req, reply) => ok(reply, await c.platform.listFavorites(req.actor!.userId)));
  app.get("/api/v1/favorites/summary", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    return ok(reply, await c.platform.summarizeFavoriteCounts(salonScope(req)));
  });
  app.get("/api/v1/favorites/services/:id/users", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    return ok(
      reply,
      await c.platform.listServiceFavoriters((req.params as { id: string }).id, salonScope(req))
    );
  });
  app.post("/api/v1/favorites/services", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ serviceId: z.string().uuid(), professionalId: z.string().uuid().optional() }).parse(req.body);
    return ok(reply, await c.platform.toggleFavoriteService(req.actor!.userId, body.serviceId, body.professionalId));
  });
  app.delete("/api/v1/favorites/services/:id", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.platform.deleteFavoriteService(req.actor!.userId, (req.params as { id: string }).id));
  });
  app.post("/api/v1/favorites/professionals", { preHandler: authenticate }, async (req, reply) => {
    const body = z.object({ professionalId: z.string().uuid() }).parse(req.body);
    return ok(reply, await c.platform.toggleFavoriteProfessional(req.actor!.userId, body.professionalId));
  });
  app.delete("/api/v1/favorites/professionals/:id", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.platform.deleteFavoriteProfessional(req.actor!.userId, (req.params as { id: string }).id));
  });
  app.post("/api/v1/favorites/appointments", { preHandler: authenticate }, async (req, reply) => {
    const body = z
      .object({
        appointmentId: z.string().uuid().optional(),
        appointmentData: z.record(z.string(), z.unknown()).optional(),
      })
      .refine((v) => !!v.appointmentId || !!v.appointmentData, {
        message: "appointmentId or appointmentData is required",
      })
      .parse(req.body);
    return ok(
      reply,
      await c.platform.toggleFavoriteAppointment(
        req.actor!.userId,
        body.appointmentId ?? null,
        body.appointmentData ?? null,
      ),
    );
  });
  app.delete("/api/v1/favorites/appointments/:id", { preHandler: authenticate }, async (req, reply) => {
    return ok(
      reply,
      await c.platform.deleteFavoriteAppointment(req.actor!.userId, (req.params as { id: string }).id),
    );
  });

  app.get("/api/v1/notifications", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.notifications.listMine(req.actor!.userId, req.query as Record<string, unknown>, salonScope(req)));
  });
  app.patch("/api/v1/notifications/:id/read", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, await c.notifications.markRead(req.actor!.userId, (req.params as { id: string }).id));
  });
  app.get("/api/v1/admin-notifications", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    return ok(reply, await c.notifications.listAdmin(salonScope(req), req.query as Record<string, unknown>, req.actor!.adminType === "super_admin"));
  });
  app.patch("/api/v1/admin-notifications/:id/read", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    return ok(reply, await c.notifications.markAdminRead((req.params as { id: string }).id, salonScope(req), req.actor!));
  });

  app.post("/api/v1/support", { preHandler: optionalAuth }, async (req, reply) => {
    const body = z.object({
      note: z.string().min(3),
      salonId: z.string().uuid().optional(),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      email: z.string().email().optional(),
      phone: z.string().optional(),
    }).parse(req.body);
    return created(reply, await c.platform.createSupport({ ...body, userId: req.actor?.userId ?? null }));
  });
  app.get("/api/v1/support", { preHandler: authenticate }, async (req, reply) => {
    return ok(
      reply,
      await c.platform.listSupport(req.actor!.userId, req.actor!.role === "admin", salonScope(req), req.query as Record<string, unknown>),
    );
  });
  app.get("/api/v1/support/count", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, {
      openCount: await c.platform.countOpenSupport(req.actor!.userId, req.actor!.role === "admin", salonScope(req)),
    });
  });
  app.patch("/api/v1/support/:id", { preHandler: [authenticate, requirePermission("support")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const existing = await c.db("support_requests").where({ id }).first();
    if (!existing) throw errors.notFound("Support request not found");
    assertSalonAccess(req, existing.salon_id);
    const body = z.object({ status: z.string(), adminComment: z.string().optional() }).parse(req.body);
    const updated = await c.platform.updateSupportStatus(id, body.status, body.adminComment);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: existing.salon_id,
      module: "support",
      action: "support.update",
      entityType: "support_request",
      entityId: id,
      metadata: { status: body.status },
    });
    return ok(reply, updated);
  });

  app.get("/api/v1/customers", { preHandler: [authenticate, requirePermission("customers")] }, async (req, reply) => {
    return ok(reply, await c.catalog.listCustomers(req.query as Record<string, unknown>, salonScope(req)));
  });
  app.get("/api/v1/customers/summary", { preHandler: [authenticate, requirePermission("customers")] }, async (req, reply) => {
    return ok(reply, await customerSummary(c.db, salonScope(req)));
  });
  app.get("/api/v1/customers/:id", { preHandler: [authenticate, requirePermission("customers")] }, async (req, reply) => {
    return ok(reply, await c.catalog.getCustomer((req.params as { id: string }).id, salonScope(req), req.actor!));
  });
  app.patch("/api/v1/customers/:id/status", { preHandler: [authenticate, requirePermission("customers")] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const body = z
      .object({
        status: z.enum(["active", "inactive"]),
        applyPolicy: z.boolean().optional(),
        cancelOpen: z.boolean().optional(),
      })
      .parse(req.body);
    await c.catalog.getCustomer(id, salonScope(req), req.actor!);
    if (body.status === "inactive" && body.cancelOpen !== false) {
      await c.appointments.cancelOpenForUser(req.actor!, id, body.applyPolicy ?? true);
    }
    const updated = await c.catalog.setCustomerStatus(id, body.status);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: salonScope(req),
      module: "customers",
      action: "customer.status",
      entityType: "user",
      entityId: id,
      metadata: { status: body.status },
    });
    return ok(reply, updated);
  });

  app.get("/api/v1/admins", { preHandler: [authenticate, requireSuperAdmin] }, async (_req, reply) => {
    return ok(reply, await c.platform.listAdmins());
  });
  app.post("/api/v1/admins", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const body = z.object({
      email: z.string().email(),
      password: newPasswordSchema,
      displayName: z.string(),
      adminType: z.enum(["super_admin", "admin", "moderator"]).default("admin"),
      salonId: z.string().uuid().optional(),
      mobile: z.string().optional(),
      countryCode: z.string().optional(),
    }).parse(req.body);
    const createdAdmin = await c.platform.createAdmin({ ...body, createdBy: req.actor!.userId });
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salonId ?? null,
      module: "settings",
      action: "admin.create",
      entityType: "admin",
      entityId: (createdAdmin as { id?: string })?.id ?? null,
    });
    return created(reply, createdAdmin);
  });
  app.post("/api/v1/salons/:id/admin-password", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const salonId = (req.params as { id: string }).id;
    const body = z
      .object({
        currentPassword: z.string().min(1),
        nextPassword: newPasswordSchema,
      })
      .parse(req.body);
    const result = await c.platform.setSalonAdminPassword(
      req.actor!.userId,
      salonId,
      body.currentPassword,
      body.nextPassword
    );
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId,
      module: "settings",
      action: "admin.password_set",
      entityType: "salon",
      entityId: salonId,
      metadata: { isHqSalon: result.isHqSalon, adminId: result.adminId },
    });
    return ok(reply, result);
  });
  app.patch("/api/v1/admins/:id", { preHandler: [authenticate, requireSuperAdmin] }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const body = z.object({
      displayName: z.string().optional(),
      adminType: z.enum(["super_admin", "admin", "moderator"]).optional(),
      salonId: z.string().uuid().nullable().optional(),
      isActive: z.boolean().optional(),
      mobile: z.string().optional(),
      countryCode: z.string().optional(),
      permissions: z.array(z.string()).nullable().optional(),
    }).parse(req.body);
    const updated = await c.platform.updateAdmin(id, body);
    await writeAuditLog(c.db, {
      actor: req.actor,
      salonId: body.salonId ?? null,
      module: "settings",
      action: "admin.update",
      entityType: "admin",
      entityId: id,
    });
    return ok(reply, updated);
  });

  app.get("/api/v1/reports/summary", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const query = z.object({ from: z.string(), to: z.string() }).parse(req.query);
    return ok(reply, await c.platform.reports(salonScope(req), query.from, query.to));
  });
  app.get("/api/v1/reports/detail", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const query = z.object({ from: z.string(), to: z.string() }).parse(req.query);
    return ok(reply, await reportDetail(c.db, salonScope(req), query.from, query.to));
  });
  app.get("/api/v1/dashboard/overview", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    return ok(reply, await dashboardOverview(c.db, salonScope(req), req.query as Record<string, unknown>));
  });
  app.get("/api/v1/branches/summary", { preHandler: [authenticate, requireAdmin] }, async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    let ids = String(query.salonIds || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, 50);
    if (req.actor?.adminType !== "super_admin") {
      const scoped = req.actor?.salonId ? String(req.actor.salonId) : "";
      ids = ids.filter((id) => id === scoped);
      if (!ids.length && scoped) ids = [scoped];
    }
    return ok(
      reply,
      await branchSummaries(
        c.db,
        ids,
        String(query.historyStart || "").slice(0, 10),
        String(query.monthStart || "").slice(0, 10),
        String(query.monthEnd || "").slice(0, 10),
        String(query.prevStart || "").slice(0, 10),
        String(query.prevEnd || "").slice(0, 10),
      ),
    );
  });
  app.get("/api/v1/reports/professionals", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const query = z.object({ from: z.string(), to: z.string() }).parse(req.query);
    return ok(reply, await c.platform.professionalPerformance(salonScope(req), query.from, query.to));
  });

  // Insights Promotions — real draft / schedule / blast (Email + In-app live today).
  app.get("/api/v1/insights/campaigns", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    return ok(reply, await c.campaigns.list(salonScope(req)));
  });
  app.get("/api/v1/insights/campaigns/:id", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    return ok(reply, await c.campaigns.get(id, salonScope(req), req.actor!));
  });
  const insightCampaignBody = z.object({
    action: z.enum(["draft", "schedule", "blast"]),
    channel: z.string().min(1),
    // Plain message (In-app/SMS/WhatsApp) or plain-text fallback for Email. Email rich body is emailCustomization.htmlBody.
    message: z.string().min(1).max(4000),
    title: z.string().max(120).optional(),
    audienceKey: z.string().max(32).optional(),
    customerIds: z.array(z.string()).min(1),
    discountPercent: z.number().min(0).max(100).optional(),
    expectedResponseRate: z.number().min(0).max(100).optional(),
    predictedRevenue: z.number().optional(),
    scheduledAt: z.string().datetime({ offset: true }).or(z.string().min(1)).nullable().optional(),
    emailCustomization: z
      .object({
        subject: z.string().min(1).max(180),
        preheader: z.string().max(200).optional().default(""),
        headline: z.string().max(120).optional().default(""),
        htmlBody: z.string().min(1).max(40_000),
        ctaLabel: z.string().max(60).optional().default(""),
        ctaUrl: z.string().max(500).optional().default(""),
        greeting: z.string().max(120).optional().default(""),
      })
      .nullable()
      .optional(),
  });

  app.post("/api/v1/insights/campaigns", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const body = insightCampaignBody.parse(req.body);
    const result = await c.campaigns.create({
      actorUserId: req.actor!.userId,
      salonId: salonScope(req),
      action: body.action,
      channel: body.channel,
      message: body.message,
      title: body.title,
      audienceKey: body.audienceKey,
      customerIds: body.customerIds,
      discountPercent: body.discountPercent,
      expectedResponseRate: body.expectedResponseRate,
      predictedRevenue: body.predictedRevenue,
      scheduledAt: body.scheduledAt,
      emailCustomization: body.emailCustomization,
    });
    return created(reply, result);
  });

  // Edit / send / re-schedule an existing draft or scheduled campaign (in place).
  app.patch("/api/v1/insights/campaigns/:id", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const body = insightCampaignBody.parse(req.body);
    await c.campaigns.get(id, salonScope(req), req.actor!);
    const result = await c.campaigns.update(id, {
      actorUserId: req.actor!.userId,
      salonId: salonScope(req),
      action: body.action,
      channel: body.channel,
      message: body.message,
      title: body.title,
      audienceKey: body.audienceKey,
      customerIds: body.customerIds,
      discountPercent: body.discountPercent,
      expectedResponseRate: body.expectedResponseRate,
      predictedRevenue: body.predictedRevenue,
      scheduledAt: body.scheduledAt,
      emailCustomization: body.emailCustomization,
    });
    return ok(reply, result);
  });

  // Cancel a draft or scheduled campaign (moves to History as Cancelled).
  app.post("/api/v1/insights/campaigns/:id/cancel", { preHandler: [authenticate, requirePermission("reports")] }, async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    await c.campaigns.get(id, salonScope(req), req.actor!);
    return ok(reply, await c.campaigns.cancel(id));
  });

  app.post("/api/v1/uploads", { preHandler: authenticate }, async (req, reply) => {
    const file = await req.file();
    if (!file) throw errors.validation("Choose a file to upload.");
    const bucket = String(file.fields.bucket && "value" in file.fields.bucket ? file.fields.bucket.value : "profile-images");
    const allowedRoles = UPLOAD_BUCKETS[bucket as UploadBucket];
    if (!allowedRoles) throw errors.validation("Invalid upload bucket");
    const actorRole = req.actor!.role;
    if (!(allowedRoles as readonly string[]).includes(actorRole)) {
      throw errors.forbidden(`Role '${actorRole}' cannot upload to bucket '${bucket}'`);
    }
    const buffer = await file.toBuffer();
    const stored = await c.storage.save(bucket, file.filename, buffer, file.mimetype);
    await c.db("files").insert({
      id: newId(),
      owner_user_id: req.actor!.userId,
      salon_id: salonScope(req),
      bucket: stored.bucket,
      path: stored.path,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      public_url: stored.publicUrl,
    });
    return created(reply, stored);
  });

  app.post("/api/v1/events/ticket", { preHandler: authenticate }, async (req, reply) => {
    return ok(reply, c.auth.issueSseTicket(req.actor!));
  });

  app.get("/api/v1/events/stream", { preHandler: optionalAuth, config: { rateLimit: false } }, async (req, reply) => {
    reply.hijack();
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...(origin
        ? {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Credentials": "true",
          }
        : {}),
    });
    const send = (event: string, payload: unknown) => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    const actor = req.actor;
    const querySalon = (req.query as { salonId?: string } | undefined)?.salonId || null;
    send("ready", { ok: true });
    const ping = setInterval(() => {
      try {
        reply.raw.write(`: ping\n\n`);
      } catch {
        clearInterval(ping);
      }
    }, 25000);
    const catalogMatches = (payload: { salonId?: string | null }) => {
      if (!payload.salonId) return true;
      if (!querySalon) return true;
      return payload.salonId === querySalon;
    };
    const offCatalog = c.events.on("catalog.changed", (p) => {
      if (!catalogMatches(p as { salonId?: string | null })) return;
      send("catalog.changed", p);
    });
    const offs: Array<() => void> = [offCatalog];
    if (actor) {
      offs.push(
        c.events.on("notification.created", (p) => {
          const payload = p as { userId?: string };
          if (payload.userId === actor.userId) send("notification.created", p);
        }),
      );
      if (actor.role === "admin") {
        offs.push(
          c.events.on("admin_notification.created", (p) => {
            const payload = p as { salonId?: string | null };
            if (actor.adminType === "super_admin" || !payload.salonId || payload.salonId === actor.salonId) {
              send("admin_notification.created", p);
            }
          }),
        );
        offs.push(
          c.events.on("support.changed", (p) => {
            const payload = p as { salonId?: string | null };
            if (actor.adminType === "super_admin" || !payload.salonId || payload.salonId === actor.salonId) {
              send("support.changed", p);
            }
          }),
        );
      }
    }
    req.raw.on("close", () => {
      clearInterval(ping);
      offs.forEach((off) => off());
    });
  });
}
