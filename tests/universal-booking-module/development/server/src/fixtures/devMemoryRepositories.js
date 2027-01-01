import { intervalsOverlap } from '../modules/booking/utils/timezone.js';
import { ACTIVE_OCCUPANCY_STATUSES } from '../modules/booking/config/statusMachine.js';
import { evaluateStaffServiceEligibility, normalizeCategorySpecs, normalizeExclusions } from '../modules/booking/services/eligibilityService.js';

/**
 * Isolated Development / Test-Double Repository Adapter.
 * Implements the exact repository contract of mysqlRepositories.js with serialized
 * transaction mutexes simulating MySQL InnoDB row-level FOR UPDATE locking.
 * Used exclusively for automated unit/concurrency tests and sandboxed preview when MySQL is unavailable.
 */
export function createDevMemoryRepositories() {
  const db = {
    settings: [],
    policies: [],
    customFields: [],
    auditLogs: [],
    branches: [],
    holidays: [],
    categories: [],
    services: [],
    serviceResources: [],
    staff: [],
    resources: [],
    blocks: [],
    bookings: [],
    holds: [],
    idempotency: [],
    guestTokens: [],
    recurrenceRules: [],
    recurrenceOccurrences: [],
    packages: [],
    customerPackages: [],
    packageLedger: [],
    groupSessions: [],
    groupParticipants: [],
    waitlist: [],
    coupons: [],
    pricingRules: [],
    payments: [],
    notificationTemplates: [],
    outbox: [],
    calendarConnections: [],
    calendarMappings: [],
    customPresets: [],
    inAppNotifications: [],
    refundRecords: [],
    carts: [],
    cartItems: [],
    ledgerEntries: [],
    duesWaivers: [],
    memberships: [],
    customerMemberships: [],
    rolePermissions: [],
    changeHistory: [],
    favorites: [],
    reviews: [],
    webhookEvents: [],
    integrationEvents: [],
    themes: [],
    themeVersions: [],
    branchSettings: [],
    materialRefs: [],
  };

  let seq = 1;
  const nextId = () => seq++;

  // Async transaction queue mutex simulating InnoDB row locks across concurrent callers
  let txChain = Promise.resolve();
  async function withTransaction(fn) {
    const prev = txChain;
    let release;
    txChain = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const conn = { isMemoryTx: true };
      const res = await fn(conn);
      return res;
    } finally {
      release();
    }
  }

  const hydrateBooking = (b) => ({
    ...b,
    items: (b._items || []).map((i) => ({ ...i })),
    statusHistory: [...(b._history || [])],
  });

  return {
    _db: db,
    withTransaction,

    core: {
      async getSettings(tenantId) {
        const map = {};
        for (const s of db.settings.filter((x) => x.tenant_id === tenantId)) {
          map[s.setting_key] = { value: s.setting_value, isPublic: Boolean(s.is_public) };
        }
        return map;
      },
      async upsertSetting(tenantId, key, value, isPublic = false) {
        const idx = db.settings.findIndex((x) => x.tenant_id === tenantId && x.setting_key === key);
        if (idx >= 0) db.settings[idx] = { tenant_id: tenantId, setting_key: key, setting_value: value, is_public: isPublic };
        else db.settings.push({ tenant_id: tenantId, setting_key: key, setting_value: value, is_public: isPublic });
      },
      async getBranchSettings(tenantId, branchId) {
        const map = {};
        for (const s of db.branchSettings.filter((x) => x.tenant_id === tenantId && Number(x.branch_id) === Number(branchId))) {
          map[s.setting_key] = { value: s.setting_value, isPublic: Boolean(s.is_public) };
        }
        return map;
      },
      async listBranchSettings(tenantId, branchIds = null) {
        const allowed = Array.isArray(branchIds) && branchIds.length ? new Set(branchIds.map(Number)) : null;
        const byBranch = {};
        for (const s of db.branchSettings.filter((x) => x.tenant_id === tenantId && (!allowed || allowed.has(Number(x.branch_id))))) {
          const bid = String(s.branch_id);
          if (!byBranch[bid]) byBranch[bid] = {};
          byBranch[bid][s.setting_key] = { value: s.setting_value, isPublic: Boolean(s.is_public) };
        }
        return byBranch;
      },
      async upsertBranchSetting(tenantId, branchId, key, value, isPublic = true) {
        const idx = db.branchSettings.findIndex(
          (x) => x.tenant_id === tenantId && Number(x.branch_id) === Number(branchId) && x.setting_key === key
        );
        const row = { tenant_id: tenantId, branch_id: Number(branchId), setting_key: key, setting_value: value, is_public: isPublic };
        if (idx >= 0) db.branchSettings[idx] = row;
        else db.branchSettings.push(row);
      },
      async deleteBranchSetting(tenantId, branchId, key) {
        const before = db.branchSettings.length;
        db.branchSettings = db.branchSettings.filter(
          (x) => !(x.tenant_id === tenantId && Number(x.branch_id) === Number(branchId) && x.setting_key === key)
        );
        return db.branchSettings.length < before;
      },
      async listPolicies(tenantId) {
        return db.policies.filter((p) => p.tenant_id === tenantId);
      },
      async resolvePolicy(tenantId, { branchId = null, serviceId = null } = {}) {
        const list = db.policies.filter(
          (p) =>
            p.tenant_id === tenantId &&
            (p.service_id === null || p.service_id === undefined || Number(p.service_id) === Number(serviceId)) &&
            (p.branch_id === null || p.branch_id === undefined || Number(p.branch_id) === Number(branchId))
        );
        list.sort((a, b) => Number(Boolean(b.service_id)) - Number(Boolean(a.service_id)) || Number(Boolean(b.branch_id)) - Number(Boolean(a.branch_id)) || Number(Boolean(b.is_default)) - Number(Boolean(a.is_default)));
        return list[0] || null;
      },
      async savePolicy(tenantId, data) {
        if (data.is_default && !data.branch_id && !data.service_id) {
          for (const p of db.policies) {
            if (p.tenant_id === tenantId && !p.branch_id && !p.service_id) {
              p.is_default = false;
            }
          }
        }
        if (data.id) {
          const idx = db.policies.findIndex((p) => p.id === Number(data.id) && p.tenant_id === tenantId);
          if (idx >= 0) {
            db.policies[idx] = { ...db.policies[idx], ...data, id: Number(data.id) };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.policies.push({
          id,
          tenant_id: tenantId,
          auto_confirm: true,
          min_notice_minutes: 60,
          max_advance_days: 90,
          slot_interval_minutes: 15,
          hold_ttl_seconds: 600,
          allow_reschedule: true,
          reschedule_deadline_hours: 12,
          max_reschedules: 3,
          allow_cancellation: true,
          cancellation_deadline_hours: 24,
          late_cancellation_fee_bps: 0,
          require_cancel_approval: false,
          restore_package_credit_on_cancel: true,
          allow_simultaneous_multi_service: false,
          deposit_bps: 0,
          tax_bps: 0,
          reminder_intervals_json: [24, 1],
          is_default: false,
          ...data,
          id,
          tenant_id: tenantId,
        });
        return id;
      },
      async deletePolicy(tenantId, id) {
        const idx = db.policies.findIndex((p) => p.id === Number(id) && p.tenant_id === tenantId);
        if (idx < 0) return false;
        db.policies.splice(idx, 1);
        return true;
      },
      async listCustomFields(tenantId) {
        return db.customFields.filter((f) => f.tenant_id === tenantId).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
      },
      async upsertCustomField(tenantId, field) {
        const idx = db.customFields.findIndex((f) => f.tenant_id === tenantId && f.field_key === field.field_key);
        if (idx >= 0) db.customFields[idx] = { ...db.customFields[idx], ...field };
        else db.customFields.push({ id: nextId(), tenant_id: tenantId, is_enabled: true, is_required: false, ...field });
      },
      async appendAuditLog(entry) {
        db.auditLogs.unshift({ id: nextId(), created_at: new Date().toISOString(), ...entry });
      },
      async listAuditLogs(tenantId, { limit = 50 } = {}) {
        return db.auditLogs.filter((a) => (a.tenantId || a.tenant_id || 'default') === tenantId).slice(0, limit);
      },
      async listCustomPresets(tenantId) {
        return db.customPresets.filter((p) => p.tenant_id === tenantId).map((p) => ({ ...p, status: p.status || 'active' }));
      },
      async saveCustomPreset(tenantId, preset) {
        const status = ['draft', 'active', 'archived'].includes(preset.status) ? preset.status : 'active';
        const idx = db.customPresets.findIndex((p) => p.tenant_id === tenantId && p.preset_key === preset.presetKey);
        const rec = {
          id: idx >= 0 ? db.customPresets[idx].id : nextId(),
          tenant_id: tenantId,
          preset_key: preset.presetKey,
          name: preset.name,
          description: preset.description || '',
          is_custom: true,
          status,
          config_json: preset.config || preset,
          created_by: preset.createdBy || null,
        };
        if (idx >= 0) db.customPresets[idx] = rec;
        else db.customPresets.push(rec);
        return { presetKey: preset.presetKey, status };
      },
      async archiveCustomPreset(tenantId, presetKey) {
        const rec = db.customPresets.find((p) => p.tenant_id === tenantId && p.preset_key === String(presetKey));
        if (!rec) return false;
        rec.status = 'archived';
        return true;
      },
      async getThemes(tenantId) {
        return db.themes
          .filter((t) => t.tenant_id === tenantId)
          .sort((a, b) => Number(a.branch_id == null) < Number(b.branch_id == null) ? 1 : -1)
          .map((t) => ({
            ...t,
            versions: db.themeVersions
              .filter((v) => v.theme_id === t.id)
              .sort((a, b) => b.version - a.version),
          }));
      },
      async deleteTheme(tenantId, { scope = 'global', branchId = null } = {}) {
        const bId = branchId != null ? Number(branchId) : null;
        const theme = db.themes.find((t) => t.tenant_id === tenantId && t.scope === scope && (t.branch_id ?? null) === bId);
        if (!theme) return false;
        db.themeVersions = db.themeVersions.filter((v) => v.theme_id !== theme.id);
        db.themes = db.themes.filter((t) => t.id !== theme.id);
        return true;
      },
      async saveThemeVersion(tenantId, { scope = 'global', branchId = null, name, tokens, updatedBy = null, note = null }) {
        const bId = branchId != null ? Number(branchId) : null;
        let theme = db.themes.find(
          (t) => t.tenant_id === tenantId && t.scope === scope && (t.branch_id ?? null) === bId
        );
        const now = new Date().toISOString();
        if (theme) {
          theme.version = Number(theme.version || 0) + 1;
          theme.name = String(name || theme.name).slice(0, 120);
          theme.tokens_json = tokens;
          theme.is_active = 1;
          theme.updated_by = updatedBy;
          theme.updated_at = now;
        } else {
          theme = {
            id: nextId(),
            tenant_id: tenantId,
            branch_id: bId,
            scope,
            name: String(name || 'Custom Theme').slice(0, 120),
            tokens_json: tokens,
            is_active: 1,
            version: 1,
            updated_by: updatedBy,
            created_at: now,
            updated_at: now,
          };
          db.themes.push(theme);
        }
        db.themeVersions.push({
          id: nextId(),
          theme_id: theme.id,
          tenant_id: tenantId,
          version: theme.version,
          name: theme.name,
          tokens_json: tokens,
          saved_by: updatedBy,
          note: note ? String(note).slice(0, 240) : null,
          created_at: now,
        });
        return { id: theme.id, version: theme.version, scope, branch_id: bId };
      },
      async rollbackThemeVersion(tenantId, themeId, version, updatedBy = null) {
        const ver = db.themeVersions.find(
          (v) => Number(v.theme_id) === Number(themeId) && v.tenant_id === tenantId && Number(v.version) === Number(version)
        );
        if (!ver) return null;
        const theme = db.themes.find((t) => Number(t.id) === Number(themeId) && t.tenant_id === tenantId);
        if (!theme) return null;
        const now = new Date().toISOString();
        theme.version = Number(theme.version || 0) + 1;
        theme.name = ver.name;
        theme.tokens_json = JSON.parse(JSON.stringify(ver.tokens_json));
        theme.updated_by = updatedBy;
        theme.updated_at = now;
        db.themeVersions.push({
          id: nextId(),
          theme_id: theme.id,
          tenant_id: tenantId,
          version: theme.version,
          name: theme.name,
          tokens_json: JSON.parse(JSON.stringify(ver.tokens_json)),
          saved_by: updatedBy,
          note: `Rolled back to v${version}`,
          created_at: now,
        });
        return { id: theme.id, version: theme.version, tokens: theme.tokens_json };
      },
      async getMaterialRefByKey(tenantId, idempotencyKey) {
        return db.materialRefs.find((r) => r.tenant_id === tenantId && r.idempotency_key === String(idempotencyKey)) || null;
      },
      async listMaterialRefsByBookingItem(tenantId, bookingItemId) {
        return db.materialRefs
          .filter((r) => r.tenant_id === tenantId && Number(r.booking_item_id) === Number(bookingItemId))
          .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      },
      async upsertMaterialRef(tenantId, data) {
        const now = new Date().toISOString();
        let rec = db.materialRefs.find((r) => r.tenant_id === tenantId && r.idempotency_key === String(data.idempotency_key));
        if (rec) {
          if (data.external_reservation_id) rec.external_reservation_id = data.external_reservation_id;
          if (data.external_consumption_id) rec.external_consumption_id = data.external_consumption_id;
          rec.status = data.status || rec.status;
          rec.materials_json = data.materials_json || rec.materials_json;
          rec.last_error = data.last_error ? String(data.last_error).slice(0, 400) : null;
          rec.updated_at = now;
          return rec;
        }
        rec = {
          id: nextId(),
          tenant_id: tenantId,
          booking_item_id: Number(data.booking_item_id),
          idempotency_key: String(data.idempotency_key),
          external_reservation_id: data.external_reservation_id ?? null,
          external_consumption_id: data.external_consumption_id ?? null,
          status: data.status || 'pending',
          materials_json: data.materials_json || [],
          last_error: data.last_error ? String(data.last_error).slice(0, 400) : null,
          created_at: now,
          updated_at: now,
        };
        db.materialRefs.push(rec);
        return rec;
      },
      async createInAppNotification(entry) {
        const rec = {
          id: nextId(),
          tenant_id: entry.tenantId || 'default',
          recipient_user_id: String(entry.recipientUserId),
          recipient_role: entry.recipientRole || 'customer',
          booking_id: entry.bookingId ?? null,
          title: String(entry.title).slice(0, 180),
          message: String(entry.message).slice(0, 600),
          event_type: String(entry.eventType || 'booking.event').slice(0, 80),
          is_read: 0,
          read_at: null,
          created_at: new Date().toISOString(),
        };
        db.inAppNotifications.unshift(rec);
        return rec;
      },
      async listInAppNotifications(tenantId, recipientUserId, { unreadOnly = false, limit = 30 } = {}) {
        return db.inAppNotifications
          .filter(
            (n) =>
              n.tenant_id === tenantId &&
              String(n.recipient_user_id) === String(recipientUserId) &&
              (!unreadOnly || !n.is_read)
          )
          .slice(0, Number(limit));
      },
      async markNotificationRead(tenantId, recipientUserId, notificationId) {
        const n = db.inAppNotifications.find(
          (x) =>
            Number(x.id) === Number(notificationId) &&
            x.tenant_id === tenantId &&
            String(x.recipient_user_id) === String(recipientUserId)
        );
        if (n) {
          n.is_read = 1;
          n.read_at = new Date().toISOString();
        }
      },
    },

    branch: {
      async listBranches(tenantId, { activeOnly = false } = {}) {
        return db.branches.filter((b) => b.tenant_id === tenantId && (!activeOnly || b.is_active));
      },
      async getBranchById(tenantId, branchId) {
        return db.branches.find((b) => b.tenant_id === tenantId && Number(b.id) === Number(branchId)) || null;
      },
      async saveBranch(tenantId, data) {
        if (data.id) {
          const idx = db.branches.findIndex((b) => Number(b.id) === Number(data.id) && b.tenant_id === tenantId);
          if (idx >= 0) {
            db.branches[idx] = { ...db.branches[idx], ...data };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.branches.push({
          id,
          tenant_id: tenantId,
          timezone: 'UTC',
          currency: 'USD',
          is_active: true,
          operatingHours: [],
          ...data,
        });
        return id;
      },
      async listHolidays(tenantId, { branchId = null, fromDate = null, toDate = null } = {}) {
        return db.holidays.filter(
          (h) =>
            h.tenant_id === tenantId &&
            (!branchId || !h.branch_id || Number(h.branch_id) === Number(branchId)) &&
            (!fromDate || h.holiday_date >= fromDate) &&
            (!toDate || h.holiday_date <= toDate)
        );
      },
      async saveHoliday(tenantId, data) {
        const id = nextId();
        db.holidays.push({ id, tenant_id: tenantId, is_closed: true, ...data });
        return id;
      },
      async deleteHoliday(tenantId, holidayId) {
        db.holidays = db.holidays.filter((h) => !(Number(h.id) === Number(holidayId) && h.tenant_id === tenantId));
      },
    },

    catalog: {
      async listCategories(tenantId, { activeOnly = false, presetKey = null } = {}) {
        return db.categories.filter((c) => {
          if (c.tenant_id !== tenantId) return false;
          if (c.status === 'archived') return false;
          if (activeOnly && (c.is_active === false || c.status === 'inactive')) return false;
          if (presetKey && presetKey !== 'all') {
            if (presetKey === 'multi-domain') return !c.preset_key || c.preset_key === 'multi-domain';
            return c.preset_key === presetKey;
          }
          return true;
        });
      },
      async saveCategory(tenantId, data) {
        const slug =
          data.slug ||
          String(data.name || 'category')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');
        const status = data.status || (data.is_active === false ? 'inactive' : 'active');
        const is_active = status === 'active' && data.is_active !== false;
        if (data.id) {
          const idx = db.categories.findIndex((c) => Number(c.id) === Number(data.id));
          if (idx >= 0) {
            db.categories[idx] = { ...db.categories[idx], ...data, slug, status, is_active };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.categories.push({
          id,
          tenant_id: tenantId,
          preset_key: data.preset_key ?? null,
          parent_id: data.parent_id ?? null,
          image_url: data.image_url ?? null,
          icon: data.icon ?? null,
          sort_order: 0,
          ...data,
          slug,
          status,
          is_active,
        });
        return id;
      },
      async deleteCategory(tenantId, categoryId, { reassignToCategoryId = null } = {}) {
        const activeSvcs = db.services.filter(
          (s) => s.tenant_id === tenantId && Number(s.category_id) === Number(categoryId) && s.status !== 'archived'
        );
        if (activeSvcs.length > 0) {
          if (!reassignToCategoryId) {
            return { blocked: true, activeServiceCount: activeSvcs.length };
          }
          for (const s of activeSvcs) s.category_id = Number(reassignToCategoryId);
        }
        const cat = db.categories.find((c) => Number(c.id) === Number(categoryId) && c.tenant_id === tenantId);
        if (cat) {
          cat.is_active = false;
          cat.status = 'archived';
        }
        return { blocked: false, archived: true, reassignedCount: activeSvcs.length };
      },
      async listServices(tenantId, { branchId = null, categoryId = null, includeInactive = false, presetKey = null } = {}) {
        return db.services
          .filter((s) => {
            if (s.tenant_id !== tenantId) return false;
            if (!includeInactive && s.status !== 'active') return false;
            if (includeInactive && s.status === 'archived') return false;
            if (categoryId && Number(s.category_id) !== Number(categoryId)) return false;
            if (presetKey && presetKey !== 'all') {
              if (presetKey === 'multi-domain') {
                if (s.preset_key && s.preset_key !== 'multi-domain') return false;
              } else if (s.preset_key !== presetKey) {
                return false;
              }
            }
            if (branchId && !includeInactive && Array.isArray(s.branchAvailability) && s.branchAvailability.length > 0) {
              const m = s.branchAvailability.find((b) => Number(b.branch_id) === Number(branchId));
              if (!m || !m.is_active) return false;
            }
            return true;
          })
          .map((s) => {
            const cat = db.categories.find((c) => Number(c.id) === Number(s.category_id));
            const m = branchId ? (s.branchAvailability || []).find((b) => Number(b.branch_id) === Number(branchId)) : null;
            return {
              ...s,
              category_name: cat?.name || null,
              effective_price_minor: m?.override_price_minor ?? s.price_minor,
            };
          });
      },
      async getServiceById(tenantId, serviceId) {
        const s = db.services.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(serviceId));
        if (!s) return null;
        const cat = db.categories.find((c) => Number(c.id) === Number(s.category_id));
        return { ...s, category_name: cat?.name || null };
      },
      async saveService(tenantId, data) {
        if (data.id) {
          const idx = db.services.findIndex((s) => Number(s.id) === Number(data.id) && s.tenant_id === tenantId);
          if (idx < 0) {
            const err = new Error(`Service #${data.id} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          const addons = Array.isArray(data.addons)
            ? data.addons.map((a) => ({ id: a.id || nextId(), is_active: true, ...a }))
            : db.services[idx].addons;
          db.services[idx] = { ...db.services[idx], ...data, id: Number(data.id), addons };
          return Number(data.id);
        }
        const id = nextId();
        const addons = (data.addons || []).map((a) => ({ id: nextId(), is_active: true, ...a }));
        db.services.push({
          id,
          tenant_id: tenantId,
          preset_key: data.preset_key ?? null,
          booking_mode: 'appointment',
          reservation_unit: 'appointment',
          delivery_type: 'physical',
          pricing_type: 'fixed',
          price_minor: 0,
          currency: 'USD',
          duration_minutes: 60,
          prep_minutes: 0,
          cleanup_minutes: 0,
          buffer_before_minutes: 0,
          buffer_after_minutes: 0,
          min_capacity: 1,
          max_capacity: 1,
          requires_staff: true,
          requires_resource: false,
          status: 'active',
          branchAvailability: [],
          variants: [],
          ...data,
          id,
          tenant_id: tenantId,
          addons,
        });
        return id;
      },
      async archiveService(tenantId, serviceId) {
        const s = db.services.find((x) => Number(x.id) === Number(serviceId) && x.tenant_id === tenantId);
        if (s) s.status = 'archived';
      },
    },

    staff: {
      async listStaff(tenantId, { branchId = null, serviceId = null, serviceCategoryId = null, activeOnly = true, presetKey = null, customerVisibleOnly = false } = {}) {
        const targetService = serviceId
          ? db.services.find((sv) => Number(sv.id) === Number(serviceId)) || { id: Number(serviceId), category_id: serviceCategoryId, status: 'active' }
          : null;
        return db.staff
          .map((st) => {
            const catSpecs = normalizeCategorySpecs(st.categorySpecializations);
            const excls = normalizeExclusions(
              Array.isArray(st.exclusions) && st.exclusions.length > 0
                ? st.exclusions
                : st.excludedServiceIds || st.exclusions || []
            );
            return {
              ...st,
              customer_visible: st.customer_visible !== undefined ? Boolean(st.customer_visible) : true,
              experience_years: st.experience_years ?? null,
              branchIds: (st.branchIds || []).map(Number),
              categorySpecializations: catSpecs,
              exclusions: excls,
              excludedServiceIds: excls.map((e) => Number(e.service_id)),
            };
          })
          .filter((st) => {
            if (st.tenant_id !== tenantId) return false;
            if (activeOnly && !st.is_active) return false;
            if (customerVisibleOnly && st.customer_visible === false) return false;
            if (presetKey && presetKey !== 'all') {
              if (presetKey === 'multi-domain') {
                if (st.preset_key && st.preset_key !== 'multi-domain') return false;
              } else if (st.preset_key !== presetKey) {
                return false;
              }
            }
            if (targetService) {
              return evaluateStaffServiceEligibility(st, targetService, { branchId }).eligible;
            }
            if (branchId != null) {
              if (!st.branchIds.length || !st.branchIds.includes(Number(branchId))) return false;
            }
            return true;
          });
      },
      async getStaffByExternalUser(tenantId, externalUserId) {
        return db.staff.find((st) => st.tenant_id === tenantId && st.external_user_id === externalUserId) || null;
      },
      async saveStaff(tenantId, data) {
        const normalizedSpecs = Array.isArray(data.categorySpecializations)
          ? normalizeCategorySpecs(data.categorySpecializations).map((sp) => ({
              ...sp,
              assigned_at: sp.assigned_at || new Date().toISOString(),
            }))
          : undefined;
        const normalizedExcls = Array.isArray(data.exclusions) || Array.isArray(data.excludedServiceIds)
          ? normalizeExclusions(
              Array.isArray(data.exclusions) && data.exclusions.length > 0
                ? data.exclusions
                : Array.isArray(data.excludedServiceIds) && data.excludedServiceIds.length > 0
                ? data.excludedServiceIds
                : data.exclusions ?? data.excludedServiceIds
            )
          : undefined;
        const normalizedBranches = Array.isArray(data.branchIds)
          ? [...new Set(data.branchIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
          : undefined;
        if (data.id) {
          const idx = db.staff.findIndex((s) => Number(s.id) === Number(data.id) && s.tenant_id === tenantId);
          if (idx < 0) {
            const err = new Error(`Professional #${data.id} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          const prev = db.staff[idx];
          db.staff[idx] = {
            ...prev,
            ...data,
            id: Number(data.id),
            external_user_id: data.external_user_id !== undefined ? data.external_user_id : prev.external_user_id,
            branchIds: normalizedBranches !== undefined ? normalizedBranches : prev.branchIds || [],
            categorySpecializations: normalizedSpecs !== undefined ? normalizedSpecs : prev.categorySpecializations || [],
            exclusions: normalizedExcls !== undefined ? normalizedExcls : prev.exclusions || [],
            excludedServiceIds: normalizedExcls !== undefined ? normalizedExcls.map((e) => e.service_id) : prev.excludedServiceIds || [],
            customer_visible: data.customer_visible !== undefined ? Boolean(data.customer_visible) : prev.customer_visible ?? true,
            experience_years: data.experience_years !== undefined ? (data.experience_years === '' || data.experience_years == null ? null : Math.max(0, Math.round(Number(data.experience_years)))) : prev.experience_years ?? null,
          };
          return Number(data.id);
        }
        const id = nextId();
        db.staff.push({
          id,
          tenant_id: tenantId,
          skills_json: [],
          services: [],
          shifts: [],
          breaks: [],
          timeOff: [],
          is_active: true,
          ...data,
          id,
          tenant_id: tenantId,
          branchIds: normalizedBranches || [],
          categorySpecializations: normalizedSpecs || [],
          exclusions: normalizedExcls || [],
          excludedServiceIds: normalizedExcls ? normalizedExcls.map((e) => e.service_id) : [],
          customer_visible: data.customer_visible !== undefined ? Boolean(data.customer_visible) : true,
          experience_years: data.experience_years !== undefined && data.experience_years !== '' && data.experience_years != null ? Math.max(0, Math.round(Number(data.experience_years))) : null,
        });
        return id;
      },
      async addTimeOff(staffId, data) {
        const st = db.staff.find((s) => Number(s.id) === Number(staffId));
        const id = nextId();
        if (st) st.timeOff.push({ id, staff_id: staffId, status: 'approved', ...data });
        return id;
      },
    },

    resource: {
      async listResources(tenantId, { branchId = null, serviceId = null, activeOnly = true, presetKey = null } = {}) {
        let list = db.resources.filter((r) => {
          if (r.tenant_id !== tenantId) return false;
          if (branchId && Number(r.branch_id) !== Number(branchId)) return false;
          if (activeOnly && r.status !== 'active') return false;
          if (presetKey && presetKey !== 'all') {
            if (presetKey === 'multi-domain') {
              if (r.preset_key && r.preset_key !== 'multi-domain') return false;
            } else if (r.preset_key !== presetKey) {
              return false;
            }
          }
          return true;
        });
        if (serviceId) {
          const links = db.serviceResources.filter((sr) => Number(sr.service_id) === Number(serviceId));
          if (links.length) {
            const allowed = new Set(links.map((l) => Number(l.resource_id)));
            list = list.filter((r) => allowed.has(Number(r.id)));
          }
        }
        return list;
      },
      async saveResource(tenantId, data) {
        if (data.id) {
          const idx = db.resources.findIndex((r) => Number(r.id) === Number(data.id) && r.tenant_id === tenantId);
          if (idx < 0) {
            const err = new Error(`Resource #${data.id} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          db.resources[idx] = { ...db.resources[idx], ...data, id: Number(data.id) };
          return Number(data.id);
        }
        const id = nextId();
        db.resources.push({ id, tenant_id: tenantId, sharing_mode: 'exclusive', capacity: 1, status: 'active', ...data });
        return id;
      },
      async linkServiceResources(serviceId, resourceLinks = []) {
        db.serviceResources = db.serviceResources.filter((sr) => Number(sr.service_id) !== Number(serviceId));
        for (const l of resourceLinks) {
          db.serviceResources.push({ service_id: serviceId, resource_id: l.resource_id, is_required: l.is_required !== false, quantity_required: l.quantity_required || 1 });
        }
      },
      async listBlocks(tenantId, { branchId = null, branchIds = null, startAt = null, endAt = null } = {}) {
        if (Array.isArray(branchIds) && branchIds.length === 0) return [];
        const allowedSet = Array.isArray(branchIds) ? new Set(branchIds.map(Number)) : null;
        return db.blocks.filter(
          (b) =>
            b.tenant_id === tenantId &&
            (!branchId || Number(b.branch_id) === Number(branchId)) &&
            (!allowedSet || allowedSet.has(Number(b.branch_id))) &&
            (!startAt || !endAt || intervalsOverlap(startAt, endAt, b.start_at, b.end_at))
        );
      },
      async createBlock(tenantId, data) {
        const id = nextId();
        db.blocks.push({ id, tenant_id: tenantId, ...data });
        return id;
      },
      async updateBlock(tenantId, blockId, data) {
        const idx = db.blocks.findIndex((b) => Number(b.id) === Number(blockId) && b.tenant_id === tenantId);
        if (idx >= 0) {
          db.blocks[idx] = { ...db.blocks[idx], ...data, id: Number(blockId), tenant_id: tenantId };
        }
      },
      async deleteBlock(tenantId, blockId) {
        db.blocks = db.blocks.filter((b) => !(Number(b.id) === Number(blockId) && b.tenant_id === tenantId));
      },
    },

    booking: {
      async lockInventoryForTransaction() {
        // Serialized by withTransaction mutex
      },
      async findOverlappingItems({ tenantId, branchId = null, startAt, endAt, excludeBookingId = null, excludeItemId = null }) {
        const results = [];
        for (const b of db.bookings) {
          if (b.tenant_id !== tenantId) continue;
          if (branchId && Number(b.branch_id) !== Number(branchId)) continue;
          if (excludeBookingId && Number(b.id) === Number(excludeBookingId)) continue;
          if (!ACTIVE_OCCUPANCY_STATUSES.includes(b.status)) continue;
          for (const item of b._items || []) {
            if (excludeItemId && Number(item.id) === Number(excludeItemId)) continue;
            if (item.status === 'cancelled' || item.status === 'no_show') continue;
            if (intervalsOverlap(startAt, endAt, item.occupied_start_at, item.occupied_end_at)) {
              results.push({ ...item, branch_id: b.branch_id, external_customer_id: b.external_customer_id, booking_status: b.status });
            }
          }
        }
        return results;
      },
      async findActiveHolds({ tenantId, branchId = null, startAt, endAt, excludeHoldToken = null }) {
        const now = Date.now();
        return db.holds.filter(
          (h) =>
            h.tenant_id === tenantId &&
            h.status === 'active' &&
            new Date(h.expires_at).getTime() > now &&
            (!branchId || Number(h.branch_id) === Number(branchId)) &&
            (!excludeHoldToken || h.hold_token !== excludeHoldToken) &&
            intervalsOverlap(startAt, endAt, h.occupied_start_at, h.occupied_end_at)
        );
      },
      async listActiveHolds({ tenantId, branchId = null, branchIds = null, now = new Date(), limit = 200 }) {
        const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
        if (Array.isArray(branchIds) && branchIds.length === 0) return [];
        const allowedSet = Array.isArray(branchIds)
          ? new Set(branchIds.map(Number).filter(Boolean))
          : null;
        if (allowedSet && allowedSet.size === 0) return [];
        const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
        return db.holds
          .filter((h) => {
            if (h.tenant_id !== tenantId || h.status !== 'active') return false;
            const hBr = Number(h.branch_id || 0);
            if (branchId && hBr !== Number(branchId)) return false;
            if (allowedSet && !allowedSet.has(hBr)) return false;
            return new Date(h.expires_at).getTime() > nowMs;
          })
          .sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime())
          .slice(0, safeLimit);
      },
      async findOverlappingOvernightBookings({ tenantId, branchId, checkinDate, checkoutDate, excludeBookingId = null }) {
        return db.bookings
          .filter(
            (b) =>
              b.tenant_id === tenantId &&
              Number(b.branch_id) === Number(branchId) &&
              (!excludeBookingId || Number(b.id) !== Number(excludeBookingId)) &&
              ACTIVE_OCCUPANCY_STATUSES.includes(b.status) &&
              b.checkin_date &&
              b.checkout_date &&
              b.checkin_date < checkoutDate &&
              b.checkout_date > checkinDate
          )
          .map(hydrateBooking);
      },
      async createHold(data) {
        const id = nextId();
        const hold = { id, status: 'active', created_at: new Date(), ...data };
        db.holds.push(hold);
        return hold;
      },
      async getHoldByToken(tenantId, holdToken) {
        return db.holds.find((h) => h.tenant_id === tenantId && h.hold_token === holdToken) || null;
      },
      async updateHoldStatus(holdId, status) {
        const h = db.holds.find((x) => Number(x.id) === Number(holdId));
        if (h) h.status = status;
      },
      async expireStaleHolds(now = new Date()) {
        let count = 0;
        for (const h of db.holds) {
          if (h.status === 'active' && new Date(h.expires_at).getTime() <= now.getTime()) {
            h.status = 'expired';
            count += 1;
          }
        }
        return count;
      },
      async createBooking(booking, items) {
        const bookingId = nextId();
        const createdItems = items.map((it) => {
          const itemId = nextId();
          return {
            ...it,
            id: itemId,
            booking_id: bookingId,
            resources: (it.resources || []).map((r) => ({
              id: nextId(),
              booking_item_id: itemId,
              resource_id: r.resource_id,
              quantity: r.quantity || 1,
              occupied_start_at: it.occupied_start_at,
              occupied_end_at: it.occupied_end_at,
            })),
          };
        });
        const rec = {
          ...booking,
          id: bookingId,
          reschedule_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          _items: createdItems,
          _history: [
            {
              id: nextId(),
              booking_id: bookingId,
              from_status: null,
              to_status: booking.status,
              actor_user_id: booking.created_by,
              actor_role: booking.actor_role || 'customer',
              reason: 'Booking created',
              created_at: new Date().toISOString(),
            },
          ],
        };
        db.bookings.push(rec);
        return hydrateBooking(rec);
      },
      async getBookingById(tenantId, bookingId) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(bookingId));
        return b ? hydrateBooking(b) : null;
      },
      async getBookingByReference(tenantId, referenceCode) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && x.reference_code === referenceCode);
        return b ? hydrateBooking(b) : null;
      },
      async listBookings(tenantId, filters = {}) {
        const filtered = db.bookings
          .filter((b) => {
            if (b.tenant_id !== tenantId) return false;
            if (filters.branchId && Number(b.branch_id) !== Number(filters.branchId)) return false;
            if (Array.isArray(filters.branchIds) && !filters.branchIds.map(Number).includes(Number(b.branch_id))) return false;
            if (filters.externalCustomerId && b.external_customer_id !== filters.externalCustomerId) return false;
            if (filters.status && b.status !== filters.status) return false;
            if (filters.bookingSource) {
              if (filters.bookingSource === 'manual') {
                if (!['admin_manual', 'receptionist', 'staff_created'].includes(b.booking_source)) return false;
              } else if (b.booking_source !== filters.bookingSource) {
                return false;
              }
            }
            if (filters.paymentStatus && b.payment_status !== filters.paymentStatus) return false;
            if (filters.fromDate && new Date(b.end_at) < new Date(filters.fromDate)) return false;
            if (filters.toDate && new Date(b.start_at) > new Date(filters.toDate)) return false;
            if (filters.staffId && !(b._items || []).some((i) => Number(i.staff_id) === Number(filters.staffId))) return false;
            if (
              filters.resourceId &&
              !(b._items || []).some((i) => (i.resources || []).some((r) => Number(r.resource_id) === Number(filters.resourceId)))
            ) {
              return false;
            }
            if (filters.presetKey && filters.presetKey !== 'all') {
              const targetPreset = String(filters.presetKey).trim();
              let resolved = b.preset_key ? String(b.preset_key).trim() : null;
              if (!resolved && b.pricing_snapshot_json && typeof b.pricing_snapshot_json === 'object') {
                const snapKey = b.pricing_snapshot_json.presetKey || b.pricing_snapshot_json.preset_key;
                if (snapKey && String(snapKey).trim()) resolved = String(snapKey).trim();
              }
              if (!resolved) {
                for (const it of b._items || []) {
                  const svc = db.services.find((sv) => Number(sv.id) === Number(it.service_id));
                  if (svc?.preset_key) {
                    resolved = String(svc.preset_key).trim();
                    break;
                  }
                }
              }
              if (targetPreset === 'legacy' || targetPreset === 'legacy_unassigned') {
                if (resolved !== null) return false;
              } else if (targetPreset === 'multi-domain') {
                if (resolved !== null && resolved !== 'multi-domain') return false;
              } else if (resolved === null) {
                if (!filters.includeLegacy) return false;
              } else if (resolved !== targetPreset) {
                return false;
              }
            }
            if (filters.search) {
              const s = filters.search.toLowerCase();
              const hay = `${b.reference_code} ${b.customer_email} ${b.customer_first_name} ${b.customer_last_name || ''} ${b.customer_phone || ''}`.toLowerCase();
              if (!hay.includes(s)) return false;
            }
            return true;
          })
          .sort((a, b) => new Date(b.start_at) - new Date(a.start_at));
        const page = Math.max(1, Number(filters.page || 1));
        const limit = Math.min(100, Math.max(1, Number(filters.limit || 20)));
        const slice = filtered.slice((page - 1) * limit, page * limit).map(hydrateBooking);
        return { items: slice, total: filtered.length, page, limit };
      },
      async updateBookingStatus(tenantId, bookingId, { fromStatus, toStatus, actorUserId, actorRole, reason, cancelledAt, cancellationReason }) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(bookingId));
        if (!b) return;
        b.status = toStatus;
        b.updated_at = new Date().toISOString();
        if (cancelledAt) b.cancelled_at = cancelledAt;
        if (cancellationReason) b.cancellation_reason = cancellationReason;
        if (fromStatus === 'pending_approval' && toStatus === 'confirmed') {
          b.approved_by = actorUserId;
          b.approved_at = new Date().toISOString();
        }
        if (toStatus === 'rejected' && reason) {
          b.rejected_reason = reason;
        }
        if (['cancelled', 'rejected', 'no_show', 'completed'].includes(toStatus)) {
          const itemStatus = toStatus === 'rejected' ? 'cancelled' : toStatus;
          for (const it of b._items || []) {
            if (it.status !== 'cancelled') it.status = itemStatus;
          }
        }
        b._history.push({
          id: nextId(),
          booking_id: b.id,
          from_status: fromStatus,
          to_status: toStatus,
          actor_user_id: actorUserId,
          actor_role: actorRole,
          reason,
          created_at: new Date().toISOString(),
        });
      },
      async updateBookingPaymentStatus(tenantId, bookingId, { paymentStatus, paidMinor, refundedMinor = null }) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(bookingId));
        if (b) {
          b.payment_status = paymentStatus;
          b.paid_minor = Number(paidMinor || 0);
          if (refundedMinor !== null && refundedMinor !== undefined) {
            b.refunded_minor = Number(refundedMinor || 0);
          }
        }
      },
      async updateBookingItemSchedule(bookingItemId, { staffId, startAt, endAt, occupiedStartAt, occupiedEndAt, resourceIds = null }) {
        for (const b of db.bookings) {
          const it = (b._items || []).find((i) => Number(i.id) === Number(bookingItemId));
          if (it) {
            it.staff_id = staffId ?? null;
            it.start_at = startAt;
            it.end_at = endAt;
            it.occupied_start_at = occupiedStartAt;
            it.occupied_end_at = occupiedEndAt;
            if (Array.isArray(resourceIds)) {
              it.resources = resourceIds.map((rid) => ({
                id: nextId(),
                booking_item_id: it.id,
                resource_id: rid,
                quantity: 1,
                occupied_start_at: occupiedStartAt,
                occupied_end_at: occupiedEndAt,
              }));
            }
            break;
          }
        }
      },
      async syncBookingWindowFromItems(tenantId, bookingId, { incrementReschedule = false } = {}) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(bookingId));
        if (!b) return;
        const active = (b._items || []).filter((i) => i.status !== 'cancelled');
        if (!active.length) return;
        b.start_at = active.reduce((m, i) => (new Date(i.start_at) < new Date(m) ? i.start_at : m), active[0].start_at);
        b.end_at = active.reduce((m, i) => (new Date(i.end_at) > new Date(m) ? i.end_at : m), active[0].end_at);
        if (incrementReschedule) b.reschedule_count = (b.reschedule_count || 0) + 1;
      },
      async updateItemStatusAndNotes(bookingId, itemId, { status, staffNotes }) {
        const b = db.bookings.find((x) => Number(x.id) === Number(bookingId));
        const it = b?._items?.find((i) => Number(i.id) === Number(itemId));
        if (it) {
          if (status) it.status = status;
          if (staffNotes !== undefined) it.staff_notes = staffNotes;
        }
      },
      async updateItemAllocation(bookingId, itemId, patch) {
        const b = db.bookings.find((x) => Number(x.id) === Number(bookingId));
        const it = b?._items?.find((i) => Number(i.id) === Number(itemId));
        if (it) {
          if (patch.paymentAllocationMinor !== undefined) it.payment_allocation_minor = Number(patch.paymentAllocationMinor);
          if (patch.paidAllocationMinor !== undefined) it.paid_allocation_minor = Number(patch.paidAllocationMinor);
          if (patch.refundAllocationMinor !== undefined) it.refund_allocation_minor = Number(patch.refundAllocationMinor);
          if (patch.incrementReschedule) it.reschedule_count = (it.reschedule_count || 0) + 1;
        }
      },
      async updateBookingFinancials(tenantId, bookingId, patch) {
        const b = db.bookings.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(bookingId));
        if (!b) return;
        if (patch.subtotalMinor !== undefined) b.subtotal_minor = Number(patch.subtotalMinor);
        if (patch.discountMinor !== undefined) b.discount_minor = Number(patch.discountMinor);
        if (patch.taxMinor !== undefined) b.tax_minor = Number(patch.taxMinor);
        if (patch.feeMinor !== undefined) b.fee_minor = Number(patch.feeMinor);
        if (patch.tipMinor !== undefined) b.tip_minor = Number(patch.tipMinor);
        if (patch.totalMinor !== undefined) b.total_minor = Number(patch.totalMinor);
        if (patch.paidMinor !== undefined) b.paid_minor = Number(patch.paidMinor);
        if (patch.outstandingDueMinor !== undefined) b.outstanding_due_minor = Number(patch.outstandingDueMinor);
        if (patch.cancellationFeeMinor !== undefined) b.cancellation_fee_minor = Number(patch.cancellationFeeMinor);
        if (patch.waivedFeeMinor !== undefined) b.waived_fee_minor = Number(patch.waivedFeeMinor);
        if (patch.refundedMinor !== undefined) b.refunded_minor = Number(patch.refundedMinor);
        if (patch.refundStatus !== undefined) b.refund_status = patch.refundStatus;
        if (patch.queueStatus !== undefined) b.queue_status = patch.queueStatus;
        if (patch.paymentStatus !== undefined) b.payment_status = patch.paymentStatus;
        if (patch.status !== undefined) b.status = patch.status;
        b.updated_at = new Date().toISOString();
      },
      async getIdempotencyRecord(tenantId, scope, key) {
        return db.idempotency.find((r) => r.tenant_id === tenantId && r.scope === scope && r.idempotency_key === key) || null;
      },
      async saveIdempotencyRecord(tenantId, scope, key, requestHash, responseStatus, responseJson) {
        db.idempotency.push({ tenant_id: tenantId, scope, idempotency_key: key, request_hash: requestHash, response_status: responseStatus, response_json: responseJson });
      },
      async saveGuestVerificationToken({ bookingId, email, tokenHash, expiresAt }) {
        db.guestTokens.push({ id: nextId(), booking_id: bookingId, email, token_hash: tokenHash, expires_at: expiresAt });
      },
      async findValidGuestToken(tokenHash) {
        return db.guestTokens.find((t) => t.token_hash === tokenHash && new Date(t.expires_at).getTime() > Date.now()) || null;
      },
    },

    recurring: {
      async createRule(data) {
        const id = nextId();
        db.recurrenceRules.push({ id, status: 'active', created_at: new Date().toISOString(), ...data });
        return id;
      },
      async addOccurrence(data) {
        db.recurrenceOccurrences.push({ id: nextId(), ...data });
      },
      async listByCustomer(tenantId, customerId) {
        return db.recurrenceRules
          .filter((r) => r.tenant_id === tenantId && r.external_customer_id === customerId)
          .map((r) => ({
            ...r,
            occurrences: db.recurrenceOccurrences.filter((o) => o.recurrence_rule_id === r.id),
          }));
      },
      async getRuleWithOccurrences(tenantId, ruleId) {
        const r = db.recurrenceRules.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(ruleId));
        if (!r) return null;
        return { ...r, occurrences: db.recurrenceOccurrences.filter((o) => o.recurrence_rule_id === r.id) };
      },
      async updateOccurrenceStatus(occurrenceId, status) {
        const o = db.recurrenceOccurrences.find((x) => Number(x.id) === Number(occurrenceId));
        if (o) o.status = status;
      },
      async updateRuleStatus(ruleId, status) {
        const r = db.recurrenceRules.find((x) => Number(x.id) === Number(ruleId));
        if (r) r.status = status;
      },
    },

    packages: {
      async listPackages(tenantId, { activeOnly = true, includeArchived = false } = {}) {
        return db.packages
          .filter((p) => {
            if (p.tenant_id !== tenantId) return false;
            const status = p.status || (p.is_active ? 'active' : 'inactive');
            if (activeOnly) return Boolean(p.is_active) && status === 'active';
            if (!includeArchived && status === 'archived') return false;
            return true;
          })
          .map((p) => ({
            ...p,
            status: p.status || (p.is_active ? 'active' : 'inactive'),
            package_type: p.package_type || 'credit_bundle',
            items: p.items || [],
          }));
      },
      async getPackageById(tenantId, packageId) {
        const p = db.packages.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(packageId));
        if (!p) return null;
        return {
          ...p,
          status: p.status || (p.is_active ? 'active' : 'inactive'),
          package_type: p.package_type || 'credit_bundle',
          items: p.items || [],
        };
      },
      async getPackageImpact(tenantId, packageId) {
        const entitlements = db.customerPackages.filter((cp) => cp.tenant_id === tenantId && Number(cp.package_id) === Number(packageId));
        const activeEntitlements = entitlements.filter((cp) => cp.status === 'active').length;
        const remainingCredits = entitlements.reduce((sum, cp) => sum + Math.max(0, Number(cp.total_credits || 0) - Number(cp.used_credits || 0) - Number(cp.reserved_credits || 0)), 0);
        const redeemedCredits = entitlements.reduce((sum, cp) => sum + Number(cp.used_credits || 0), 0);
        return {
          packageId: Number(packageId),
          totalPurchases: entitlements.length,
          activeEntitlements,
          remainingCredits,
          redeemedCredits,
          canHardDelete: entitlements.length === 0,
        };
      },
      async setPackageStatus(tenantId, packageId, { is_active, status } = {}) {
        const pkg = db.packages.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(packageId));
        if (!pkg) return false;
        const resolvedStatus = status || (is_active ? 'active' : 'inactive');
        pkg.status = resolvedStatus;
        pkg.is_active = resolvedStatus === 'active';
        return { id: Number(packageId), is_active: pkg.is_active, status: pkg.status };
      },
      async deletePackage(tenantId, packageId) {
        const impact = await this.getPackageImpact(tenantId, packageId);
        if (!impact.canHardDelete) {
          return { deleted: false, archived: false, blocked: true, impact };
        }
        const idx = db.packages.findIndex((x) => x.tenant_id === tenantId && Number(x.id) === Number(packageId));
        if (idx < 0) return { deleted: false, blocked: false, impact };
        db.packages.splice(idx, 1);
        return { deleted: true, blocked: false, impact };
      },
      async savePackage(tenantId, data) {
        const pkgType = ['single_offer', 'multi_bundle', 'single_day', 'multi_day', 'credit_bundle'].includes(data.package_type)
          ? data.package_type
          : 'credit_bundle';
        const items = Array.isArray(data.items)
          ? data.items
              .filter((it) => it && it.service_id)
              .map((it, idx) => ({
                id: it.id || nextId(),
                service_id: Number(it.service_id),
                variant_key: it.variant_key ?? null,
                day_number: Math.max(1, Math.round(Number(it.day_number || 1))),
                visit_label: it.visit_label ? String(it.visit_label).slice(0, 120) : null,
                quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
                allocation_bps: Math.max(0, Math.min(10000, Math.round(Number(it.allocation_bps || 0)))),
                sort_order: Number(it.sort_order ?? idx),
              }))
          : undefined;
        const totalCredits = Number(data.total_credits ?? (items ? items.reduce((a, i) => a + i.quantity, 0) : 1)) || 1;
        if (data.id) {
          const idx = db.packages.findIndex((p) => Number(p.id) === Number(data.id) && p.tenant_id === tenantId);
          if (idx < 0) {
            const err = new Error(`Package #${data.id} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          const prev = db.packages[idx];
          const nextStatus = data.status || (data.is_active !== undefined ? (data.is_active ? 'active' : 'inactive') : (prev.status || 'active'));
          db.packages[idx] = {
            ...prev,
            ...data,
            id: Number(data.id),
            status: nextStatus,
            is_active: nextStatus === 'active',
            package_type: data.package_type !== undefined ? pkgType : (prev.package_type || 'credit_bundle'),
            total_credits: data.total_credits !== undefined || items !== undefined ? totalCredits : prev.total_credits,
            services: Array.isArray(data.serviceIds)
              ? data.serviceIds.map((sid) => ({ package_id: Number(data.id), service_id: Number(sid), credits_per_booking: 1 }))
              : prev.services || [],
            items: items !== undefined ? items : prev.items || [],
          };
          return Number(data.id);
        }
        const id = nextId();
        const nextStatus = data.status || (data.is_active === false ? 'inactive' : 'active');
        db.packages.push({
          id,
          tenant_id: tenantId,
          is_active: nextStatus === 'active',
          status: nextStatus,
          ...data,
          id,
          tenant_id: tenantId,
          package_type: pkgType,
          total_credits: totalCredits,
          services: (data.serviceIds || []).map((sid) => ({ package_id: id, service_id: Number(sid), credits_per_booking: 1 })),
          items: items || [],
        });
        return id;
      },
      async purchaseCustomerPackage(tenantId, { packageId, externalCustomerId, totalCredits, expiresAt }) {
        const id = nextId();
        db.customerPackages.push({
          id,
          tenant_id: tenantId,
          package_id: packageId,
          external_customer_id: externalCustomerId,
          total_credits: totalCredits,
          used_credits: 0,
          reserved_credits: 0,
          expires_at: expiresAt,
          status: 'active',
          purchased_at: new Date().toISOString(),
        });
        db.packageLedger.push({ id: nextId(), customer_package_id: id, delta_credits: totalCredits, action: 'purchase' });
        return id;
      },
      async listCustomerPackages(tenantId, externalCustomerId) {
        return db.customerPackages
          .filter((cp) => cp.tenant_id === tenantId && cp.external_customer_id === externalCustomerId)
          .map((cp) => {
            const pkg = db.packages.find((p) => Number(p.id) === Number(cp.package_id));
            return {
              ...cp,
              package_name: pkg?.name || 'Package',
              package_code: pkg?.code || '',
              remaining_credits: Math.max(0, cp.total_credits - cp.used_credits - cp.reserved_credits),
              services: pkg?.services || [],
            };
          });
      },
      async lockCustomerPackageForUpdate(tenantId, customerPackageId) {
        return db.customerPackages.find((cp) => cp.tenant_id === tenantId && Number(cp.id) === Number(customerPackageId)) || null;
      },
      async consumeCredits(customerPackageId, bookingId, credits) {
        const cp = db.customerPackages.find((x) => Number(x.id) === Number(customerPackageId));
        if (cp) {
          cp.used_credits += credits;
          if (cp.used_credits >= cp.total_credits) cp.status = 'exhausted';
          db.packageLedger.push({ id: nextId(), customer_package_id: customerPackageId, booking_id: bookingId, delta_credits: -credits, action: 'redeem' });
        }
      },
      async restoreCredits(customerPackageId, bookingId, credits) {
        const cp = db.customerPackages.find((x) => Number(x.id) === Number(customerPackageId));
        if (cp) {
          cp.used_credits = Math.max(0, cp.used_credits - credits);
          cp.status = 'active';
          db.packageLedger.push({ id: nextId(), customer_package_id: customerPackageId, booking_id: bookingId, delta_credits: credits, action: 'restore' });
        }
      },
    },

    groups: {
      async listSessions(tenantId, { branchId = null, serviceId = null } = {}) {
        return db.groupSessions
          .filter(
            (gs) =>
              gs.tenant_id === tenantId &&
              (!branchId || Number(gs.branch_id) === Number(branchId)) &&
              (!serviceId || Number(gs.service_id) === Number(serviceId))
          )
          .map((gs) => ({ ...gs, remaining_seats: Math.max(0, gs.max_capacity - gs.booked_seats) }));
      },
      async lockSessionForUpdate(tenantId, sessionId) {
        return db.groupSessions.find((gs) => gs.tenant_id === tenantId && Number(gs.id) === Number(sessionId)) || null;
      },
      async saveSession(tenantId, data) {
        if (data.id) {
          const idx = db.groupSessions.findIndex((s) => Number(s.id) === Number(data.id) && s.tenant_id === tenantId);
          if (idx < 0) {
            const err = new Error(`Group session #${data.id} not found.`);
            err.statusCode = 404;
            err.code = 'NOT_FOUND';
            throw err;
          }
          db.groupSessions[idx] = { ...db.groupSessions[idx], ...data, id: Number(data.id) };
          return Number(data.id);
        }
        const id = nextId();
        db.groupSessions.push({ id, tenant_id: tenantId, booked_seats: 0, status: 'scheduled', ...data });
        return id;
      },
      async incrementBookedSeats(sessionId, seats) {
        const gs = db.groupSessions.find((x) => Number(x.id) === Number(sessionId));
        if (gs) gs.booked_seats += seats;
      },
      async decrementBookedSeats(sessionId, seats) {
        const gs = db.groupSessions.find((x) => Number(x.id) === Number(sessionId));
        if (gs) gs.booked_seats = Math.max(0, gs.booked_seats - seats);
      },
      async addParticipant(data) {
        const id = nextId();
        db.groupParticipants.push({ id, attendance_status: 'registered', ...data });
        return id;
      },
      async listParticipants(sessionId) {
        return db.groupParticipants.filter((p) => Number(p.group_session_id) === Number(sessionId));
      },
      async updateParticipantAttendance(participantId, status) {
        const p = db.groupParticipants.find((x) => Number(x.id) === Number(participantId));
        if (p) p.attendance_status = status;
      },
    },

    waitlist: {
      async listEntries(tenantId, filters = {}) {
        return db.waitlist.filter(
          (w) =>
            w.tenant_id === tenantId &&
            (!filters.externalCustomerId || w.external_customer_id === filters.externalCustomerId) &&
            (!filters.branchId || Number(w.branch_id) === Number(filters.branchId)) &&
            (!Array.isArray(filters.branchIds) || filters.branchIds.map(Number).includes(Number(w.branch_id))) &&
            (!filters.serviceId || Number(w.service_id) === Number(filters.serviceId)) &&
            (!filters.desiredDate || w.desired_date === filters.desiredDate) &&
            (!filters.status || w.status === filters.status)
        );
      },
      async createEntry(tenantId, data) {
        const same = db.waitlist.filter(
          (w) => w.tenant_id === tenantId && Number(w.branch_id) === Number(data.branch_id) && Number(w.service_id) === Number(data.service_id) && w.desired_date === data.desired_date
        );
        const entry = {
          id: nextId(),
          tenant_id: tenantId,
          position_order: same.length + 1,
          status: 'waiting',
          created_at: new Date().toISOString(),
          ...data,
        };
        db.waitlist.push(entry);
        return entry;
      },
      async updateEntryStatus(tenantId, entryId, { status, claimToken = null, claimExpiresAt = null }) {
        const w = db.waitlist.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(entryId));
        if (w) {
          w.status = status;
          if (claimToken) w.claim_token = claimToken;
          if (claimExpiresAt) w.claim_expires_at = claimExpiresAt;
        }
      },
    },

    discounts: {
      async findCouponByCode(tenantId, code) {
        return db.coupons.find((c) => c.tenant_id === tenantId && c.code === String(code).trim().toUpperCase()) || null;
      },
      async listCoupons(tenantId) {
        return db.coupons.filter((c) => c.tenant_id === tenantId);
      },
      async saveCoupon(tenantId, data) {
        const code = String(data.code).trim().toUpperCase();
        if (data.id) {
          const idx = db.coupons.findIndex((c) => Number(c.id) === Number(data.id));
          if (idx >= 0) {
            db.coupons[idx] = { ...db.coupons[idx], ...data, code };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.coupons.push({ id, tenant_id: tenantId, redeemed_count: 0, is_active: true, ...data, code });
        return id;
      },
      async incrementCouponRedemption(couponId) {
        const c = db.coupons.find((x) => Number(x.id) === Number(couponId));
        if (c) c.redeemed_count += 1;
      },
      async listPricingRules(tenantId) {
        return db.pricingRules.filter((r) => r.tenant_id === tenantId && r.is_active !== false);
      },
      async listAllPricingRules(tenantId) {
        return db.pricingRules.filter((r) => r.tenant_id === tenantId);
      },
      async savePricingRule(tenantId, data) {
        if (data.id) {
          const idx = db.pricingRules.findIndex((r) => r.tenant_id === tenantId && Number(r.id) === Number(data.id));
          if (idx >= 0) {
            db.pricingRules[idx] = { ...db.pricingRules[idx], ...data, is_active: data.is_active !== false };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.pricingRules.unshift({
          id,
          tenant_id: tenantId,
          branch_id: data.branch_id ?? null,
          service_id: data.service_id ?? null,
          name: data.name,
          rule_type: data.rule_type || 'day_of_week',
          condition_json: data.condition_json || {},
          adjustment_type: data.adjustment_type || 'percentage',
          adjustment_value: Number(data.adjustment_value || 0),
          is_active: data.is_active !== false,
        });
        return id;
      },
      async deletePricingRule(tenantId, id) {
        const idx = db.pricingRules.findIndex((r) => r.tenant_id === tenantId && Number(r.id) === Number(id));
        if (idx < 0) return false;
        db.pricingRules.splice(idx, 1);
        return true;
      },
    },

    payments: {
      async createTransaction(data) {
        const id = nextId();
        db.payments.push({ id, created_at: new Date().toISOString(), ...data });
        return id;
      },
      async findByProviderIntent(providerName, providerIntentId) {
        return db.payments.find((p) => p.provider_name === providerName && p.provider_intent_id === providerIntentId && p.transaction_type === 'charge') || null;
      },
      async updateTransactionStatus(id, status) {
        const p = db.payments.find((x) => Number(x.id) === Number(id));
        if (p) p.status = status;
      },
      async listByBooking(bookingId) {
        return db.payments.filter((p) => Number(p.booking_id) === Number(bookingId));
      },
      async listAll(tenantId, { branchId = null, branchIds = null, limit = 100 } = {}) {
        return db.payments
          .filter((p) => p.tenant_id === tenantId)
          .map((p) => {
            const b = db.bookings.find((x) => Number(x.id) === Number(p.booking_id));
            return {
              ...p,
              reference_code: b?.reference_code || null,
              branch_id: b?.branch_id || null,
              customer_email: b?.customer_email || null,
              booking_status: b?.status || null,
            };
          })
          .filter((p) => (!branchId || Number(p.branch_id) === Number(branchId)) && (!Array.isArray(branchIds) || branchIds.map(Number).includes(Number(p.branch_id))))
          .slice(0, Number(limit));
      },
      async createRefundRecord(data) {
        const rec = {
          id: nextId(),
          tenant_id: data.tenant_id || 'default',
          status: data.status || 'manual',
          provider: data.provider || 'manual',
          created_at: new Date().toISOString(),
          ...data,
        };
        db.refundRecords.unshift(rec);
        return rec;
      },
      async listRefundRecords(tenantId, { branchId = null, branchIds = null, limit = 100 } = {}) {
        return db.refundRecords
          .filter((r) => r.tenant_id === tenantId)
          .map((r) => {
            const b = db.bookings.find((x) => Number(x.id) === Number(r.booking_id));
            return {
              ...r,
              reference_code: b?.reference_code || null,
              branch_id: b?.branch_id || null,
            };
          })
          .filter((r) => (!branchId || Number(r.branch_id) === Number(branchId)) && (!Array.isArray(branchIds) || branchIds.map(Number).includes(Number(r.branch_id))))
          .slice(0, Number(limit));
      },
    },

    notifications: {
      async listTemplates(tenantId) {
        return db.notificationTemplates.filter((t) => t.tenant_id === tenantId);
      },
      async upsertTemplate(tenantId, tpl) {
        const idx = db.notificationTemplates.findIndex((t) => t.tenant_id === tenantId && t.event_key === tpl.event_key && t.channel === (tpl.channel || 'email'));
        if (idx >= 0) db.notificationTemplates[idx] = { ...db.notificationTemplates[idx], ...tpl };
        else db.notificationTemplates.push({ id: nextId(), tenant_id: tenantId, channel: 'email', is_active: true, ...tpl });
      },
      async enqueueOutbox(job) {
        if (db.outbox.some((o) => o.dedupe_key === job.dedupe_key)) return;
        db.outbox.push({
          id: nextId(),
          status: 'pending',
          attempts: 0,
          max_attempts: 5,
          next_retry_at: null,
          ...job,
        });
      },
      async fetchDueOutbox(limit = 25) {
        const now = Date.now();
        return db.outbox
          .filter(
            (o) =>
              ['pending', 'failed'].includes(o.status) &&
              new Date(o.scheduled_for).getTime() <= now &&
              (!o.next_retry_at || new Date(o.next_retry_at).getTime() <= now) &&
              o.attempts < o.max_attempts
          )
          .slice(0, limit);
      },
      async markOutboxSent(id) {
        const o = db.outbox.find((x) => Number(x.id) === Number(id));
        if (o) {
          o.status = 'sent';
          o.attempts += 1;
          o.sent_at = new Date().toISOString();
        }
      },
      async markOutboxFailed(id, { attempts, maxAttempts, error }) {
        const o = db.outbox.find((x) => Number(x.id) === Number(id));
        if (o) {
          const nextAttempts = attempts + 1;
          o.attempts = nextAttempts;
          o.status = nextAttempts >= maxAttempts ? 'dead_letter' : 'failed';
          o.next_retry_at = nextAttempts >= maxAttempts ? null : new Date(Date.now() + 10).toISOString();
          o.last_error = error;
        }
      },
    },

    calendar: {
      async listConnections(tenantId) {
        return db.calendarConnections.filter((c) => c.tenant_id === tenantId);
      },
      async saveConnection(tenantId, data) {
        const id = nextId();
        db.calendarConnections.push({ id, tenant_id: tenantId, provider: 'google', status: 'connected', external_calendar_id: 'primary', ...data });
        return id;
      },
      async disconnectConnection(tenantId, id) {
        const c = db.calendarConnections.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(id));
        if (!c) return false;
        c.status = 'disconnected';
        return true;
      },
      async getMapping(bookingItemId, connectionId) {
        return db.calendarMappings.find((m) => Number(m.booking_item_id) === Number(bookingItemId) && Number(m.connection_id) === Number(connectionId)) || null;
      },
      async upsertMapping(data) {
        const idx = db.calendarMappings.findIndex((m) => Number(m.booking_item_id) === Number(data.booking_item_id) && Number(m.connection_id) === Number(data.connection_id));
        if (idx >= 0) db.calendarMappings[idx] = { ...db.calendarMappings[idx], ...data };
        else db.calendarMappings.push({ id: nextId(), ...data });
      },
    },

    reports: {
      async getOverviewMetrics(tenantId, { branchId = null, serviceId = null, staffId = null, bookingSource = null, fromDate = null, toDate = null } = {}) {
        const list = db.bookings.filter((b) => {
          if (b.tenant_id !== tenantId) return false;
          if (branchId && Number(b.branch_id) !== Number(branchId)) return false;
          if (bookingSource && b.booking_source !== bookingSource) return false;
          if (fromDate && new Date(b.start_at) < new Date(fromDate)) return false;
          if (toDate && new Date(b.start_at) > new Date(toDate)) return false;
          if (serviceId && !(b._items || []).some((i) => Number(i.service_id) === Number(serviceId))) return false;
          if (staffId && !(b._items || []).some((i) => Number(i.staff_id) === Number(staffId))) return false;
          return true;
        });

        const RECOGNIZED_STATUSES = new Set(['confirmed', 'checked_in', 'in_progress', 'partially_completed', 'completed']);
        const ACTIVE_BOOKING_STATUSES = new Set(['confirmed', 'checked_in', 'in_progress', 'partially_completed']);
        const CLOSED_EXCLUDED = new Set(['cancelled', 'rejected']);

        const activeStaffAll = db.staff.filter((s) => s.tenant_id === tenantId && s.is_active !== false && s.is_active !== 0);
        const activeResourcesAll = db.resources.filter((r) => r.tenant_id === tenantId && r.status !== 'inactive' && r.status !== 'archived' && r.is_active !== false);

        const branchById = new Map(db.branches.filter((br) => br.tenant_id === tenantId).map((br) => [Number(br.id), br]));
        const currencyMap = new Map();
        const branchMetricMap = new Map();
        const trendMap = new Map();
        const svcMap = new Map();
        const staffMap = new Map();
        const resourceMap = new Map();
        const sourceMap = new Map();

        const makeMoneyBucket = (currency) => ({
          currency,
          totalBookings: 0,
          confirmedBookings: 0,
          completedBookings: 0,
          cancelledBookings: 0,
          noShowBookings: 0,
          recognizedRevenueMinor: 0,
          collectedPaymentMinor: 0,
          netCollectionsMinor: 0,
          depositsCollectedMinor: 0,
          refundedMinor: 0,
          taxMinor: 0,
          feeMinor: 0,
          discountMinor: 0,
          cancellationFeeMinor: 0,
          waivedFeeMinor: 0,
          outstandingDueMinor: 0,
        });

        const applyBookingToBucket = (bucket, b) => {
          const total = Number(b.total_minor || 0);
          const paid = Number(b.paid_minor || 0);
          const refunded = Number(b.refunded_minor || 0);
          const waived = Number(b.waived_fee_minor || 0);
          const depositReq = Number(b.deposit_required_minor || b.deposit_minor || 0);
          const depositPaid = depositReq > 0 && paid > 0 ? Math.min(paid, depositReq) : 0;

          bucket.totalBookings += 1;
          if (ACTIVE_BOOKING_STATUSES.has(b.status)) bucket.confirmedBookings += 1;
          if (b.status === 'completed') bucket.completedBookings += 1;
          if (b.status === 'cancelled') bucket.cancelledBookings += 1;
          if (b.status === 'no_show') bucket.noShowBookings += 1;

          if (RECOGNIZED_STATUSES.has(b.status)) {
            bucket.recognizedRevenueMinor += total;
          }
          // Collected cash reflects recorded payments (paid_minor), never unpaid bookings
          bucket.collectedPaymentMinor += paid;
          bucket.depositsCollectedMinor += depositPaid;
          bucket.refundedMinor += refunded;
          bucket.netCollectionsMinor = Math.max(0, bucket.collectedPaymentMinor - bucket.refundedMinor);
          bucket.cancellationFeeMinor += Number(b.cancellation_fee_minor || 0);
          bucket.waivedFeeMinor += waived;
          if (!CLOSED_EXCLUDED.has(b.status)) {
            bucket.taxMinor += Number(b.tax_minor || 0);
            bucket.feeMinor += Number(b.fee_minor || 0);
            bucket.discountMinor += Number(b.discount_minor || 0);
            bucket.outstandingDueMinor += Math.max(0, total - paid - waived);
          }
        };

        // Pre-seed all tenant branches so HQ view can compare even 0-booking locations
        const tenantBranches = db.branches.filter((br) => br.tenant_id === tenantId && (!branchId || Number(br.id) === Number(branchId)));
        const defaultCurrency = list[0]?.currency || 'USD';
        for (const br of tenantBranches) {
          const brStaffCount = activeStaffAll.filter((s) => (s.branchIds || []).map(Number).includes(Number(br.id))).length;
          const brResCount = activeResourcesAll.filter((r) => Number(r.branch_id) === Number(br.id)).length;
          const key = `${br.id}::${br.currency || defaultCurrency}`;
          branchMetricMap.set(key, {
            branchId: br.id,
            branchName: br.name,
            branchCode: br.code || null,
            activeStaffCount: brStaffCount,
            activeResourceCount: brResCount,
            ...makeMoneyBucket(br.currency || defaultCurrency),
          });
        }

        for (const b of list) {
          const cur = b.currency || 'USD';
          if (!currencyMap.has(cur)) currencyMap.set(cur, makeMoneyBucket(cur));
          applyBookingToBucket(currencyMap.get(cur), b);

          const brId = Number(b.branch_id || 0);
          const brObj = branchById.get(brId);
          const brKey = `${brId}::${cur}`;
          if (!branchMetricMap.has(brKey)) {
            const brStaffCount = activeStaffAll.filter((s) => (s.branchIds || []).map(Number).includes(brId)).length;
            const brResCount = activeResourcesAll.filter((r) => Number(r.branch_id) === brId).length;
            branchMetricMap.set(brKey, {
              branchId: brId || null,
              branchName: brObj?.name || (brId ? `Branch #${brId}` : 'Unassigned'),
              branchCode: brObj?.code || null,
              activeStaffCount: brStaffCount,
              activeResourceCount: brResCount,
              ...makeMoneyBucket(cur),
            });
          }
          applyBookingToBucket(branchMetricMap.get(brKey), b);

          const dateKey = String(b.start_at ? new Date(b.start_at).toISOString().slice(0, 10) : 'unknown');
          const tKey = `${dateKey}::${cur}`;
          const tRec = trendMap.get(tKey) || { date: dateKey, currency: cur, bookings: 0, recognizedRevenueMinor: 0, collectedPaymentMinor: 0 };
          tRec.bookings += 1;
          if (RECOGNIZED_STATUSES.has(b.status)) tRec.recognizedRevenueMinor += Number(b.total_minor || 0);
          tRec.collectedPaymentMinor += Number(b.paid_minor || 0);
          trendMap.set(tKey, tRec);

          const src = b.booking_source || 'customer_web';
          const spRec = sourceMap.get(src) || { source: src, count: 0, revenue_minor: 0 };
          spRec.count += 1;
          if (!CLOSED_EXCLUDED.has(b.status)) spRec.revenue_minor += Number(b.total_minor || 0);
          sourceMap.set(src, spRec);

          for (const it of b._items || []) {
            if (it.status === 'cancelled') continue;
            const prev = svcMap.get(it.service_id) || { service_id: it.service_id, service_name: it.service_name_snapshot, booking_count: 0, revenue_minor: 0 };
            prev.booking_count += 1;
            prev.revenue_minor += Number(it.line_total_minor || 0);
            svcMap.set(it.service_id, prev);

            if (it.staff_id) {
              const stObj = db.staff.find((s) => Number(s.id) === Number(it.staff_id));
              const sp = staffMap.get(it.staff_id) || {
                staff_id: it.staff_id,
                staff_name: stObj?.display_name || `Staff #${it.staff_id}`,
                appointment_count: 0,
                booked_minutes: 0,
                revenue_minor: 0,
              };
              sp.appointment_count += 1;
              sp.booked_minutes += Number(it.duration_minutes || 0);
              sp.revenue_minor += Number(it.line_total_minor || 0);
              staffMap.set(it.staff_id, sp);
            }
            for (const ra of it.resources || []) {
              const resObj = db.resources.find((r) => Number(r.id) === Number(ra.resource_id));
              const rp = resourceMap.get(ra.resource_id) || {
                resource_id: ra.resource_id,
                resource_name: resObj?.name || `Resource #${ra.resource_id}`,
                usage_count: 0,
                booked_minutes: 0,
              };
              rp.usage_count += 1;
              rp.booked_minutes += Number(it.duration_minutes || 0);
              resourceMap.set(ra.resource_id, rp);
            }
          }
        }

        const currencies = [...currencyMap.keys()];
        const hasMixedCurrencies = currencies.length > 1;
        const primaryCurrency = currencies.length === 1 ? currencies[0] : (currencies.length === 0 ? 'USD' : null);

        const summary = makeMoneyBucket(primaryCurrency);
        // Count statuses unconditionally; only aggregate monetary totals in summary when single currency
        for (const b of list) {
          summary.totalBookings += 1;
          if (ACTIVE_BOOKING_STATUSES.has(b.status)) summary.confirmedBookings += 1;
          if (b.status === 'completed') summary.completedBookings += 1;
          if (b.status === 'cancelled') summary.cancelledBookings += 1;
          if (b.status === 'no_show') summary.noShowBookings += 1;
          if (!hasMixedCurrencies) {
            const total = Number(b.total_minor || 0);
            const paid = Number(b.paid_minor || 0);
            const refunded = Number(b.refunded_minor || 0);
            const waived = Number(b.waived_fee_minor || 0);
            const depositReq = Number(b.deposit_required_minor || b.deposit_minor || 0);
            if (RECOGNIZED_STATUSES.has(b.status)) summary.recognizedRevenueMinor += total;
            summary.collectedPaymentMinor += paid;
            summary.depositsCollectedMinor += depositReq > 0 && paid > 0 ? Math.min(paid, depositReq) : 0;
            summary.refundedMinor += refunded;
            summary.cancellationFeeMinor += Number(b.cancellation_fee_minor || 0);
            summary.waivedFeeMinor += waived;
            if (!CLOSED_EXCLUDED.has(b.status)) {
              summary.taxMinor += Number(b.tax_minor || 0);
              summary.feeMinor += Number(b.fee_minor || 0);
              summary.discountMinor += Number(b.discount_minor || 0);
              summary.outstandingDueMinor += Math.max(0, total - paid - waived);
            }
          }
        }
        summary.netCollectionsMinor = Math.max(0, summary.collectedPaymentMinor - summary.refundedMinor);
        summary.activeStaffCount = branchId
          ? activeStaffAll.filter((s) => (s.branchIds || []).map(Number).includes(Number(branchId))).length
          : activeStaffAll.length;
        summary.activeResourceCount = branchId
          ? activeResourcesAll.filter((r) => Number(r.branch_id) === Number(branchId)).length
          : activeResourcesAll.length;

        const byBranch = [...branchMetricMap.values()].filter((row, idx, arr) => {
          // Drop pre-seeded placeholder row if the same branch actually has bookings in another currency
          const hasBookedRows = arr.some((x) => x.branchId === row.branchId && x.totalBookings > 0);
          return row.totalBookings > 0 || !hasBookedRows;
        });

        return {
          summary,
          currencies,
          hasMixedCurrencies,
          byCurrency: [...currencyMap.values()],
          byBranch,
          trends: [...trendMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
          servicePopularity: [...svcMap.values()].sort((a, b) => b.booking_count - a.booking_count),
          staffUtilization: [...staffMap.values()],
          resourceUtilization: [...resourceMap.values()],
          sourceBreakdown: [...sourceMap.values()],
        };
      },
    },

    carts: {
      async getCart(tenantId, cartToken) {
        const cart = db.carts.find((c) => c.tenant_id === tenantId && c.cart_token === cartToken);
        if (!cart) return null;
        const items = db.cartItems.filter((i) => Number(i.cart_id) === Number(cart.id)).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || a.id - b.id);
        return { ...cart, items };
      },
      async upsertCart(tenantId, data) {
        let cart = db.carts.find((c) => c.tenant_id === tenantId && c.cart_token === data.cart_token);
        if (cart) {
          if (data.external_customer_id !== undefined) cart.external_customer_id = data.external_customer_id;
          if (data.branch_id !== undefined) cart.branch_id = data.branch_id;
          if (data.scheduling_mode !== undefined) cart.scheduling_mode = data.scheduling_mode;
          if (data.coupon_code !== undefined) cart.coupon_code = data.coupon_code;
          if (data.currency !== undefined) cart.currency = data.currency;
          if (data.status !== undefined) cart.status = data.status;
          cart.updated_at = new Date().toISOString();
        } else {
          cart = {
            id: nextId(),
            tenant_id: tenantId,
            cart_token: data.cart_token,
            external_customer_id: data.external_customer_id ?? null,
            branch_id: data.branch_id ?? null,
            scheduling_mode: data.scheduling_mode || 'together',
            coupon_code: data.coupon_code ?? null,
            currency: data.currency || 'USD',
            status: 'active',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          db.carts.push(cart);
        }
        return this.getCart(tenantId, data.cart_token);
      },
      async addItem(cartId, item) {
        const id = nextId();
        db.cartItems.push({
          id,
          cart_id: Number(cartId),
          service_id: Number(item.service_id),
          variant_key: item.variant_key ?? null,
          staff_id: item.staff_id ?? null,
          resource_ids_json: Array.isArray(item.resource_ids_json) ? item.resource_ids_json : [],
          addon_ids_json: Array.isArray(item.addon_ids_json) ? item.addon_ids_json : [],
          start_at: item.start_at ?? null,
          quantity: Number(item.quantity || 1),
          unit_price_snapshot_minor: Number(item.unit_price_snapshot_minor || 0),
          notes: item.notes ?? null,
          sort_order: Number(item.sort_order || 0),
          created_at: new Date().toISOString(),
        });
        return id;
      },
      async updateItem(cartId, itemId, patch) {
        const it = db.cartItems.find((i) => Number(i.cart_id) === Number(cartId) && Number(i.id) === Number(itemId));
        if (it) Object.assign(it, patch);
      },
      async removeItem(cartId, itemId) {
        db.cartItems = db.cartItems.filter((i) => !(Number(i.cart_id) === Number(cartId) && Number(i.id) === Number(itemId)));
      },
      async clearCart(cartId) {
        db.cartItems = db.cartItems.filter((i) => Number(i.cart_id) !== Number(cartId));
      },
    },

    ledger: {
      async addEntry(data) {
        if (data.idempotency_key) {
          const existing = db.ledgerEntries.find(
            (e) => e.tenant_id === (data.tenant_id || 'default') && e.idempotency_key === data.idempotency_key
          );
          if (existing) return existing;
        }
        const rec = {
          id: nextId(),
          tenant_id: data.tenant_id || 'default',
          branch_id: data.branch_id ?? null,
          booking_id: Number(data.booking_id),
          booking_item_id: data.booking_item_id ? Number(data.booking_item_id) : null,
          external_customer_id: data.external_customer_id ?? null,
          customer_email: data.customer_email ?? null,
          entry_type: data.entry_type,
          direction: data.direction || 'debit',
          amount_minor: Math.round(Number(data.amount_minor || 0)),
          currency: data.currency || 'USD',
          payment_method: data.payment_method ?? null,
          reference: data.reference ?? null,
          reason: data.reason ?? null,
          idempotency_key: data.idempotency_key ?? null,
          actor_user_id: data.actor_user_id ?? null,
          actor_role: data.actor_role ?? null,
          metadata_json: data.metadata_json || {},
          created_at: new Date().toISOString(),
        };
        db.ledgerEntries.unshift(rec);
        return rec;
      },
      async listEntries(tenantId, filters = {}) {
        return db.ledgerEntries
          .filter((e) => {
            if (e.tenant_id !== tenantId) return false;
            if (filters.bookingId && Number(e.booking_id) !== Number(filters.bookingId)) return false;
            if (filters.branchId && Number(e.branch_id) !== Number(filters.branchId)) return false;
            if (Array.isArray(filters.branchIds) && !filters.branchIds.map(Number).includes(Number(e.branch_id))) return false;
            if (filters.customerEmail && String(e.customer_email || '').toLowerCase() !== String(filters.customerEmail).toLowerCase()) return false;
            if (filters.entryType && e.entry_type !== filters.entryType) return false;
            return true;
          })
          .slice(0, Number(filters.limit || 200));
      },
      async addWaiver(data) {
        const rec = {
          id: nextId(),
          tenant_id: data.tenant_id || 'default',
          branch_id: data.branch_id ?? null,
          booking_id: Number(data.booking_id),
          customer_email: data.customer_email ?? null,
          waived_amount_minor: Math.round(Number(data.waived_amount_minor || 0)),
          currency: data.currency || 'USD',
          fee_type: data.fee_type || 'due_balance',
          reason: data.reason,
          approved_by: data.approved_by ?? null,
          created_at: new Date().toISOString(),
        };
        db.duesWaivers.unshift(rec);
        return rec;
      },
      async listWaivers(tenantId, { bookingId = null, branchId = null, branchIds = null, limit = 100 } = {}) {
        return db.duesWaivers
          .filter(
            (w) =>
              w.tenant_id === tenantId &&
              (!bookingId || Number(w.booking_id) === Number(bookingId)) &&
              (!branchId || Number(w.branch_id) === Number(branchId)) &&
              (!Array.isArray(branchIds) || branchIds.map(Number).includes(Number(w.branch_id)))
          )
          .slice(0, Number(limit));
      },
    },

    memberships: {
      async listMemberships(tenantId, { activeOnly = false, presetKey = null } = {}) {
        return db.memberships.filter((m) => {
          if (m.tenant_id !== tenantId) return false;
          if (activeOnly && m.is_active === false) return false;
          if (presetKey && presetKey !== 'all' && m.preset_key && m.preset_key !== presetKey) return false;
          return true;
        });
      },
      async saveMembership(tenantId, data) {
        if (data.id) {
          const idx = db.memberships.findIndex((m) => Number(m.id) === Number(data.id) && m.tenant_id === tenantId);
          if (idx >= 0) {
            db.memberships[idx] = { ...db.memberships[idx], ...data };
            return Number(data.id);
          }
        }
        const id = nextId();
        db.memberships.push({
          id,
          tenant_id: tenantId,
          billing_cycle: 'monthly',
          price_minor: 0,
          currency: 'USD',
          credits_per_cycle: 0,
          discount_bps: 0,
          eligible_service_ids_json: [],
          eligible_branch_ids_json: [],
          is_active: true,
          ...data,
        });
        return id;
      },
      async listCustomerMemberships(tenantId, { customerEmail = null } = {}) {
        return db.customerMemberships.filter(
          (cm) => cm.tenant_id === tenantId && (!customerEmail || String(cm.customer_email).toLowerCase() === String(customerEmail).toLowerCase())
        );
      },
      async assignCustomerMembership(tenantId, data) {
        const id = nextId();
        db.customerMemberships.push({
          id,
          tenant_id: tenantId,
          status: 'active',
          credits_remaining: Number(data.credits_remaining || 0),
          current_period_start: new Date().toISOString(),
          created_at: new Date().toISOString(),
          ...data,
        });
        return id;
      },
    },

    rbac: {
      async getRolePermissions(tenantId) {
        const { DEFAULT_ROLE_PERMISSIONS } = await import('../modules/booking/config/statusMachine.js');
        const merged = { ...DEFAULT_ROLE_PERMISSIONS };
        for (const r of db.rolePermissions.filter((x) => x.tenant_id === tenantId)) {
          merged[r.role_key] = r.permissions_json;
        }
        return merged;
      },
      async saveRolePermissions(tenantId, roleKey, permissions, updatedBy = null) {
        const idx = db.rolePermissions.findIndex((r) => r.tenant_id === tenantId && r.role_key === roleKey);
        if (idx >= 0) {
          db.rolePermissions[idx] = { tenant_id: tenantId, role_key: roleKey, permissions_json: permissions, updated_by: updatedBy, updated_at: new Date().toISOString() };
        } else {
          db.rolePermissions.push({ id: nextId(), tenant_id: tenantId, role_key: roleKey, permissions_json: permissions, updated_by: updatedBy, updated_at: new Date().toISOString() });
        }
      },
      async deleteRolePermissions(tenantId, roleKey) {
        const idx = db.rolePermissions.findIndex((r) => r.tenant_id === tenantId && r.role_key === roleKey);
        if (idx < 0) return false;
        db.rolePermissions.splice(idx, 1);
        return true;
      },
    },

    changeHistory: {
      async addChange(data) {
        const rec = { id: nextId(), tenant_id: data.tenant_id || 'default', created_at: new Date().toISOString(), ...data };
        db.changeHistory.unshift(rec);
        return rec;
      },
      async listByBooking(tenantId, bookingId) {
        return db.changeHistory.filter((c) => c.tenant_id === tenantId && Number(c.booking_id) === Number(bookingId));
      },
    },

    favorites: {
      async list(tenantId, externalCustomerId) {
        return db.favorites.filter((f) => f.tenant_id === tenantId && String(f.external_customer_id) === String(externalCustomerId));
      },
      async add(tenantId, externalCustomerId, { targetType, targetId }) {
        const exists = db.favorites.some(
          (f) => f.tenant_id === tenantId && String(f.external_customer_id) === String(externalCustomerId) && f.target_type === targetType && Number(f.target_id) === Number(targetId)
        );
        if (!exists) {
          db.favorites.unshift({
            id: nextId(),
            tenant_id: tenantId,
            external_customer_id: String(externalCustomerId),
            target_type: targetType,
            target_id: Number(targetId),
            created_at: new Date().toISOString(),
          });
        }
        return { saved: true, target_type: targetType, target_id: Number(targetId) };
      },
      async remove(tenantId, externalCustomerId, { targetType, targetId }) {
        const idx = db.favorites.findIndex(
          (f) => f.tenant_id === tenantId && String(f.external_customer_id) === String(externalCustomerId) && f.target_type === targetType && Number(f.target_id) === Number(targetId)
        );
        if (idx < 0) return false;
        db.favorites.splice(idx, 1);
        return true;
      },
    },

    reviews: {
      async listPublic(tenantId, { serviceId = null, staffId = null, limit = 50 } = {}) {
        return db.reviews
          .filter((r) => r.tenant_id === tenantId && r.status === 'published' && (!serviceId || Number(r.service_id) === Number(serviceId)) && (!staffId || Number(r.staff_id) === Number(staffId)))
          .slice(0, Number(limit));
      },
      async listByCustomer(tenantId, externalCustomerId) {
        return db.reviews.filter((r) => r.tenant_id === tenantId && String(r.external_customer_id) === String(externalCustomerId));
      },
      async listAll(tenantId, { status = null, branchId = null, branchIds = null, limit = 100 } = {}) {
        if (Array.isArray(branchIds) && branchIds.length === 0) return [];
        const allowedSet = Array.isArray(branchIds) ? new Set(branchIds.map(Number)) : null;
        return db.reviews
          .filter(
            (r) =>
              r.tenant_id === tenantId &&
              (!status || r.status === status) &&
              (!branchId || Number(r.branch_id) === Number(branchId)) &&
              (!allowedSet || allowedSet.has(Number(r.branch_id)))
          )
          .slice(0, Number(limit));
      },
      async findByBookingAndCustomer(tenantId, bookingId, externalCustomerId) {
        return db.reviews.find((r) => r.tenant_id === tenantId && Number(r.booking_id) === Number(bookingId) && String(r.external_customer_id) === String(externalCustomerId)) || null;
      },
      async create(tenantId, data) {
        const rec = {
          id: nextId(),
          tenant_id: tenantId,
          status: data.status || 'published',
          rating: Math.min(5, Math.max(1, Math.round(Number(data.rating || 5)))),
          admin_reply: null,
          moderated_by: null,
          moderated_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...data,
        };
        db.reviews.unshift(rec);
        return rec;
      },
      async moderate(tenantId, reviewId, { status, adminReply = null, moderatedBy = null }) {
        const r = db.reviews.find((x) => x.tenant_id === tenantId && Number(x.id) === Number(reviewId));
        if (!r) return false;
        if (status) r.status = status;
        if (adminReply != null) r.admin_reply = String(adminReply).slice(0, 1500);
        r.moderated_by = moderatedBy;
        r.moderated_at = new Date().toISOString();
        r.updated_at = new Date().toISOString();
        return true;
      },
    },

    webhookEvents: {
      async hasProcessed(providerName, eventId) {
        return db.webhookEvents.some((e) => e.provider_name === String(providerName) && e.event_id === String(eventId));
      },
      async recordProcessed({ tenantId = 'default', providerName, eventId, eventType = null, payloadHash = null, status = 'processed' }) {
        if (db.webhookEvents.some((e) => e.provider_name === String(providerName) && e.event_id === String(eventId))) return;
        db.webhookEvents.push({ id: nextId(), tenant_id: tenantId, provider_name: String(providerName), event_id: String(eventId), event_type: eventType, payload_hash: payloadHash, status, processed_at: new Date().toISOString() });
      },
    },

    integrationEvents: {
      async enqueue(data) {
        const existing = db.integrationEvents.find((e) => e.tenant_id === (data.tenant_id || 'default') && e.idempotency_key === data.idempotency_key);
        if (existing) return existing;
        const rec = {
          id: nextId(),
          tenant_id: data.tenant_id || 'default',
          branch_id: data.branch_id ?? null,
          event_name: data.event_name,
          entity_type: data.entity_type || 'booking',
          entity_id: String(data.entity_id),
          idempotency_key: data.idempotency_key,
          payload_json: data.payload_json || {},
          status: 'pending',
          attempts: 0,
          max_attempts: 5,
          next_retry_at: null,
          delivered_at: null,
          last_error: null,
          created_at: new Date().toISOString(),
        };
        db.integrationEvents.unshift(rec);
        return rec;
      },
      async listPending(limit = 25) {
        const now = Date.now();
        return db.integrationEvents
          .filter((e) => ['pending', 'failed'].includes(e.status) && (!e.next_retry_at || new Date(e.next_retry_at).getTime() <= now) && e.attempts < e.max_attempts)
          .slice(0, Number(limit));
      },
      async listAll(tenantId, { eventName = null, status = null, limit = 100 } = {}) {
        return db.integrationEvents
          .filter((e) => e.tenant_id === tenantId && (!eventName || e.event_name === eventName) && (!status || e.status === status))
          .slice(0, Number(limit));
      },
      async markDelivered(id) {
        const e = db.integrationEvents.find((x) => Number(x.id) === Number(id));
        if (e) {
          e.status = 'delivered';
          e.attempts += 1;
          e.delivered_at = new Date().toISOString();
        }
      },
      async markFailed(id, error) {
        const e = db.integrationEvents.find((x) => Number(x.id) === Number(id));
        if (e) {
          e.attempts += 1;
          e.status = e.attempts >= e.max_attempts ? 'dead_letter' : 'failed';
          e.next_retry_at = e.attempts >= e.max_attempts ? null : new Date(Date.now() + 30000).toISOString();
          e.last_error = String(error || 'dispatch_error').slice(0, 500);
        }
      },
    },
  };
}
