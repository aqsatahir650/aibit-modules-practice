import { validatePositiveInt } from '../validation/schemas.js';
import { BookingError, ERROR_CODES } from '../config/errorCodes.js';
import { BOOKING_STATUS } from '../config/statusMachine.js';
import { generateIcsCalendar } from '../utils/ics.js';
import { buildSettingsFromPreset, findPresetByKey, listAllPresets } from '../config/presets.js';
import { seedPresetCatalog } from '../seedPresetCatalog.js';
import { generateServiceCode } from '../utils/serviceCode.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/statusMachine.js';
import { PRESET_DEFAULT_FEATURES, resolveFeatures, resolveFeaturesForPreset } from '../config/features.js';
import { buildAdminNavigation } from '../config/adminNavigation.js';
import {
  extractOfferingExtension,
  resolveOfferingConfig,
  validateOfferingAgainstConfig,
} from '../config/offeringConfig.js';
import {
  buildEffectiveServicesPreview,
  detectCrossBranchShiftConflicts,
} from '../services/eligibilityService.js';
import { evaluateSetupReadiness } from '../services/readinessService.js';
import {
  DEFAULT_THEME_TOKENS,
  PREDEFINED_THEMES,
  THEME_SCOPES,
  validateAndSanitizeThemeTokens,
} from '../utils/themeTokens.js';
import {
  buildServicePresetMap,
  matchesBookingPresetScope,
} from '../utils/presetIsolation.js';
import {
  BRANCH_OVERRIDABLE_SETTING_KEYS,
  isBranchOverrideAllowed,
  normalizeBranchConfigPolicy,
  readBranchConfigPolicy,
} from '../services/branchConfigService.js';

export function createAdminController({
  repos,
  bookingService,
  operationsService = null,
  groupService,
  waitlistService,
  reportService,
  dashboardService = null,
  settings: moduleSettings = {},
  baseFeatures = null,
  resolveTenantFeatures = null,
  invalidateFeatureCache = null,
  paymentProvider = null,
  notificationProvider = null,
  inventoryProvider = null,
  integrationEventService = null,
}) {
  function getRestrictedBranchIds(req) {
    if (typeof req.bookingAuth?.getAllowedBranchIds === 'function') {
      return req.bookingAuth.getAllowedBranchIds();
    }
    const user = req.bookingAuth?.user;
    if (!user) return null;
    if (Array.isArray(user.branchIds) && user.branchIds.length > 0) {
      return user.branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    }
    const roles = Array.isArray(user.roles) ? user.roles : user.role ? [user.role] : [];
    if (roles.includes('super_admin') || roles.includes('admin')) return null;
    if (roles.some((r) => ['branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff'].includes(r))) {
      return [];
    }
    return null;
  }

  async function assertBranchScope(req, branchId) {
    const restricted = getRestrictedBranchIds(req);
    if (!branchId) {
      return restricted;
    }
    const ok = await req.bookingAuth.canAccessBranch(Number(branchId));
    if (!ok) throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this branch.');
    return null;
  }

  function assertGlobalAdmin(req, message = 'Only Super Admin can perform this global action.') {
    const restricted = getRestrictedBranchIds(req);
    if (restricted !== null) {
      throw new BookingError(403, ERROR_CODES.FORBIDDEN, message);
    }
  }

  function isEntityInBranchScope(branchId, allowedBranchIds, { allowNull = false } = {}) {
    if (allowedBranchIds === null) return true;
    if (branchId == null || branchId === '') return allowNull;
    return allowedBranchIds.includes(Number(branchId));
  }

  function doesStaffMatchBranches(member, filterBranchId, allowedBranchIds) {
    const staffBranches = Array.isArray(member?.branchIds)
      ? member.branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    if (filterBranchId) {
      return staffBranches.includes(Number(filterBranchId));
    }
    if (allowedBranchIds !== null) {
      if (allowedBranchIds.length === 0) return false;
      return staffBranches.some((bid) => allowedBranchIds.includes(bid));
    }
    return true;
  }

  const GLOBAL_ONLY_SETTING_KEYS = new Set([
    'featureOverrides',
    'presetFeatures',
    'features',
    'industryPreset',
    'roleAssignments',
    'adminAccessDirectory',
    'branchConfigPolicy',
  ]);

  async function getActivePresetKey(tenantId) {
    const dbSettings = await repos.core.getSettings(tenantId);
    return dbSettings.industryPreset?.value || moduleSettings.industryPreset || 'multi-domain';
  }

  return {
    async listBookings(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const requestedPreset = req.query.presetKey
          ? String(req.query.presetKey).trim()
          : await getActivePresetKey(tenantId);
        const includeLegacy = req.query.includeLegacy === 'true' || req.query.includeLegacy === '1';
        const result = await repos.booking.listBookings(tenantId, {
          branchId,
          branchIds: allowedBranchIds,
          presetKey: requestedPreset,
          includeLegacy,
          status: req.query.status || undefined,
          bookingSource: req.query.bookingSource || undefined,
          paymentStatus: req.query.paymentStatus || undefined,
          staffId: req.query.staffId ? Number(req.query.staffId) : undefined,
          resourceId: req.query.resourceId ? Number(req.query.resourceId) : undefined,
          fromDate: req.query.fromDate || undefined,
          toDate: req.query.toDate || undefined,
          search: req.query.search || undefined,
          page: req.query.page || 1,
          limit: req.query.limit || 50,
        });
        res.json({ success: true, data: { ...result, presetKey: requestedPreset } });
      } catch (err) {
        next(err);
      }
    },

    async createManualOrWalkInBooking(req, res, next) {
      try {
        if (!req.body.branchId) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Please select a specific location before creating a manual or walk-in booking.');
        }
        await assertBranchScope(req, req.body.branchId);
        const isWalkIn = Boolean(req.body.isWalkIn);
        const activePresetKey = req.body.presetKey ? String(req.body.presetKey).trim() : await getActivePresetKey(req.bookingAuth.tenantId);
        const result = await bookingService.createBooking(req.bookingAuth.tenantId, { ...req.body, presetKey: activePresetKey }, {
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          customerId: req.body.customerId || null,
          isWalkIn,
          idempotencyKey: req.headers['idempotency-key'] || req.body?.idempotencyKey || null,
        });
        res.status(201).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async transitionBookingStatus(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const updated = await bookingService.transitionStatus(req.bookingAuth.tenantId, id, req.body.status, {
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          reason: req.body.reason || null,
          override: Boolean(req.body.override),
        });
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async getBookingsIntegrityReport(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const listRes = await repos.booking.listBookings(tenantId, {
          branchId,
          branchIds: allowedBranchIds,
          status: 'in_progress',
          pageSize: 500,
        });
        const rows = Array.isArray(listRes?.items) ? listRes.items : Array.isArray(listRes) ? listRes : [];
        const issues = [];
        for (const b of rows) {
          const missingItems = [];
          for (const it of b.items || []) {
            if (['cancelled', 'no_show', 'completed'].includes(it.status)) continue;
            const svc = it.service_id ? await repos.catalog.getServiceById(tenantId, it.service_id) : null;
            if (svc?.requires_staff && !it.staff_id) {
              missingItems.push({ itemId: it.id, serviceName: it.service_name_snapshot || svc.name, missing: 'staff' });
            }
            if (svc?.requires_resource && !(Array.isArray(it.resources) && it.resources.length > 0)) {
              missingItems.push({ itemId: it.id, serviceName: it.service_name_snapshot || svc.name, missing: 'resource' });
            }
          }
          if (missingItems.length > 0) {
            issues.push({
              bookingId: b.id,
              referenceCode: b.reference_code,
              branchId: b.branch_id,
              status: b.status,
              customerName: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
              missingItems,
            });
          }
        }
        res.json({
          success: true,
          data: {
            checkedCount: rows.length,
            invalidInProgressCount: issues.length,
            issues,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async approveBooking(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const updated = await bookingService.transitionStatus(req.bookingAuth.tenantId, id, BOOKING_STATUS.CONFIRMED, {
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          reason: req.body.reason || 'Approved by admin',
        });
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async rejectBooking(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const updated = await bookingService.transitionStatus(req.bookingAuth.tenantId, id, BOOKING_STATUS.REJECTED, {
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          reason: req.body.reason || 'Rejected by admin',
        });
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async reassignBooking(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const requestedResourceIds = Array.isArray(req.body.resourceIds)
          ? req.body.resourceIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
          : undefined;
        if (requestedResourceIds && requestedResourceIds.length > 0) {
          const tenantResources = await repos.resource.listResources(req.bookingAuth.tenantId, {
            activeOnly: false,
            presetKey: 'all',
          });
          for (const rid of requestedResourceIds) {
            const resObj = tenantResources.find((r) => Number(r.id) === rid);
            if (!resObj) {
              throw new BookingError(404, ERROR_CODES.NOT_FOUND, `Room/resource #${rid} not found.`);
            }
            if (Number(resObj.branch_id) !== Number(existing.branch_id)) {
              throw new BookingError(
                400,
                ERROR_CODES.VALIDATION_ERROR,
                `Room/resource "${resObj.name}" belongs to a different property than this reservation.`
              );
            }
          }
        }
        const updated = await bookingService.reassignBooking(req.bookingAuth.tenantId, id, {
          itemId: req.body.itemId || null,
          staffId: req.body.staffId !== undefined ? req.body.staffId : undefined,
          resourceIds: requestedResourceIds,
          reason: req.body.reason || null,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
        });
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async recordRefund(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const result = await bookingService.recordRefund(req.bookingAuth.tenantId, id, {
          amountMinor: req.body.amountMinor,
          reason: req.body.reason || null,
          method: req.body.method || 'manual',
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
        });
        res.status(201).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async recordPayment(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const result = await bookingService.recordManualPayment(req.bookingAuth.tenantId, id, {
          amountMinor: req.body.amountMinor,
          paymentMethod: req.body.paymentMethod || 'cash',
          reference: req.body.reference || null,
          notes: req.body.notes || null,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: req.bookingAuth.user?.roles?.[0] || 'admin',
          idempotencyKey: req.headers['idempotency-key'] || req.body?.idempotencyKey || null,
          allowOverpayment: Boolean(req.body?.allowOverpayment),
        });
        res.status(201).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async getCancellationPreview(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const preview = await bookingService.getCancellationPreview(req.bookingAuth.tenantId, id);
        res.json({ success: true, data: preview });
      } catch (err) {
        next(err);
      }
    },

    async listCustomers(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const search = String(req.query.search || '').trim().toLowerCase();
        const result = await repos.booking.listBookings(tenantId, {
          branchId,
          branchIds: allowedBranchIds,
          limit: 200,
          page: 1,
        });
        const map = new Map();
        for (const b of result.items || []) {
          const key = (b.customer_email || `${b.customer_first_name}-${b.customer_phone}`).toLowerCase();
          if (!map.has(key)) {
            map.set(key, {
              id: key,
              firstName: b.customer_first_name || '',
              lastName: b.customer_last_name || '',
              fullName: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim() || 'Guest',
              email: b.customer_email || '',
              phone: b.customer_phone || '',
              totalBookings: 0,
              completedCount: 0,
              cancelledCount: 0,
              noShowCount: 0,
              totalSpentMinor: 0,
              totalPaidMinor: 0,
              outstandingMinor: 0,
              lastBookingAt: b.start_at,
              sources: new Set(),
              visitedBranchIds: new Set(),
              currency: b.currency || 'USD',
              duplicatePhone: false,
            });
          }
          const c = map.get(key);
          c.totalBookings += 1;
          if (b.branch_id) c.visitedBranchIds.add(Number(b.branch_id));
          if (b.status === 'completed') c.completedCount += 1;
          if (b.status === 'cancelled') c.cancelledCount += 1;
          if (b.status === 'no_show') c.noShowCount += 1;
          if (!['cancelled', 'rejected'].includes(b.status)) {
            const total = Number(b.total_minor || 0);
            const paid = Number(b.paid_minor || 0);
            c.totalSpentMinor += total;
            c.totalPaidMinor += paid;
            c.outstandingMinor += Math.max(0, total - paid);
          }
          if (b.booking_source) c.sources.add(b.booking_source);
          if (b.start_at && new Date(b.start_at) > new Date(c.lastBookingAt || 0)) {
            c.lastBookingAt = b.start_at;
          }
        }
        const phoneCounts = new Map();
        for (const c of map.values()) {
          const p = c.phone.replace(/\D/g, '');
          if (p.length >= 7) phoneCounts.set(p, (phoneCounts.get(p) || 0) + 1);
        }
        let customers = Array.from(map.values()).map((c) => {
          const p = c.phone.replace(/\D/g, '');
          return {
            ...c,
            sources: Array.from(c.sources),
            visitedBranchIds: Array.from(c.visitedBranchIds),
            duplicatePhone: p.length >= 7 && (phoneCounts.get(p) || 0) > 1,
          };
        });
        if (search) {
          customers = customers.filter((c) =>
            `${c.fullName} ${c.email} ${c.phone}`.toLowerCase().includes(search)
          );
        }
        customers.sort((a, b) => new Date(b.lastBookingAt || 0) - new Date(a.lastBookingAt || 0));
        res.json({ success: true, data: customers });
      } catch (err) {
        next(err);
      }
    },

    async listPaymentsAndRefunds(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const queryOpts = {
          branchId: branchId || null,
          branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
        };
        const features = resolveTenantFeatures ? await resolveTenantFeatures(tenantId) : (baseFeatures || {});
        const [providerPayments, refunds, scopedBookingsRes, allServices] = await Promise.all([
          repos.payments.listAll ? repos.payments.listAll(tenantId, queryOpts) : Promise.resolve([]),
          repos.payments.listRefundRecords ? repos.payments.listRefundRecords(tenantId, queryOpts).catch((err) => {
            if (err?.code === 'ER_NO_SUCH_TABLE') return [];
            throw err;
          }) : Promise.resolve([]),
          repos.booking.listBookings(tenantId, { branchId, branchIds: allowedBranchIds, presetKey: 'all', limit: 1000 }).catch(() => ({ items: [] })),
          repos.catalog.listServices(tenantId, { includeInactive: true, presetKey: 'all' }).catch(() => []),
        ]);
        const scopedBookings = (scopedBookingsRes?.items || []).filter((b) =>
          matchesBookingPresetScope(b, presetKey, { servicePresetMap: buildServicePresetMap(allServices || []) })
        );
        const allowedBookingIds = new Set(scopedBookings.map((b) => Number(b.id)));
        const bookingPayments = scopedBookings
          .filter((b) => Number(b.paid_minor || 0) > 0 || ['pay_at_location', 'paid', 'deposit_paid', 'partially_refunded', 'refunded'].includes(b.payment_status))
          .map((b) => ({
            id: `booking-${b.id}`,
            booking_id: b.id,
            reference_code: b.reference_code,
            branch_id: b.branch_id,
            customer_email: b.customer_email,
            booking_status: b.status,
            payment_mode: b.payment_status === 'pay_at_location' ? 'pay_at_location' : 'pay_later',
            transaction_type: 'charge',
            amount_minor: Number(b.paid_minor || b.total_minor || 0),
            currency: b.currency || 'USD',
            status: b.payment_status === 'paid' ? 'succeeded' : b.payment_status || 'pending',
            provider_name: features['payment-integration'] ? 'booking' : 'pay_at_location',
            created_at: b.created_at,
          }));
        const payments = (providerPayments || []).length ? providerPayments : bookingPayments;
        const filteredPayments =
          !presetKey || presetKey === 'all'
            ? payments
            : (payments || []).filter((p) => allowedBookingIds.has(Number(p.booking_id)));
        const filteredRefunds =
          !presetKey || presetKey === 'all'
            ? refunds
            : (refunds || []).filter((r) => allowedBookingIds.has(Number(r.booking_id)));
        res.json({ success: true, data: { payments: filteredPayments, refunds: filteredRefunds, presetKey } });
      } catch (err) {
        next(err);
      }
    },

    async exportCalendarIcs(req, res, next) {
      try {
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const list = await repos.booking.listBookings(req.bookingAuth.tenantId, {
          branchId,
          branchIds: allowedBranchIds,
          fromDate: req.query.fromDate || undefined,
          toDate: req.query.toDate || undefined,
          limit: 100,
        });
        const ics = generateIcsCalendar(
          (list.items || []).map((b) => ({
            ...b,
            booking_number: b.reference_code,
            start_utc: b.start_at,
            end_utc: b.end_at,
            customer_name: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
            items: (b.items || []).map((i) => ({
              service_name: i.service_name_snapshot,
              start_utc: i.start_at,
              end_utc: i.end_at,
            })),
          })),
          { calendarName: 'Booking Schedule Export' }
        );
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="booking-schedule.ics"');
        res.send(ics);
      } catch (err) {
        next(err);
      }
    },

    async applyPreset(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can switch the global industry preset.');
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = String(req.body.presetKey || '').trim();
        const resetFeatures = Boolean(req.body.resetFeatures);
        const customPresets = repos.core.listCustomPresets ? await repos.core.listCustomPresets(tenantId) : [];
        const preset = findPresetByKey(presetKey, customPresets);
        if (!preset) {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, `Preset "${presetKey}" not found.`);
        }
        if (preset.status === 'archived') {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Preset "${preset.name}" is archived and cannot be activated.`);
        }

        // Preserve any explicitly customized feature flags unless admin explicitly requests resetFeatures
        const dbSettings = await repos.core.getSettings(tenantId);
        const existingOverrides =
          dbSettings?.featureOverrides?.value && typeof dbSettings.featureOverrides.value === 'object'
            ? dbSettings.featureOverrides.value
            : {};
        const preservedKeys = resetFeatures ? [] : Object.keys(existingOverrides);
        const presetDefaults = PRESET_DEFAULT_FEATURES[presetKey] || (preset.basePresetKey ? PRESET_DEFAULT_FEATURES[preset.basePresetKey] : null) || preset.defaultFeatures || {};
        const effectiveFeatures = resetFeatures
          ? resolveFeatures({ ...(baseFeatures || {}), ...presetDefaults, ...(preset.defaultFeatures || {}) })
          : resolveFeatures({ ...(baseFeatures || {}), ...presetDefaults, ...existingOverrides });

        // Honor catalogInitMode for custom presets without inventing fake services
        let seedResult = { seeded: false, mode: preset.catalogInitMode || 'builtin' };
        if (!preset.isCustom) {
          seedResult = await seedPresetCatalog(repos, tenantId, presetKey);
        } else if (preset.catalogInitMode === 'clone_base' && preset.basePresetKey) {
          const baseSeed = await seedPresetCatalog(repos, tenantId, preset.basePresetKey);
          const existingCats = await repos.catalog.listCategories(tenantId, { activeOnly: false, presetKey });
          const existingSvcs = await repos.catalog.listServices(tenantId, { includeInactive: true, presetKey });
          let clonedCats = 0;
          let clonedSvcs = 0;
          if (existingCats.length === 0 && existingSvcs.length === 0) {
            const baseCats = await repos.catalog.listCategories(tenantId, { activeOnly: true, presetKey: preset.basePresetKey });
            const baseSvcs = await repos.catalog.listServices(tenantId, { includeInactive: false, presetKey: preset.basePresetKey });
            const catIdMap = new Map();
            for (const bc of baseCats) {
              const newCatId = await repos.catalog.saveCategory(tenantId, {
                preset_key: presetKey,
                category_code: `${presetKey.toUpperCase().replace(/[^A-Z0-9]/g, '_').slice(0, 12)}_${bc.category_code || bc.id}`,
                name: bc.name,
                description: bc.description || '',
                sort_order: bc.sort_order || 0,
                is_active: true,
              });
              catIdMap.set(Number(bc.id), newCatId);
              clonedCats += 1;
            }
            for (const bs of baseSvcs) {
              await repos.catalog.saveService(tenantId, {
                preset_key: presetKey,
                category_id: catIdMap.get(Number(bs.category_id)) || null,
                code: `${presetKey.toUpperCase().replace(/[^A-Z0-9]/g, '_').slice(0, 10)}_${bs.code || bs.id}`,
                name: bs.name,
                description: bs.description || '',
                duration_minutes: bs.duration_minutes,
                price_minor: bs.price_minor,
                currency: bs.currency || 'USD',
                buffer_before_minutes: bs.buffer_before_minutes || 0,
                buffer_after_minutes: bs.buffer_after_minutes || 0,
                requires_staff: bs.requires_staff !== false,
                requires_resource: Boolean(bs.requires_resource),
                variants: Array.isArray(bs.variants) ? bs.variants : [],
                addons: Array.isArray(bs.addons) ? bs.addons : [],
                status: 'active',
              });
              clonedSvcs += 1;
            }
          }
          seedResult = { seeded: true, mode: 'clone_base', basePresetKey: preset.basePresetKey, baseSeed, clonedCats, clonedSvcs };
        } else if (preset.catalogInitMode === 'custom_starter' && preset.starterCatalog) {
          const existingCats = await repos.catalog.listCategories(tenantId, { activeOnly: false, presetKey });
          let createdCats = 0;
          let createdSvcs = 0;
          if (existingCats.length === 0) {
            const catMap = new Map();
            for (const sc of preset.starterCatalog.categories || []) {
              const cid = await repos.catalog.saveCategory(tenantId, {
                preset_key: presetKey,
                category_code: sc.code || String(sc.name || 'CAT').toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24),
                name: sc.name,
                description: sc.description || '',
                is_active: true,
              });
              catMap.set(sc.name, cid);
              createdCats += 1;
            }
            for (const ss of preset.starterCatalog.services || []) {
              await repos.catalog.saveService(tenantId, {
                preset_key: presetKey,
                category_id: catMap.get(ss.categoryName) || null,
                code: ss.code || generateServiceCode(ss.name || 'SVC'),
                name: ss.name,
                description: ss.description || '',
                duration_minutes: Number(ss.duration_minutes || 60),
                price_minor: Math.round(Number(ss.price_minor || 0)),
                currency: ss.currency || 'USD',
                requires_staff: ss.requires_staff !== false,
                requires_resource: Boolean(ss.requires_resource),
                variants: Array.isArray(ss.variants) ? ss.variants : [],
                status: 'active',
              });
              createdSvcs += 1;
            }
          }
          seedResult = { seeded: true, mode: 'custom_starter', createdCats, createdSvcs };
        }

        const merged = buildSettingsFromPreset(moduleSettings, preset);
        // Never overwrite tenant's saved custom branding/themes when switching presets!
        const hasSavedCustomTheme = repos.core.getThemes
          ? (await repos.core.getThemes(tenantId).catch(() => [])).some((t) => t.scope === 'global' && t.branch_id == null)
          : false;
        const keys = [
          'industryPreset',
          'terminology',
          'bookingModels',
          'bookingSteps',
          'reservationUnit',
          'heroImage',
          'serviceModes',
          'travelBufferMinutes',
          'resourceTypes',
          'defaultVariants',
          'defaultFields',
          'workflowStatuses',
          ...(hasSavedCustomTheme ? [] : ['theme']),
        ];
        const actor = req.bookingAuth.user?.id || 'admin';
        for (const k of keys) {
          if (merged[k] !== undefined) {
            await repos.core.upsertSetting(tenantId, k, merged[k], true, actor);
          }
        }

        // Persist preset feature resolution & optionally reset custom overrides
        await repos.core.upsertSetting(tenantId, 'presetFeatures', effectiveFeatures, true, actor);
        if (resetFeatures) {
          await repos.core.upsertSetting(tenantId, 'featureOverrides', {}, false, actor);
        }
        invalidateFeatureCache?.(tenantId);

        const branches = await repos.branch.listBranches(tenantId, { activeOnly: true }).catch(() => []);
        const authUser = req.bookingAuth?.user || null;
        const userRoles = authUser
          ? Array.isArray(authUser.roles)
            ? authUser.roles
            : authUser.role
            ? [authUser.role]
            : []
          : [];
        const userPermissions = authUser
          ? typeof req.bookingAuth?.getPermissions === 'function'
            ? await req.bookingAuth.getPermissions()
            : Array.isArray(authUser.permissions)
            ? authUser.permissions
            : []
          : [];
        const adminExperience = buildAdminNavigation({
          presetKey,
          preset,
          terminology: merged.terminology,
          features: effectiveFeatures,
          bookingModels: merged.bookingModels,
          capabilities: {
            supportsMemberships: Boolean(merged.membershipsEnabled ?? true),
          },
          userRoles,
          userPermissions,
          isSuperAdmin: typeof req.bookingAuth?.isSuperAdmin === 'function' ? req.bookingAuth.isSuperAdmin() : true,
          branchCount: branches.length,
          singleLocationMode: !effectiveFeatures['multi-branch'] || branches.length <= 1,
        });

        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id,
          actorRole: 'admin',
          action: 'preset.applied',
          entityType: 'preset',
          entityId: presetKey,
          after: {
            presetKey,
            name: preset.name,
            resetFeatures,
            preservedCustomizations: preservedKeys,
            seedResult,
          },
        });
        res.json({
          success: true,
          data: {
            preset,
            appliedSettings: merged,
            effectiveFeatures,
            preservedCustomizations: preservedKeys,
            resetFeatures,
            adminExperience,
            seedResult,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async saveCustomPreset(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can create or modify custom presets.');
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = String(req.body.presetKey || '')
          .toLowerCase()
          .replace(/[^a-z0-9-_]/g, '-')
          .replace(/-+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 64);
        if (!presetKey || !req.body.name) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'presetKey and name are required.');
        }
        const status = ['draft', 'active', 'archived'].includes(req.body.status) ? req.body.status : 'active';
        const catalogInitMode = ['empty', 'clone_base', 'custom_starter'].includes(req.body.catalogInitMode)
          ? req.body.catalogInitMode
          : req.body.basePresetKey
          ? 'clone_base'
          : 'empty';
        const saved = await repos.core.saveCustomPreset(tenantId, {
          presetKey,
          name: String(req.body.name).slice(0, 140),
          description: String(req.body.description || '').slice(0, 500),
          status,
          createdBy: req.bookingAuth.user?.id || 'admin',
          config: {
            icon: req.body.icon ? String(req.body.icon).slice(0, 48) : null,
            basePresetKey: req.body.basePresetKey ? String(req.body.basePresetKey).trim() : null,
            catalogInitMode,
            starterCatalog: req.body.starterCatalog || null,
            terminology: req.body.terminology || {},
            bookingModels: req.body.bookingModels || {},
            bookingSteps: req.body.bookingSteps || ['branch', 'service', 'datetime', 'customer', 'review'],
            reservationUnit: req.body.reservationUnit || 'appointment',
            resourceTypes: req.body.resourceTypes || [],
            serviceModes: req.body.serviceModes || ['in_branch'],
            variants: req.body.variants || [],
            defaultFields: req.body.defaultFields || [],
            defaultFeatures: req.body.defaultFeatures || null,
            defaultPolicy: req.body.defaultPolicy || null,
            adminProfile: req.body.adminProfile || null,
            theme: req.body.theme || {},
          },
        });
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'preset.saved',
          entityType: 'preset',
          entityId: presetKey,
          after: { name: req.body.name, status, catalogInitMode, basePresetKey: req.body.basePresetKey || null },
        });
        const customPresets = await repos.core.listCustomPresets(tenantId);
        res.status(201).json({ success: true, data: { saved, presets: listAllPresets(customPresets) } });
      } catch (err) {
        next(err);
      }
    },

    async archiveCustomPreset(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can archive custom presets.');
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = String(req.params.presetKey || '').trim();
        const activeKey = await getActivePresetKey(tenantId);
        if (presetKey === activeKey) {
          throw new BookingError(409, ERROR_CODES.CONFLICT, 'Cannot archive the currently active preset. Switch to another preset first.');
        }
        const ok = repos.core.archiveCustomPreset ? await repos.core.archiveCustomPreset(tenantId, presetKey) : false;
        if (!ok) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Custom preset not found.');
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'preset.archived',
          entityType: 'preset',
          entityId: presetKey,
        });
        const customPresets = await repos.core.listCustomPresets(tenantId);
        res.json({ success: true, data: { archived: true, presetKey, presets: listAllPresets(customPresets) } });
      } catch (err) {
        next(err);
      }
    },

    async exportCustomPreset(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can export preset configurations.');
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = String(req.params.presetKey || '').trim();
        const customPresets = repos.core.listCustomPresets ? await repos.core.listCustomPresets(tenantId) : [];
        const preset = findPresetByKey(presetKey, customPresets);
        if (!preset) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Preset not found.');
        res.json({
          success: true,
          data: {
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            preset,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async getSetupReadiness(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const [customPresets, effectiveFeatures] = await Promise.all([
          repos.core.listCustomPresets ? repos.core.listCustomPresets(tenantId) : Promise.resolve([]),
          resolveTenantFeatures ? resolveTenantFeatures(tenantId) : Promise.resolve(baseFeatures || {}),
        ]);
        const preset = findPresetByKey(presetKey, customPresets);
        const report = await evaluateSetupReadiness({
          tenantId,
          repos,
          presetKey,
          preset,
          features: effectiveFeatures,
          paymentProvider,
          inventoryProvider,
          notificationProvider,
        });
        res.json({ success: true, data: report });
      } catch (err) {
        next(err);
      }
    },

    // Catalog
    async listCatalog(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const [categories, services, dbSettings, customPresets] = await Promise.all([
          repos.catalog.listCategories(tenantId, { activeOnly: false, presetKey }),
          repos.catalog.listServices(tenantId, { includeInactive: true, presetKey }),
          repos.core.getSettings ? repos.core.getSettings(tenantId).catch(() => ({})) : Promise.resolve({}),
          repos.core.listCustomPresets ? repos.core.listCustomPresets(tenantId).catch(() => []) : Promise.resolve([]),
        ]);
        const extMap = dbSettings?.offeringExtensions?.value || {};
        const hydratedServices = services.map((s) => {
          const ext = extMap[String(s.id)] || null;
          return ext ? { ...s, extension: ext, ...ext } : s;
        });
        const activePreset = findPresetByKey(presetKey, customPresets);
        res.json({
          success: true,
          data: {
            categories,
            services: hydratedServices,
            presetKey,
            offeringConfig: resolveOfferingConfig(presetKey, activePreset),
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async saveCategory(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can manage global service categories.');
        const tenantId = req.bookingAuth.tenantId;
        const presetKey = req.body.preset_key !== undefined ? req.body.preset_key : await getActivePresetKey(tenantId);
        let categoryCode = String(req.body.category_code || '').trim();
        if (!categoryCode && req.body.name) {
          categoryCode = String(req.body.name)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 24);
        }
        const id = await repos.catalog.saveCategory(tenantId, {
          ...req.body,
          category_code: categoryCode || null,
          preset_key: presetKey === 'multi-domain' ? null : presetKey,
        });
        res.status(201).json({ success: true, data: { id, category_code: categoryCode || null } });
      } catch (err) {
        next(err);
      }
    },

    async deleteCategory(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can delete global service categories.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'categoryId');
        const reassignToCategoryId = req.body?.reassignToCategoryId || req.query?.reassignToCategoryId || null;
        const result = await repos.catalog.deleteCategory(tenantId, id, {
          reassignToCategoryId: reassignToCategoryId ? Number(reassignToCategoryId) : null,
        });
        if (result.blocked) {
          return res.status(409).json({
            success: false,
            error: {
              code: 'CATEGORY_HAS_SERVICES',
              message: `This category contains ${result.activeServiceCount} active service(s). Reassign them before archiving.`,
              activeServiceCount: result.activeServiceCount,
            },
          });
        }
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async saveService(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can create or modify global catalog services.');
        const tenantId = req.bookingAuth.tenantId;
        const body = req.body || {};
        const activePreset = await getActivePresetKey(tenantId);
        const resolvedPresetKey =
          body.preset_key !== undefined
            ? body.preset_key
            : activePreset === 'multi-domain'
            ? null
            : activePreset;

        const isStatusOnly = Boolean(body.id && body._statusOnly);
        const rawStatus = body.status || 'active';
        const allowedStatuses = ['draft', 'active', 'inactive', 'archived'];
        const resolvedStatus = allowedStatuses.includes(rawStatus) ? rawStatus : 'active';
        const isDraft = resolvedStatus === 'draft';

        // If updating an existing record without sending all fields, load existing first
        let existingService = null;
        if (body.id) {
          existingService = await repos.catalog.getServiceById(tenantId, Number(body.id));
          if (!existingService) {
            throw new BookingError(404, ERROR_CODES.NOT_FOUND, `Service #${body.id} not found.`);
          }
        }

        const effective = existingService ? { ...existingService, ...body } : { ...body };
        if ((effective.price_minor === undefined || effective.price_minor === null) && effective.base_price_minor !== undefined && effective.base_price_minor !== null) {
          effective.price_minor = effective.base_price_minor;
        }
        const fieldErrors = {};

        // Basic Info validation (always required)
        if (!String(effective.name || '').trim()) {
          fieldErrors.name = 'Service name is required.';
        }

        const customPresetsForOffering = repos.core.listCustomPresets
          ? await repos.core.listCustomPresets(tenantId).catch(() => [])
          : [];
        const targetPresetKey = resolvedPresetKey || activePreset || 'multi-domain';
        const targetPreset = findPresetByKey(targetPresetKey, customPresetsForOffering);
        const offeringConfig = resolveOfferingConfig(targetPresetKey, targetPreset);

        // Apply sensible preset defaults when creating new offerings without explicit values
        if (!existingService) {
          if (effective.reservation_unit === undefined) effective.reservation_unit = offeringConfig.defaultUnit;
          if (effective.booking_format === undefined && effective.booking_mode === undefined) {
            effective.booking_format = offeringConfig.defaultFormat;
          }
          if (effective.duration_minutes === undefined && !offeringConfig.durationRequired) {
            effective.duration_minutes = offeringConfig.defaultDurationMinutes || 1440;
          }
        }

        const fmt = effective.booking_format || (effective.booking_mode === 'group' ? 'group_session' : effective.booking_mode === 'overnight' ? 'date_range' : 'individual');
        const isDateRange = fmt === 'date_range' || effective.booking_mode === 'overnight' || effective.reservation_unit === 'night';

        // Independent full server-side validation for active/published services
        if (!isDraft && !isStatusOnly && resolvedStatus !== 'archived') {
          if (effective.price_minor === undefined || effective.price_minor === null || Number.isNaN(Number(effective.price_minor)) || Number(effective.price_minor) < 0) {
            fieldErrors.price_minor = 'Base price must be zero or a positive amount.';
          }
          const unitCompatErrors = validateOfferingAgainstConfig(effective, offeringConfig);
          Object.assign(fieldErrors, unitCompatErrors);

          if (!isDateRange && offeringConfig.durationRequired) {
            const duration = Number(effective.duration_minutes);
            if (!Number.isFinite(duration) || duration < 5 || duration > 10080) {
              fieldErrors.duration_minutes = 'Duration must be between 5 and 10,080 minutes.';
            }
          } else if (effective.duration_minutes === undefined || effective.duration_minutes === null || effective.duration_minutes === '') {
            effective.duration_minutes = offeringConfig.defaultDurationMinutes || 1440;
          }
          if (effective.deposit_override_bps !== null && effective.deposit_override_bps !== undefined && effective.deposit_override_bps !== '') {
            const dep = Number(effective.deposit_override_bps);
            if (!Number.isFinite(dep) || dep < 0 || dep > 10000) {
              fieldErrors.deposit_override_bps = 'Deposit override must be between 0% and 100%.';
            }
          }
          if (fmt === 'group_session' || fmt === 'event') {
            const minCap = Number(effective.min_capacity ?? 1);
            const maxCap = Number(effective.max_capacity ?? 1);
            if (!Number.isFinite(maxCap) || maxCap < 1) {
              fieldErrors.max_capacity = 'Maximum capacity must be at least 1 for group sessions or events.';
            } else if (Number.isFinite(minCap) && maxCap < minCap) {
              fieldErrors.max_capacity = 'Maximum capacity cannot be less than minimum capacity.';
            }
          }
          if (isDateRange) {
            const maxAdults = body.max_adults !== undefined ? Number(body.max_adults) : null;
            const maxChildren = body.max_children !== undefined ? Number(body.max_children) : null;
            const minStay = body.min_stay_nights !== undefined && body.min_stay_nights !== '' ? Number(body.min_stay_nights) : null;
            const maxStay = body.max_stay_nights !== undefined && body.max_stay_nights !== '' ? Number(body.max_stay_nights) : null;
            if (maxAdults !== null && (!Number.isFinite(maxAdults) || maxAdults < 1)) {
              fieldErrors.max_adults = 'Maximum adults must be at least 1.';
            }
            if (maxChildren !== null && (!Number.isFinite(maxChildren) || maxChildren < 0)) {
              fieldErrors.max_children = 'Maximum children cannot be negative.';
            }
            if (minStay !== null && (!Number.isFinite(minStay) || minStay < 1)) {
              fieldErrors.min_stay_nights = 'Minimum stay must be at least 1 night.';
            }
            if (minStay !== null && maxStay !== null && maxStay < minStay) {
              fieldErrors.max_stay_nights = 'Maximum stay cannot be less than minimum stay.';
            }
          }
          const bufBefore = Number(effective.buffer_before_minutes ?? 0);
          const bufAfter = Number(effective.buffer_after_minutes ?? 0);
          if (!Number.isFinite(bufBefore) || bufBefore < 0 || !Number.isFinite(bufAfter) || bufAfter < 0) {
            fieldErrors.buffer_after_minutes = 'Buffer minutes must be zero or greater.';
          }
          if (effective.min_notice_minutes !== null && effective.min_notice_minutes !== undefined && effective.min_notice_minutes !== '') {
            if (!Number.isFinite(Number(effective.min_notice_minutes)) || Number(effective.min_notice_minutes) < 0) {
              fieldErrors.min_notice_minutes = 'Minimum notice cannot be negative.';
            }
          }
          if (effective.max_advance_days !== null && effective.max_advance_days !== undefined && effective.max_advance_days !== '') {
            if (!Number.isFinite(Number(effective.max_advance_days)) || Number(effective.max_advance_days) < 1) {
              fieldErrors.max_advance_days = 'Max advance booking must be at least 1 day.';
            }
          }
          if (fmt !== 'date_range' && fmt !== 'event' && effective.requires_staff === false && effective.requires_resource === false) {
            fieldErrors.requires_staff = 'Select at least one fulfillment requirement (Staff or Resource) for this booking format.';
          }
        } else if (isDateRange && (effective.duration_minutes === undefined || effective.duration_minutes === null || effective.duration_minutes === '')) {
          effective.duration_minutes = offeringConfig.defaultDurationMinutes || 1440;
        }

        if (Object.keys(fieldErrors).length > 0) {
          const firstMsg = Object.values(fieldErrors)[0];
          return res.status(400).json({
            success: false,
            error: {
              code: ERROR_CODES.VALIDATION_ERROR,
              message: `Cannot save ${offeringConfig.entitySingular.toLowerCase()}: ${firstMsg}`,
              fieldErrors,
            },
          });
        }

        // Auto-generate unique human-readable service code when omitted; preserve existing code on update
        let resolvedCode = String(body.code || '').trim();
        if (!resolvedCode && existingService?.code) resolvedCode = existingService.code;
        const existingServices = await repos.catalog.listServices(tenantId, {
          includeInactive: true,
          presetKey: resolvedPresetKey || 'all',
        });
        if (!resolvedCode) {
          const cats = await repos.catalog.listCategories(tenantId, { activeOnly: false, presetKey: resolvedPresetKey || 'all' });
          const matchedCat = cats.find((c) => Number(c.id) === Number(effective.category_id));
          resolvedCode = generateServiceCode({
            presetKey: resolvedPresetKey || activePreset || 'multi-domain',
            categoryName: matchedCat?.name || '',
            serviceName: effective.name || '',
            existingCodes: existingServices.map((s) => s.code),
          });
        } else {
          const conflict = existingServices.find(
            (s) => Number(s.id) !== Number(body.id || 0) && String(s.code || '').toUpperCase() === resolvedCode.toUpperCase()
          );
          if (conflict && body.strictCodeValidation) {
            throw new BookingError(409, ERROR_CODES.VALIDATION_ERROR, `Service code "${resolvedCode}" is already in use.`);
          }
        }

        const payloadToSave = {
          ...effective,
          status: resolvedStatus,
          online_visible: isDraft ? 0 : effective.online_visible,
          code: resolvedCode,
          preset_key: resolvedPresetKey,
        };
        if (body.id) {
          payloadToSave.id = Number(body.id);
        } else {
          delete payloadToSave.id;
        }
        delete payloadToSave._statusOnly;

        const id = await repos.catalog.saveService(tenantId, payloadToSave);
        if (Array.isArray(body.resourceLinks)) {
          await repos.resource.linkServiceResources(id, body.resourceLinks);
        }
        // Persist preset-specific offering extension metadata (e.g., hotel room occupancy, stay rules, amenities, rate plans)
        if (repos.core?.getSettings && repos.core?.upsertSetting) {
          const currentSettings = await repos.core.getSettings(tenantId).catch(() => ({}));
          const extMap = { ...(currentSettings?.offeringExtensions?.value || {}) };
          const { extension, touched } = extractOfferingExtension(body, extMap[String(id)] || {});
          if (touched || body.extension) {
            extMap[String(id)] = {
              ...(extMap[String(id)] || {}),
              ...(body.extension && typeof body.extension === 'object' ? body.extension : {}),
              ...extension,
            };
            await repos.core.upsertSetting(
              tenantId,
              'offeringExtensions',
              extMap,
              true,
              req.bookingAuth.user?.id || 'admin'
            );
          }
        }
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id,
          actorRole: 'admin',
          action: body.id ? 'service.updated' : 'service.created',
          entityType: 'service',
          entityId: id,
          after: { name: payloadToSave.name, code: resolvedCode, status: resolvedStatus, preset_key: resolvedPresetKey },
        });
        res.status(body.id ? 200 : 201).json({ success: true, data: { id, code: resolvedCode, status: resolvedStatus } });
      } catch (err) {
        next(err);
      }
    },

    async duplicateService(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can duplicate global catalog services.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'serviceId');
        const source = await repos.catalog.getServiceById(tenantId, id);
        if (!source) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Service not found.');
        const existingServices = await repos.catalog.listServices(tenantId, {
          includeInactive: true,
          presetKey: source.preset_key || 'all',
        });
        const newCode = generateServiceCode({
          presetKey: source.preset_key || 'multi-domain',
          categoryName: source.category_name || '',
          serviceName: `${source.name} Copy`,
          existingCodes: existingServices.map((s) => s.code),
        });
        const clone = { ...source };
        delete clone.id;
        delete clone.created_at;
        delete clone.updated_at;
        const newId = await repos.catalog.saveService(tenantId, {
          ...clone,
          name: `${source.name} (Copy)`,
          code: newCode,
          status: 'draft',
          online_visible: 0,
        });
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id,
          actorRole: 'admin',
          action: 'service.duplicated',
          entityType: 'service',
          entityId: newId,
          after: { sourceServiceId: id, code: newCode },
        });
        res.status(201).json({ success: true, data: { id: newId, code: newCode, status: 'draft' } });
      } catch (err) {
        next(err);
      }
    },

    async archiveService(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can archive global catalog services.');
        const id = validatePositiveInt(req.params.id, 'serviceId');
        await repos.catalog.archiveService(req.bookingAuth.tenantId, id);
        res.json({ success: true, data: { archived: true } });
      } catch (err) {
        next(err);
      }
    },

    // Branches & Holidays
    async listBranches(req, res, next) {
      try {
        const allowedBranchIds = await assertBranchScope(req, null);
        const [allBranches, allHolidays] = await Promise.all([
          repos.branch.listBranches(req.bookingAuth.tenantId, { activeOnly: false }),
          repos.branch.listHolidays(req.bookingAuth.tenantId, {}),
        ]);
        const branches =
          allowedBranchIds === null
            ? allBranches
            : allBranches.filter((b) => allowedBranchIds.includes(Number(b.id)));
        const holidays =
          allowedBranchIds === null
            ? allHolidays
            : allHolidays.filter((h) => h.branch_id == null || allowedBranchIds.includes(Number(h.branch_id)));
        res.json({ success: true, data: { branches, holidays } });
      } catch (err) {
        next(err);
      }
    },

    async saveBranch(req, res, next) {
      try {
        const targetId = req.body?.id ? Number(req.body.id) : null;
        if (!targetId) {
          assertGlobalAdmin(req, 'Only Super Admin can create new locations.');
        } else {
          await assertBranchScope(req, targetId);
        }
        const id = await repos.branch.saveBranch(req.bookingAuth.tenantId, req.body);
        res.status(targetId ? 200 : 201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async saveHoliday(req, res, next) {
      try {
        const holidayBranchId = req.body?.branch_id ? Number(req.body.branch_id) : null;
        if (!holidayBranchId) {
          assertGlobalAdmin(req, 'Only Super Admin can manage global business holidays.');
        } else {
          await assertBranchScope(req, holidayBranchId);
        }
        const id = await repos.branch.saveHoliday(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async deleteHoliday(req, res, next) {
      try {
        const holidayId = validatePositiveInt(req.params.id, 'holidayId');
        const allHolidays = await repos.branch.listHolidays(req.bookingAuth.tenantId, {});
        const existing = allHolidays.find((h) => Number(h.id) === holidayId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Holiday not found.');
        if (!existing.branch_id) {
          assertGlobalAdmin(req, 'Only Super Admin can delete global business holidays.');
        } else {
          await assertBranchScope(req, existing.branch_id);
        }
        await repos.branch.deleteHoliday(req.bookingAuth.tenantId, holidayId);
        res.json({ success: true, data: { deleted: true } });
      } catch (err) {
        next(err);
      }
    },

    // Staff
    async listStaff(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const allStaff = await repos.staff.listStaff(tenantId, { activeOnly: false, presetKey });
        const staff = allStaff.filter((m) => doesStaffMatchBranches(m, branchId, allowedBranchIds));
        res.json({ success: true, data: staff });
      } catch (err) {
        next(err);
      }
    },

    async saveStaff(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const body = req.body || {};
        const paramId = req.params?.id ? Number(req.params.id) : null;
        const targetId = paramId || (body.id != null && body.id !== '' ? Number(body.id) : null);
        const allowedBranchIds = getRestrictedBranchIds(req);

        let existing = null;
        if (targetId != null) {
          if (!Number.isInteger(targetId) || targetId <= 0) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid professional ID.');
          }
          const allStaff = await repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: 'all' });
          existing = allStaff.find((s) => Number(s.id) === targetId);
          if (!existing) {
            throw new BookingError(404, ERROR_CODES.NOT_FOUND, `Professional #${targetId} not found.`);
          }
          if (allowedBranchIds !== null) {
            const canEditExisting = doesStaffMatchBranches(existing, null, allowedBranchIds);
            if (!canEditExisting) {
              throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this professional.');
            }
          }
        }

        const activePreset = await getActivePresetKey(tenantId);
        const resolvedPresetKey =
          body.preset_key !== undefined
            ? body.preset_key
            : activePreset === 'multi-domain'
            ? null
            : activePreset;

        // Validate explicit branch IDs & load branch names for readable diagnostics
        const branches = await repos.branch.listBranches(tenantId, { activeOnly: false });
        const branchNameMap = new Map(branches.map((b) => [Number(b.id), b.name]));

        if (allowedBranchIds !== null) {
          if (!targetId && (!Array.isArray(body.branchIds) || body.branchIds.length === 0)) {
            throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Select at least one authorized location for this professional.');
          }
          if (Array.isArray(body.branchIds)) {
            const unauthorizedBranches = body.branchIds.map(Number).filter((bid) => !allowedBranchIds.includes(bid));
            if (unauthorizedBranches.length > 0) {
              throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Cannot assign a professional to an unauthorized location.');
            }
          }
          if (Array.isArray(body.shifts)) {
            const unauthorizedShiftBranches = body.shifts
              .map((sh) => Number(sh?.branch_id || sh?.branchId || 0))
              .filter((bid) => !bid || !allowedBranchIds.includes(bid));
            if (unauthorizedShiftBranches.length > 0) {
              throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Cannot manage shifts for an unauthorized location.');
            }
          }
        }

        if (Array.isArray(body.branchIds) && body.branchIds.length > 0) {
          const invalidBranches = body.branchIds.map(Number).filter((bid) => !branchNameMap.has(bid));
          if (invalidBranches.length > 0) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Unknown branch assignment ID(s): ${invalidBranches.join(', ')}.`);
          }
        }

        if (Array.isArray(body.shifts) && body.shifts.length > 0) {
          const conflicts = detectCrossBranchShiftConflicts(body.shifts, {
            travelBufferMinutes: Number(body.travel_buffer_minutes || 0),
            branchNameMap,
            staffName: body.display_name || null,
            includeSameBranch: true,
            includeDuplicates: true,
          });
          if (conflicts.length > 0) {
            return res.status(409).json({
              success: false,
              error: {
                code: ERROR_CODES.CONFLICT,
                message: conflicts[0].message,
                suggestion: conflicts[0].suggestion,
                conflicts,
              },
            });
          }
        }

        const savePayload = {
          ...body,
          ...(targetId ? { id: targetId } : {}),
          preset_key: resolvedPresetKey,
        };
        const id = await repos.staff.saveStaff(tenantId, savePayload);
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: targetId ? 'staff.updated' : 'staff.created',
          entityType: 'staff',
          entityId: id,
          after: {
            display_name: body.display_name,
            branchIds: body.branchIds,
            shiftCount: Array.isArray(body.shifts) ? body.shifts.length : undefined,
          },
        });
        res.status(targetId ? 200 : 201).json({ success: true, data: { id, updated: Boolean(targetId) } });
      } catch (err) {
        next(err);
      }
    },

    async getStaffIntegrityReport(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const [rawStaff, branches, bookingsResult] = await Promise.all([
          repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: presetKey || 'all' }),
          repos.branch.listBranches(tenantId, { activeOnly: false }),
          repos.booking.listBookings(tenantId, { branchId, branchIds: allowedBranchIds, limit: 100 }),
        ]);
        const allStaff = rawStaff.filter((m) => doesStaffMatchBranches(m, branchId, allowedBranchIds));
        const branchNameMap = new Map(branches.map((b) => [Number(b.id), b.name]));
        const bookings = bookingsResult.items || [];
        const bookingCountByStaff = new Map();
        for (const b of bookings) {
          for (const it of b.items || []) {
            if (it.staff_id) {
              bookingCountByStaff.set(Number(it.staff_id), (bookingCountByStaff.get(Number(it.staff_id)) || 0) + 1);
            }
          }
        }

        // Group suspected duplicate professionals by normalized name or email
        const byName = new Map();
        const byEmail = new Map();
        const shiftIssues = [];

        for (const member of allStaff) {
          const normName = String(member.display_name || '').trim().toLowerCase();
          if (normName) {
            if (!byName.has(normName)) byName.set(normName, []);
            byName.get(normName).push(member);
          }
          const normEmail = String(member.email || '').trim().toLowerCase();
          if (normEmail) {
            if (!byEmail.has(normEmail)) byEmail.set(normEmail, []);
            byEmail.get(normEmail).push(member);
          }
          const conflicts = detectCrossBranchShiftConflicts(member.shifts || [], {
            travelBufferMinutes: Number(member.travel_buffer_minutes || 0),
            branchNameMap,
            staffName: member.display_name,
            includeSameBranch: true,
            includeDuplicates: true,
          });
          if (conflicts.length > 0) {
            shiftIssues.push({
              staffId: member.id,
              displayName: member.display_name,
              branchIds: (member.branchIds || []).map(Number),
              branchNames: (member.branchIds || []).map((bid) => branchNameMap.get(Number(bid)) || `Branch #${bid}`),
              shiftCount: (member.shifts || []).length,
              bookingCount: bookingCountByStaff.get(Number(member.id)) || 0,
              conflicts,
            });
          }
        }

        const duplicateGroups = [];
        const seenGroupKeys = new Set();
        for (const [key, members] of byName.entries()) {
          if (members.length < 2) continue;
          const sig = members.map((m) => m.id).sort((a, b) => a - b).join(',');
          if (seenGroupKeys.has(sig)) continue;
          seenGroupKeys.add(sig);
          duplicateGroups.push({
            reason: `Matching name "${members[0].display_name}"`,
            key,
            records: members.map((m) => ({
              id: m.id,
              display_name: m.display_name,
              email: m.email || null,
              external_user_id: m.external_user_id || null,
              is_active: Boolean(m.is_active),
              branchIds: (m.branchIds || []).map(Number),
              branchNames: (m.branchIds || []).map((bid) => branchNameMap.get(Number(bid)) || `Branch #${bid}`),
              shiftCount: (m.shifts || []).length,
              bookingCount: bookingCountByStaff.get(Number(m.id)) || 0,
            })),
          });
        }
        for (const [key, members] of byEmail.entries()) {
          if (members.length < 2) continue;
          const sig = members.map((m) => m.id).sort((a, b) => a - b).join(',');
          if (seenGroupKeys.has(sig)) continue;
          seenGroupKeys.add(sig);
          duplicateGroups.push({
            reason: `Matching email "${key}"`,
            key,
            records: members.map((m) => ({
              id: m.id,
              display_name: m.display_name,
              email: m.email || null,
              external_user_id: m.external_user_id || null,
              is_active: Boolean(m.is_active),
              branchIds: (m.branchIds || []).map(Number),
              branchNames: (m.branchIds || []).map((bid) => branchNameMap.get(Number(bid)) || `Branch #${bid}`),
              shiftCount: (m.shifts || []).length,
              bookingCount: bookingCountByStaff.get(Number(m.id)) || 0,
            })),
          });
        }

        res.json({
          success: true,
          data: {
            presetKey,
            totalStaff: allStaff.length,
            duplicateGroups,
            shiftIssues,
            hasIssues: duplicateGroups.length > 0 || shiftIssues.length > 0,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async repairStaffShifts(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const staffId = validatePositiveInt(req.params.id, 'staffId');
        const keepBranchId = req.body?.keepBranchId ? Number(req.body.keepBranchId) : null;
        const allStaff = await repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: 'all' });
        const member = allStaff.find((s) => Number(s.id) === staffId);
        if (!member) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Professional not found.');
        const allowedBranchIds = getRestrictedBranchIds(req);
        if (allowedBranchIds !== null && !doesStaffMatchBranches(member, null, allowedBranchIds)) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this professional.');
        }

        const branches = await repos.branch.listBranches(tenantId, { activeOnly: false });
        const branchNameMap = new Map(branches.map((b) => [Number(b.id), b.name]));
        const targetBranchId = keepBranchId || Number((member.branchIds || [])[0] || 0);
        if (!targetBranchId || !branchNameMap.has(targetBranchId)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'A valid target branch is required to repair shifts.');
        }
        await assertBranchScope(req, targetBranchId);

        // Keep unique shifts at target branch; remove exact duplicate rows
        const seen = new Set();
        const repairedShifts = [];
        for (const sh of member.shifts || []) {
          if (Number(sh.branch_id) !== targetBranchId) continue;
          const sig = `${sh.branch_id}|${sh.day_of_week}|${String(sh.start_time).slice(0, 5)}|${String(sh.end_time).slice(0, 5)}|${sh.is_overnight ? 1 : 0}`;
          if (seen.has(sig)) continue;
          seen.add(sig);
          repairedShifts.push(sh);
        }

        const remainingConflicts = detectCrossBranchShiftConflicts(repairedShifts, {
          travelBufferMinutes: Number(member.travel_buffer_minutes || 0),
          branchNameMap,
          staffName: member.display_name,
        });
        if (remainingConflicts.length > 0) {
          return res.status(409).json({
            success: false,
            error: {
              code: ERROR_CODES.CONFLICT,
              message: `Manual adjustment required after branch filter: ${remainingConflicts[0].message}`,
              conflicts: remainingConflicts,
            },
          });
        }

        await repos.staff.saveStaff(tenantId, {
          ...member,
          id: staffId,
          branchIds: [targetBranchId],
          shifts: repairedShifts,
        });
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'staff.shifts_repaired',
          entityType: 'staff',
          entityId: staffId,
          after: {
            keptBranchId: targetBranchId,
            beforeShiftCount: (member.shifts || []).length,
            afterShiftCount: repairedShifts.length,
          },
        });
        res.json({
          success: true,
          data: {
            id: staffId,
            keptBranchId: targetBranchId,
            keptBranchName: branchNameMap.get(targetBranchId),
            removedShiftCount: (member.shifts || []).length - repairedShifts.length,
            remainingShiftCount: repairedShifts.length,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async getStaffEffectiveServices(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const staffId = validatePositiveInt(req.params.id, 'staffId');
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const [allStaff, services, categories] = await Promise.all([
          repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: 'all' }),
          repos.catalog.listServices(tenantId, { includeInactive: true, presetKey }),
          repos.catalog.listCategories(tenantId, { activeOnly: false, presetKey }),
        ]);
        const member = allStaff.find((s) => Number(s.id) === staffId);
        if (!member) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Professional not found.');
        const allowedBranchIds = await assertBranchScope(req, branchId);
        if (allowedBranchIds !== null && !doesStaffMatchBranches(member, null, allowedBranchIds)) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this professional.');
        }
        const catMap = new Map(categories.map((c) => [Number(c.id), c.name]));
        const enrichedServices = services.map((sv) => ({
          ...sv,
          category_name: catMap.get(Number(sv.category_id)) || null,
        }));
        const preview = buildEffectiveServicesPreview(member, enrichedServices, { branchId });
        res.json({
          success: true,
          data: {
            staffId,
            displayName: member.display_name,
            branchId,
            eligibleCount: preview.filter((p) => p.eligible).length,
            totalServices: preview.length,
            services: preview,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async getStaffImpact(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const staffId = validatePositiveInt(req.params.id, 'staffId');
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const allStaff = await repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: 'all' });
        const member = allStaff.find((s) => Number(s.id) === staffId);
        if (!member) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Professional not found.');
        if (allowedBranchIds !== null && !doesStaffMatchBranches(member, null, allowedBranchIds)) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this professional.');
        }
        const nowIso = new Date().toISOString().slice(0, 10);
        const result = await repos.booking.listBookings(tenantId, {
          branchId,
          branchIds: allowedBranchIds,
          staffId,
          fromDate: nowIso,
          limit: 100,
        });
        const upcoming = (result.items || []).filter(
          (b) => !['cancelled', 'rejected', 'completed', 'no_show'].includes(b.status)
        );
        res.json({
          success: true,
          data: {
            staffId,
            upcomingCount: upcoming.length,
            bookings: upcoming.slice(0, 20).map((b) => ({
              id: b.id,
              reference_code: b.reference_code,
              branch_id: b.branch_id,
              start_at: b.start_at,
              status: b.status,
              customer_name: `${b.customer_first_name || ''} ${b.customer_last_name || ''}`.trim(),
            })),
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async addStaffTimeOff(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const staffId = validatePositiveInt(req.params.id, 'staffId');
        const { start_date, end_date, start_time = null, end_time = null, branch_id = null, reason = null, status = 'approved' } = req.body || {};
        if (!start_date || !end_date) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'start_date and end_date are required.');
        }
        const allowedBranchIds = await assertBranchScope(req, branch_id ? Number(branch_id) : null);
        const allStaff = await repos.staff.listStaff(tenantId, { activeOnly: false, presetKey: 'all' });
        const member = allStaff.find((s) => Number(s.id) === staffId);
        if (!member) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Professional not found.');
        if (allowedBranchIds !== null && !doesStaffMatchBranches(member, null, allowedBranchIds)) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this professional.');
        }
        const id = await repos.staff.addTimeOff(staffId, {
          branch_id: branch_id ? Number(branch_id) : null,
          start_date,
          end_date,
          start_time,
          end_time,
          reason: reason ? String(reason).slice(0, 240) : null,
          status: ['approved', 'pending', 'rejected'].includes(status) ? status : 'approved',
        });
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    // Resources & Blocks
    async listResources(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(tenantId);
        const [allResources, blocks, settings] = await Promise.all([
          repos.resource.listResources(tenantId, { branchId: branchId || null, activeOnly: false, presetKey }),
          repos.resource.listBlocks(tenantId, {
            branchId: branchId || null,
            branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
          }),
          repos.core.getSettings ? repos.core.getSettings(tenantId) : Promise.resolve({}),
        ]);
        const rawHk = settings?.roomHousekeeping?.value ?? settings?.roomHousekeeping;
        const hkMap = rawHk && typeof rawHk === 'object' ? rawHk : {};
        const rawBlockMeta = settings?.availabilityBlockMeta?.value ?? settings?.availabilityBlockMeta;
        const blockMetaMap = rawBlockMeta && typeof rawBlockMeta === 'object' ? rawBlockMeta : {};
        const scopedResources =
          branchId || allowedBranchIds === null
            ? allResources
            : allResources.filter((r) => isEntityInBranchScope(r.branch_id, allowedBranchIds));
        const resources = scopedResources.map((r) => {
          const hk = hkMap[String(r.id)] || null;
          const isOutOfOrder = ['maintenance', 'out_of_order'].includes(String(r.status || '').toLowerCase());
          return {
            ...r,
            housekeeping_status: isOutOfOrder ? 'out_of_order' : hk?.status || 'clean',
            housekeeping_meta: hk,
          };
        });
        const enrichedBlocks = blocks.map((b) => {
          const meta = blockMetaMap[String(b.id)] || {};
          return {
            ...b,
            category: meta.category || 'other',
            notes: meta.notes || null,
            room_type_id: meta.roomTypeId || null,
            batch_id: meta.batchId || null,
            block_quantity: meta.quantity || 1,
          };
        });
        res.json({ success: true, data: { resources, blocks: enrichedBlocks } });
      } catch (err) {
        next(err);
      }
    },

    async saveResource(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        if (!req.body?.branch_id) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Please select a location before saving a resource.');
        }
        await assertBranchScope(req, Number(req.body.branch_id));
        if (req.body?.id) {
          const allRes = await repos.resource.listResources(tenantId, { activeOnly: false, presetKey: 'all' });
          const existing = allRes.find((r) => Number(r.id) === Number(req.body.id));
          if (existing) await assertBranchScope(req, existing.branch_id);
        }
        const activePreset = await getActivePresetKey(tenantId);
        const resolvedPresetKey =
          req.body.preset_key !== undefined
            ? req.body.preset_key
            : activePreset === 'multi-domain'
            ? null
            : activePreset;
        const id = await repos.resource.saveResource(tenantId, { ...req.body, preset_key: resolvedPresetKey });
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async updateResourceHousekeeping(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const resourceId = validatePositiveInt(req.params.id, 'resourceId');
        const allRes = await repos.resource.listResources(tenantId, { activeOnly: false, presetKey: 'all' });
        const resource = allRes.find((r) => Number(r.id) === resourceId);
        if (!resource) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Room/resource not found.');
        await assertBranchScope(req, resource.branch_id);

        const ALLOWED = ['clean', 'dirty', 'inspecting', 'out_of_order'];
        const nextStatus = String(req.body?.status || '').trim().toLowerCase();
        if (!ALLOWED.includes(nextStatus)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Housekeeping status must be one of: ${ALLOWED.join(', ')}.`);
        }
        const note = req.body?.note ? String(req.body.note).slice(0, 300) : null;
        const actor = String(req.bookingAuth.user?.id || req.bookingAuth.user?.email || 'front_desk');
        const settings = (await repos.core.getSettings?.(tenantId)) || {};
        const rawHk = settings?.roomHousekeeping?.value ?? settings?.roomHousekeeping;
        const hkMap = rawHk && typeof rawHk === 'object' ? { ...rawHk } : {};
        const previous = hkMap[String(resourceId)]?.status || 'clean';
        hkMap[String(resourceId)] = {
          status: nextStatus,
          note,
          updatedAt: new Date().toISOString(),
          updatedBy: actor,
        };
        await repos.core.upsertSetting(tenantId, 'roomHousekeeping', hkMap, false, actor);

        // Keep operational status independent unless explicitly toggled
        if (typeof req.body?.operationalStatus === 'string' && ['active', 'maintenance', 'out_of_order'].includes(req.body.operationalStatus)) {
          await repos.resource.saveResource(tenantId, { ...resource, status: req.body.operationalStatus });
        }

        if (repos.core.appendAuditLog) {
          await repos.core.appendAuditLog({
            tenantId,
            branchId: resource.branch_id,
            actorUserId: actor,
            actorRole: req.bookingAuth.user?.roles?.[0] || 'staff',
            action: 'resource.housekeeping.updated',
            entityType: 'resource',
            entityId: resourceId,
            before: { housekeepingStatus: previous },
            after: { housekeepingStatus: nextStatus, note },
          });
        }

        res.json({
          success: true,
          data: { resourceId, housekeeping_status: nextStatus, housekeeping_meta: hkMap[String(resourceId)] },
        });
      } catch (err) {
        next(err);
      }
    },

    async createAvailabilityBlock(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        if (!req.body?.branch_id) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Please select a location before creating a block.');
        }
        const branchId = validatePositiveInt(req.body.branch_id, 'branch_id');
        await assertBranchScope(req, branchId);

        const startAt = req.body.start_at ? new Date(req.body.start_at) : null;
        const endAt = req.body.end_at ? new Date(req.body.end_at) : null;
        if (!startAt || !endAt || Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Valid start and end dates/times are required for a block.');
        }
        if (startAt.getTime() >= endAt.getTime()) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Block end date/time must be after the start date/time.');
        }

        const ALLOWED_CATEGORIES = ['maintenance', 'renovation', 'deep_cleaning', 'out_of_order', 'group_allocation', 'owner_use', 'other'];
        const category = ALLOWED_CATEGORIES.includes(String(req.body.category || '').toLowerCase())
          ? String(req.body.category).toLowerCase()
          : 'other';
        const reason = String(req.body.reason || category.replace(/_/g, ' ')).trim().slice(0, 250);
        const notes = req.body.notes ? String(req.body.notes).trim().slice(0, 500) : null;
        const targetType = String(req.body.target_type || 'resource');
        const acknowledgeConflicts = Boolean(req.body.acknowledgeConflicts);
        const actor = String(req.bookingAuth.user?.id || 'admin');

        // Resolve target IDs: single target, or N rooms within a room type
        let targetIds = [];
        let roomTypeId = null;
        let quantity = 1;
        if (targetType === 'room_type' || (targetType === 'resource' && req.body.room_type_id && !req.body.target_id)) {
          roomTypeId = validatePositiveInt(req.body.room_type_id || req.body.target_id, 'room_type_id');
          quantity = Math.max(1, Number(req.body.quantity || 1));
          const candidateRooms = await repos.resource.listResources(tenantId, {
            branchId,
            serviceId: roomTypeId,
            activeOnly: false,
            presetKey: 'all',
          });
          if (candidateRooms.length < quantity) {
            throw new BookingError(
              400,
              ERROR_CODES.VALIDATION_ERROR,
              `Cannot block ${quantity} room(s): only ${candidateRooms.length} room(s) exist for this room type at the selected property.`
            );
          }
          // Prefer rooms without active conflicting bookings during the window
          const overlaps = (await repos.booking.findOverlappingItems?.({ tenantId, branchId, startAt: startAt.toISOString(), endAt: endAt.toISOString() })) || [];
          const busyIds = new Set();
          for (const ov of overlaps) {
            for (const rr of ov.resources || []) busyIds.add(Number(rr.resource_id || rr.id));
          }
          const freeCandidates = candidateRooms.filter((r) => !busyIds.has(Number(r.id)));
          const picked = freeCandidates.length >= quantity ? freeCandidates.slice(0, quantity) : candidateRooms.slice(0, quantity);
          targetIds = picked.map((r) => Number(r.id));
        } else if (targetType === 'branch') {
          targetIds = [branchId];
        } else {
          const targetId = req.body.target_id ? validatePositiveInt(req.body.target_id, 'target_id') : null;
          if (!targetId) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Select a room, resource, or staff member to block.');
          }
          if (targetType === 'resource') {
            const allRes = await repos.resource.listResources(tenantId, { activeOnly: false, presetKey: 'all' });
            const resObj = allRes.find((r) => Number(r.id) === targetId);
            if (!resObj) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Selected room/resource was not found.');
            if (Number(resObj.branch_id) !== branchId) {
              throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected room/resource does not belong to the chosen property.');
            }
          }
          targetIds = [targetId];
        }

        const effectiveTargetType = targetType === 'room_type' ? 'resource' : targetType;
        const startIso = req.body.start_at;
        const endIso = req.body.end_at;

        // Check existing reservation conflicts (NEVER silently cancel existing bookings)
        const overlappingItems =
          (await repos.booking.findOverlappingItems?.({
            tenantId,
            branchId,
            startAt: startIso,
            endAt: endIso,
          })) || [];

        const conflictingBookings = overlappingItems.filter((item) => {
          if (effectiveTargetType === 'branch') return true;
          if (effectiveTargetType === 'staff') return targetIds.includes(Number(item.staff_id));
          if (effectiveTargetType === 'resource') {
            const resList = Array.isArray(item.resources) ? item.resources : [];
            return resList.some((rr) => targetIds.includes(Number(rr.resource_id || rr.id)));
          }
          return false;
        });

        if (conflictingBookings.length > 0 && !acknowledgeConflicts) {
          throw new BookingError(
            409,
            ERROR_CODES.SLOT_UNAVAILABLE,
            `This block overlaps ${conflictingBookings.length} active reservation(s). Existing bookings will not be cancelled automatically. Resolve or relocate them first, or acknowledge the conflict explicitly.`,
            {
              conflictingBookings: conflictingBookings.map((c) => ({
                bookingId: c.booking_id,
                itemId: c.id,
                serviceName: c.service_name_snapshot,
                startAt: c.start_at || c.occupied_start_at,
                endAt: c.end_at || c.occupied_end_at,
                status: c.booking_status || c.status,
              })),
            }
          );
        }

        // Detect overlapping existing blocks (informational warning)
        const existingBlocks = await repos.resource.listBlocks(tenantId, { branchId, startAt: startIso, endAt: endIso });
        const overlappingBlocks = existingBlocks.filter(
          (b) =>
            b.target_type === effectiveTargetType &&
            (effectiveTargetType === 'branch' || targetIds.includes(Number(b.target_id)))
        );

        const batchId = targetIds.length > 1 ? `blk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` : null;
        const createdIds = [];
        for (const tid of targetIds) {
          const id = await repos.resource.createBlock(tenantId, {
            branch_id: branchId,
            target_type: effectiveTargetType,
            target_id: tid,
            start_at: startIso,
            end_at: endIso,
            reason,
            created_by: actor,
          });
          createdIds.push(id);
        }

        // Persist category/notes metadata without schema migration
        if (repos.core?.upsertSetting) {
          const settings = (await repos.core.getSettings?.(tenantId)) || {};
          const rawMeta = settings?.availabilityBlockMeta?.value ?? settings?.availabilityBlockMeta;
          const metaMap = rawMeta && typeof rawMeta === 'object' ? { ...rawMeta } : {};
          for (const bid of createdIds) {
            metaMap[String(bid)] = { category, notes, roomTypeId, batchId, quantity: targetIds.length, updatedAt: new Date().toISOString() };
          }
          await repos.core.upsertSetting(tenantId, 'availabilityBlockMeta', metaMap, false, actor);
        }

        if (repos.core?.appendAuditLog) {
          await repos.core.appendAuditLog({
            tenantId,
            branchId,
            actorUserId: actor,
            actorRole: req.bookingAuth.user?.roles?.[0] || 'admin',
            action: 'availability_block.created',
            entityType: 'block',
            entityId: createdIds[0],
            before: null,
            after: { ids: createdIds, targetType: effectiveTargetType, targetIds, category, reason, startAt: startIso, endAt: endIso, acknowledgedConflicts: conflictingBookings.length },
          });
        }

        res.status(201).json({
          success: true,
          data: {
            id: createdIds[0],
            ids: createdIds,
            affectedTargets: targetIds,
            overlappingBlocks: overlappingBlocks.map((b) => ({ id: b.id, target_id: b.target_id, start_at: b.start_at, end_at: b.end_at, reason: b.reason })),
            conflictingBookingCount: conflictingBookings.length,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async updateAvailabilityBlock(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const blockId = validatePositiveInt(req.params.id, 'blockId');
        const allBlocks = await repos.resource.listBlocks(tenantId, {});
        const existing = allBlocks.find((b) => Number(b.id) === blockId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Block not found.');
        await assertBranchScope(req, existing.branch_id);

        const nextBranchId = req.body.branch_id ? validatePositiveInt(req.body.branch_id, 'branch_id') : Number(existing.branch_id);
        await assertBranchScope(req, nextBranchId);
        const nextTargetType = String(req.body.target_type || existing.target_type);
        const nextTargetId = req.body.target_id !== undefined ? validatePositiveInt(req.body.target_id, 'target_id') : Number(existing.target_id);
        const nextStart = req.body.start_at || existing.start_at;
        const nextEnd = req.body.end_at || existing.end_at;
        const startDate = new Date(nextStart);
        const endDate = new Date(nextEnd);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate.getTime() >= endDate.getTime()) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Block end date/time must be after the start date/time.');
        }

        if (nextTargetType === 'resource') {
          const allRes = await repos.resource.listResources(tenantId, { activeOnly: false, presetKey: 'all' });
          const resObj = allRes.find((r) => Number(r.id) === nextTargetId);
          if (!resObj) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Selected room/resource was not found.');
          if (Number(resObj.branch_id) !== nextBranchId) {
            throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected room/resource does not belong to the chosen property.');
          }
        }

        const overlappingItems =
          (await repos.booking.findOverlappingItems?.({
            tenantId,
            branchId: nextBranchId,
            startAt: nextStart,
            endAt: nextEnd,
          })) || [];
        const conflictingBookings = overlappingItems.filter((item) => {
          if (nextTargetType === 'branch') return true;
          if (nextTargetType === 'staff') return Number(item.staff_id) === nextTargetId;
          if (nextTargetType === 'resource') {
            return (item.resources || []).some((rr) => Number(rr.resource_id || rr.id) === nextTargetId);
          }
          return false;
        });
        if (conflictingBookings.length > 0 && !req.body.acknowledgeConflicts) {
          throw new BookingError(
            409,
            ERROR_CODES.SLOT_UNAVAILABLE,
            `Updated block window overlaps ${conflictingBookings.length} active reservation(s). Existing bookings are preserved.`,
            {
              conflictingBookings: conflictingBookings.map((c) => ({
                bookingId: c.booking_id,
                itemId: c.id,
                serviceName: c.service_name_snapshot,
                startAt: c.start_at || c.occupied_start_at,
                endAt: c.end_at || c.occupied_end_at,
              })),
            }
          );
        }

        const nextReason = req.body.reason !== undefined ? String(req.body.reason).trim().slice(0, 250) : existing.reason;
        await repos.resource.updateBlock(tenantId, blockId, {
          branch_id: nextBranchId,
          target_type: nextTargetType,
          target_id: nextTargetId,
          start_at: nextStart,
          end_at: nextEnd,
          reason: nextReason,
        });

        const actor = String(req.bookingAuth.user?.id || 'admin');
        if (repos.core?.upsertSetting && (req.body.category !== undefined || req.body.notes !== undefined)) {
          const settings = (await repos.core.getSettings?.(tenantId)) || {};
          const rawMeta = settings?.availabilityBlockMeta?.value ?? settings?.availabilityBlockMeta;
          const metaMap = rawMeta && typeof rawMeta === 'object' ? { ...rawMeta } : {};
          const prevMeta = metaMap[String(blockId)] || {};
          metaMap[String(blockId)] = {
            ...prevMeta,
            category: req.body.category !== undefined ? String(req.body.category).toLowerCase() : prevMeta.category || 'other',
            notes: req.body.notes !== undefined ? String(req.body.notes).slice(0, 500) : prevMeta.notes || null,
            updatedAt: new Date().toISOString(),
          };
          await repos.core.upsertSetting(tenantId, 'availabilityBlockMeta', metaMap, false, actor);
        }

        res.json({
          success: true,
          data: {
            id: blockId,
            branch_id: nextBranchId,
            target_type: nextTargetType,
            target_id: nextTargetId,
            start_at: nextStart,
            end_at: nextEnd,
            reason: nextReason,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async deleteAvailabilityBlock(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const blockId = validatePositiveInt(req.params.id, 'blockId');
        const allBlocks = await repos.resource.listBlocks(tenantId, {});
        const existing = allBlocks.find((b) => Number(b.id) === blockId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Block not found.');
        await assertBranchScope(req, existing.branch_id);
        await repos.resource.deleteBlock(tenantId, blockId);
        if (repos.core?.upsertSetting) {
          const settings = (await repos.core.getSettings?.(tenantId)) || {};
          const rawMeta = settings?.availabilityBlockMeta?.value ?? settings?.availabilityBlockMeta;
          if (rawMeta && rawMeta[String(blockId)]) {
            const metaMap = { ...rawMeta };
            delete metaMap[String(blockId)];
            await repos.core.upsertSetting(tenantId, 'availabilityBlockMeta', metaMap, false, String(req.bookingAuth.user?.id || 'admin'));
          }
        }
        res.json({ success: true, data: { deleted: true } });
      } catch (err) {
        next(err);
      }
    },

    // Groups, Packages, Waitlist, Coupons
    async saveGroupSession(req, res, next) {
      try {
        if (!req.body?.branch_id) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Please select a location for the group session.');
        }
        await assertBranchScope(req, Number(req.body.branch_id));
        const id = await repos.groups.saveSession(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async listGroupParticipants(req, res, next) {
      try {
        const sessionId = validatePositiveInt(req.params.sessionId, 'sessionId');
        if (repos.groups?.listSessions) {
          const sessions = await repos.groups.listSessions(req.bookingAuth.tenantId, {});
          const sess = sessions.find((s) => Number(s.id) === sessionId);
          if (sess?.branch_id) await assertBranchScope(req, sess.branch_id);
        }
        const participants = await repos.groups.listParticipants(sessionId);
        res.json({ success: true, data: participants });
      } catch (err) {
        next(err);
      }
    },

    async updateParticipantAttendance(req, res, next) {
      try {
        const sessionId = validatePositiveInt(req.params.sessionId, 'sessionId');
        if (repos.groups?.listSessions) {
          const sessions = await repos.groups.listSessions(req.bookingAuth.tenantId, {});
          const sess = sessions.find((s) => Number(s.id) === sessionId);
          if (sess?.branch_id) await assertBranchScope(req, sess.branch_id);
        }
        const list = await groupService.markAttendance(
          req.bookingAuth.tenantId,
          sessionId,
          validatePositiveInt(req.params.participantId, 'participantId'),
          req.body.attendanceStatus
        );
        res.json({ success: true, data: list });
      } catch (err) {
        next(err);
      }
    },

    async listPackages(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const includeArchived = req.query.includeArchived === 'true' || req.query.includeArchived === '1';
        const activePresetKey = req.query.presetKey ? String(req.query.presetKey) : await getActivePresetKey(tenantId);
        const includeLegacy = req.query.includeLegacy === 'true' || req.query.includeLegacy === '1';
        const allPkgs = await repos.packages.listPackages(tenantId, {
          activeOnly: false,
          includeArchived,
        });
        const services = await repos.catalog.listServices(tenantId, { includeInactive: true, includeArchived: true }).catch(() => []);
        const servicePresetMap = buildServicePresetMap(services);
        const shouldFilterPreset = activePresetKey && activePresetKey !== 'all' && activePresetKey !== 'multi-domain';
        const pkgs = allPkgs.filter((p) => {
          const pkgBranch = p.branch_id ?? null;
          if (branchId && pkgBranch != null && Number(pkgBranch) !== branchId) return false;
          if (allowedBranchIds !== null && pkgBranch != null && !allowedBranchIds.includes(Number(pkgBranch))) return false;
          if (shouldFilterPreset) {
            const pk = p.preset_key || null;
            if (pk) {
              if (pk !== activePresetKey) return false;
            } else {
              const linkedSvcIds = Array.isArray(p.services)
                ? p.services.map((s) => Number(s.service_id ?? s.id)).filter(Boolean)
                : p.service_id
                ? [Number(p.service_id)]
                : [];
              if (linkedSvcIds.length > 0) {
                const anyMatch = linkedSvcIds.some((sid) => servicePresetMap.get(sid) === activePresetKey);
                const anyKnownOther = linkedSvcIds.some((sid) => {
                  const spk = servicePresetMap.get(sid);
                  return spk && spk !== activePresetKey;
                });
                if (!anyMatch && anyKnownOther) return false;
                if (!anyMatch && !includeLegacy && activePresetKey !== 'legacy') return false;
              } else if (!includeLegacy && activePresetKey !== 'legacy') {
                return false;
              }
            }
          }
          return true;
        });
        res.json({ success: true, data: pkgs });
      } catch (err) {
        next(err);
      }
    },

    async getPackageById(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'packageId');
        const pkg = repos.packages.getPackageById
          ? await repos.packages.getPackageById(req.bookingAuth.tenantId, id)
          : (await repos.packages.listPackages(req.bookingAuth.tenantId, { activeOnly: false, includeArchived: true })).find((p) => Number(p.id) === id);
        if (!pkg) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Package not found.');
        const impact = repos.packages.getPackageImpact
          ? await repos.packages.getPackageImpact(req.bookingAuth.tenantId, id)
          : { totalPurchases: 0, activeEntitlements: 0, remainingCredits: 0, redeemedCredits: 0, canHardDelete: true };
        res.json({ success: true, data: { ...pkg, impact } });
      } catch (err) {
        next(err);
      }
    },

    async getPackageImpact(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'packageId');
        const impact = repos.packages.getPackageImpact
          ? await repos.packages.getPackageImpact(req.bookingAuth.tenantId, id)
          : { packageId: id, totalPurchases: 0, activeEntitlements: 0, remainingCredits: 0, redeemedCredits: 0, canHardDelete: true };
        res.json({ success: true, data: impact });
      } catch (err) {
        next(err);
      }
    },

    async savePackage(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const body = req.body || {};
        const pkgBranchId = body.branch_id ? Number(body.branch_id) : null;
        if (!pkgBranchId) {
          assertGlobalAdmin(req, 'Only Super Admin can manage global packages.');
        } else {
          await assertBranchScope(req, pkgBranchId);
        }
        const paramId = req.params?.id ? Number(req.params.id) : null;
        const targetId = paramId || (body.id != null && body.id !== '' ? Number(body.id) : null);

        if (!String(body.name || '').trim()) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Package name is required.');
        }
        if (body.price_minor === undefined || Number.isNaN(Number(body.price_minor)) || Number(body.price_minor) < 0) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Package price must be zero or a positive amount.');
        }
        const items = Array.isArray(body.items) ? body.items.filter((i) => i && i.service_id) : [];
        const serviceIds = Array.isArray(body.serviceIds) ? body.serviceIds.filter(Boolean) : [...new Set(items.map((i) => Number(i.service_id)))];
        if (items.length === 0 && serviceIds.length === 0) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Include at least one service in the package.');
        }
        const allocSum = items.reduce((s, i) => s + Number(i.allocation_bps || 0), 0);
        if (items.length > 0 && allocSum > 10000) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Revenue allocation weights cannot exceed 100% (currently ${(allocSum / 100).toFixed(1)}%).`);
        }

        const code = String(body.code || body.name)
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32);

        const id = await repos.packages.savePackage(tenantId, {
          ...body,
          ...(targetId ? { id: targetId } : {}),
          code: code || `PKG-${Date.now().toString(36).toUpperCase()}`,
          serviceIds,
          items,
        });
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: targetId ? 'package.updated' : 'package.created',
          entityType: 'package',
          entityId: id,
          after: { name: body.name, code, price_minor: body.price_minor, itemCount: items.length },
        });
        res.status(targetId ? 200 : 201).json({ success: true, data: { id, updated: Boolean(targetId) } });
      } catch (err) {
        next(err);
      }
    },

    async duplicatePackage(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'packageId');
        const source = repos.packages.getPackageById
          ? await repos.packages.getPackageById(tenantId, id)
          : (await repos.packages.listPackages(tenantId, { activeOnly: false, includeArchived: true })).find((p) => Number(p.id) === id);
        if (!source) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Package not found.');
        if (!source.branch_id) {
          assertGlobalAdmin(req, 'Only Super Admin can duplicate global packages.');
        } else {
          await assertBranchScope(req, Number(source.branch_id));
        }
        const copyCode = `${String(source.code || 'PKG').slice(0, 22)}-COPY-${Math.floor(Math.random() * 900 + 100)}`;
        const sourceCopy = { ...source };
        delete sourceCopy.id;
        const newId = await repos.packages.savePackage(tenantId, {
          ...sourceCopy,
          name: `${source.name} (Copy)`,
          code: copyCode,
          is_active: false,
          status: 'inactive',
          serviceIds: (source.services || []).map((s) => Number(s.service_id)),
          items: (source.items || []).map((it) => {
            const itemCopy = { ...it };
            delete itemCopy.id;
            return itemCopy;
          }),
        });
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'package.duplicated',
          entityType: 'package',
          entityId: newId,
          after: { sourcePackageId: id, code: copyCode },
        });
        res.status(201).json({ success: true, data: { id: newId, code: copyCode, status: 'inactive' } });
      } catch (err) {
        next(err);
      }
    },

    async updatePackageStatus(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can change package availability status.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'packageId');
        const status = ['active', 'inactive', 'archived'].includes(req.body?.status)
          ? req.body.status
          : req.body?.is_active ? 'active' : 'inactive';
        const result = repos.packages.setPackageStatus
          ? await repos.packages.setPackageStatus(tenantId, id, { status, is_active: status === 'active' })
          : null;
        if (!result) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Package not found.');
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: `package.${status}`,
          entityType: 'package',
          entityId: id,
          after: result,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async deletePackage(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can delete packages.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'packageId');
        const result = repos.packages.deletePackage
          ? await repos.packages.deletePackage(tenantId, id)
          : { deleted: false, blocked: true, impact: { totalPurchases: 1, canHardDelete: false } };
        if (result.blocked) {
          return res.status(409).json({
            success: false,
            error: {
              code: ERROR_CODES.CONFLICT,
              message: `Cannot permanently delete this package because ${result.impact.totalPurchases} customer entitlement(s) reference it. Archive it instead to preserve purchase and redemption history.`,
              impact: result.impact,
            },
          });
        }
        if (!result.deleted) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Package not found.');
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'package.deleted',
          entityType: 'package',
          entityId: id,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async listWaitlist(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const activePresetKey = req.query.presetKey ? String(req.query.presetKey) : await getActivePresetKey(tenantId);
        const includeLegacy = req.query.includeLegacy === 'true' || req.query.includeLegacy === '1';
        const rawList = await repos.waitlist.listEntries(tenantId, {
          branchId: branchId || null,
          branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
        });
        const shouldFilterPreset = activePresetKey && activePresetKey !== 'all' && activePresetKey !== 'multi-domain';
        const list = shouldFilterPreset
          ? await (async () => {
              const services = await repos.catalog.listServices(tenantId, { includeInactive: true, includeArchived: true }).catch(() => []);
              const servicePresetMap = buildServicePresetMap(services);
              return (rawList || []).filter((entry) => {
                const pk = entry.preset_key || (entry.service_id ? servicePresetMap.get(Number(entry.service_id)) : null) || null;
                if (pk) return pk === activePresetKey;
                return includeLegacy || activePresetKey === 'legacy';
              });
            })()
          : rawList;
        res.json({ success: true, data: list });
      } catch (err) {
        next(err);
      }
    },

    async notifyWaitlist(req, res, next) {
      try {
        const restricted = getRestrictedBranchIds(req);
        if (req.body?.branchId) {
          await assertBranchScope(req, Number(req.body.branchId));
        } else if (restricted !== null) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Please specify an authorized branchId when notifying the waitlist.');
        }
        const notified = await waitlistService.notifyNextWaitlistCandidate(req.bookingAuth.tenantId, req.body);
        res.json({ success: true, data: notified });
      } catch (err) {
        next(err);
      }
    },

    async listCoupons(req, res, next) {
      try {
        const list = await repos.discounts.listCoupons(req.bookingAuth.tenantId);
        res.json({ success: true, data: list });
      } catch (err) {
        next(err);
      }
    },

    async saveCoupon(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can manage global coupons and promo codes.');
        const id = await repos.discounts.saveCoupon(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    // Settings, Policies, Templates, Audit, Reports
    async getSettingsAndPolicies(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const allowedBranchIds = await assertBranchScope(req, null);
        const requestedBranchId = req.query.branchId ? Number(req.query.branchId) : null;
        if (requestedBranchId) await assertBranchScope(req, requestedBranchId);
        const [settings, allPolicies, customFields, templates, auditLogs, branchSettings] = await Promise.all([
          repos.core.getSettings(tenantId),
          repos.core.listPolicies(tenantId),
          repos.core.listCustomFields(tenantId),
          repos.notifications.listTemplates(tenantId).catch(() => []),
          repos.core.listAuditLogs(tenantId, { limit: 40 }),
          repos.core.listBranchSettings
            ? repos.core.listBranchSettings(tenantId, allowedBranchIds).catch(() => ({}))
            : Promise.resolve({}),
        ]);
        const policies =
          allowedBranchIds === null
            ? allPolicies
            : allPolicies.filter((p) => p.branch_id == null || allowedBranchIds.includes(Number(p.branch_id)));
        const safeSettings =
          allowedBranchIds === null
            ? settings
            : Object.fromEntries(Object.entries(settings || {}).filter(([k]) => k !== 'adminAccessDirectory'));
        const branchConfigPolicy = readBranchConfigPolicy(settings);
        res.json({
          success: true,
          data: {
            settings: safeSettings,
            policies,
            customFields,
            templates,
            auditLogs,
            branchSettings,
            branchConfigPolicy,
            overridableKeys: BRANCH_OVERRIDABLE_SETTING_KEYS,
            activeBranchId: requestedBranchId,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async saveSetting(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const key = String(req.body.key || '');
        const branchId = req.body.branchId ? Number(req.body.branchId) : null;
        const actor = req.bookingAuth.user?.id || 'admin';
        if (key === 'branchConfigPolicy') {
          assertGlobalAdmin(req, 'Only Super Admin can change branch configuration permissions.');
          await repos.core.upsertSetting(tenantId, key, normalizeBranchConfigPolicy(req.body.value), false, actor);
          res.json({ success: true, data: { saved: true } });
          return;
        }
        if (branchId) {
          await assertBranchScope(req, branchId);
          const hq = await repos.core.getSettings(tenantId);
          const policy = readBranchConfigPolicy(hq);
          if (!BRANCH_OVERRIDABLE_SETTING_KEYS.includes(key)) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, `The "${key}" setting cannot be overridden per branch.`);
          }
          if (!isBranchOverrideAllowed(policy, key)) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, `HQ has locked the "${key}" setting for branch overrides.`);
          }
          if (!repos.core.upsertBranchSetting) {
            throw new BookingError(500, ERROR_CODES.INTERNAL_ERROR, 'Branch settings storage is unavailable.');
          }
          await repos.core.upsertBranchSetting(tenantId, branchId, key, req.body.value, req.body.isPublic !== false, actor);
          res.json({ success: true, data: { saved: true, branchId, key } });
          return;
        }
        if (GLOBAL_ONLY_SETTING_KEYS.has(key) || BRANCH_OVERRIDABLE_SETTING_KEYS.includes(key) || getRestrictedBranchIds(req) !== null) {
          assertGlobalAdmin(req, `Only Super Admin can modify the HQ "${key}" setting.`);
        }
        await repos.core.upsertSetting(
          tenantId,
          key,
          req.body.value,
          req.body.isPublic !== false,
          actor
        );
        if (key === 'featureOverrides' || key === 'presetFeatures' || key === 'features') {
          invalidateFeatureCache?.(tenantId);
        }
        if (key === 'roleAssignments' || key === 'adminAccessDirectory') {
          req.bookingAuth.invalidateRbacCache?.();
        }
        res.json({ success: true, data: { saved: true } });
      } catch (err) {
        next(err);
      }
    },

    async resetSetting(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const key = String(req.body.key || '');
        const branchId = req.body.branchId ? Number(req.body.branchId) : null;
        if (!branchId) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'branchId is required to reset a branch override.');
        }
        await assertBranchScope(req, branchId);
        if (!BRANCH_OVERRIDABLE_SETTING_KEYS.includes(key)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `The "${key}" setting cannot be reset per branch.`);
        }
        if (getRestrictedBranchIds(req) !== null) {
          const hq = await repos.core.getSettings(tenantId);
          const policy = readBranchConfigPolicy(hq);
          if (!isBranchOverrideAllowed(policy, key)) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, `HQ has locked the "${key}" setting for branch overrides.`);
          }
        }
        if (!repos.core.deleteBranchSetting) {
          throw new BookingError(500, ERROR_CODES.INTERNAL_ERROR, 'Branch settings storage is unavailable.');
        }
        await repos.core.deleteBranchSetting(tenantId, branchId, key);
        res.json({ success: true, data: { reset: true, branchId, key } });
      } catch (err) {
        next(err);
      }
    },

    async savePolicy(req, res, next) {
      try {
        const body = req.body || {};
        const name = String(body.name || '').trim();
        if (!name) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Policy name is required.');
        }
        const policyBranchId = body.branch_id ? Number(body.branch_id) : null;
        if (!policyBranchId) {
          assertGlobalAdmin(req, 'Only Super Admin can edit global default policies.');
        } else {
          await assertBranchScope(req, policyBranchId);
        }
        const clampInt = (v, min, max, fallback) => {
          const n = Number(v);
          if (!Number.isFinite(n)) return fallback;
          return Math.min(max, Math.max(min, Math.round(n)));
        };
        const sanitized = {
          ...(body.id ? { id: Number(body.id) } : {}),
          name,
          branch_id: policyBranchId,
          service_id: body.service_id ? Number(body.service_id) : null,
          auto_confirm: body.auto_confirm !== undefined ? Boolean(body.auto_confirm) : true,
          min_notice_minutes: clampInt(body.min_notice_minutes, 0, 43200, 60),
          max_advance_days: clampInt(body.max_advance_days, 1, 730, 90),
          slot_interval_minutes: clampInt(body.slot_interval_minutes, 5, 240, 15),
          hold_ttl_seconds: clampInt(body.hold_ttl_seconds, 60, 3600, 600),
          allow_reschedule: body.allow_reschedule !== undefined ? Boolean(body.allow_reschedule) : true,
          reschedule_deadline_hours: clampInt(body.reschedule_deadline_hours, 0, 720, 12),
          max_reschedules: clampInt(body.max_reschedules, 0, 100, 3),
          allow_cancellation: body.allow_cancellation !== undefined ? Boolean(body.allow_cancellation) : true,
          cancellation_deadline_hours: clampInt(body.cancellation_deadline_hours, 0, 720, 24),
          late_cancellation_fee_bps: clampInt(body.late_cancellation_fee_bps, 0, 10000, 0),
          require_cancel_approval: Boolean(body.require_cancel_approval),
          restore_package_credit_on_cancel: body.restore_package_credit_on_cancel !== undefined ? Boolean(body.restore_package_credit_on_cancel) : true,
          allow_simultaneous_multi_service: Boolean(body.allow_simultaneous_multi_service),
          advance_payment_mode: ['none', 'percentage', 'fixed', 'full'].includes(body.advance_payment_mode)
            ? body.advance_payment_mode
            : Number(body.deposit_bps || 0) > 0
            ? 'percentage'
            : 'none',
          deposit_bps: clampInt(body.deposit_bps, 0, 10000, 0),
          deposit_fixed_minor: clampInt(body.deposit_fixed_minor, 0, 100000000, 0),
          deposit_calculation_base: ['before_tax_discount', 'after_discount', 'after_tax_discount'].includes(body.deposit_calculation_base)
            ? body.deposit_calculation_base
            : 'after_tax_discount',
          deposit_min_minor: body.deposit_min_minor != null && body.deposit_min_minor !== '' ? clampInt(body.deposit_min_minor, 0, 100000000, 0) : null,
          deposit_max_minor: body.deposit_max_minor != null && body.deposit_max_minor !== '' ? clampInt(body.deposit_max_minor, 0, 100000000, 0) : null,
          allow_pay_at_location: body.allow_pay_at_location !== undefined ? Boolean(body.allow_pay_at_location) : true,
          allow_cash_for_deposit: Boolean(body.allow_cash_for_deposit),
          deposit_refundable: body.deposit_refundable !== undefined ? Boolean(body.deposit_refundable) : true,
          no_show_fee_bps: clampInt(body.no_show_fee_bps, 0, 10000, 0),
          reschedule_fee_minor: clampInt(body.reschedule_fee_minor, 0, 100000000, 0),
          refund_deadline_hours: clampInt(body.refund_deadline_hours, 0, 720, 24),
          tax_bps: clampInt(body.tax_bps, 0, 10000, 0),
          reminder_intervals_json: Array.isArray(body.reminder_intervals_json) ? body.reminder_intervals_json : [24, 1],
          is_default: Boolean(body.is_default),
        };
        const id = await repos.core.savePolicy(req.bookingAuth.tenantId, sanitized);
        await repos.core.appendAuditLog({
          tenantId: req.bookingAuth.tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: sanitized.id ? 'policy.updated' : 'policy.created',
          entityType: 'policy',
          entityId: id,
          after: sanitized,
        });
        res.status(sanitized.id ? 200 : 201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async deletePolicy(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'policyId');
        const all = await repos.core.listPolicies(req.bookingAuth.tenantId);
        const target = all.find((p) => Number(p.id) === Number(id));
        if (!target) {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Policy not found.');
        }
        if (!target.branch_id) {
          assertGlobalAdmin(req, 'Only Super Admin can delete global policies.');
        } else {
          await assertBranchScope(req, target.branch_id);
        }
        if (all.length <= 1) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'At least one booking policy must remain configured.');
        }
        if (target.is_default) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Cannot delete the active default policy. Set another policy as default first.');
        }
        await repos.core.deletePolicy(req.bookingAuth.tenantId, id);
        await repos.core.appendAuditLog({
          tenantId: req.bookingAuth.tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'policy.deleted',
          entityType: 'policy',
          entityId: id,
          before: { name: target.name },
        });
        res.json({ success: true, data: { deleted: true, id } });
      } catch (err) {
        next(err);
      }
    },

    async saveCustomField(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can modify global custom fields.');
        await repos.core.upsertCustomField(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { saved: true } });
      } catch (err) {
        next(err);
      }
    },

    async saveNotificationTemplate(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can modify global notification templates.');
        await repos.notifications.upsertTemplate(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { saved: true } });
      } catch (err) {
        next(err);
      }
    },

    async getBranchImpact(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'branchId');
        const branch = await repos.branch.getBranchById(tenantId, id);
        if (!branch) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Location not found.');
        await assertBranchScope(req, id);
        const impact = operationsService?.checkBranchArchiveImpact
          ? await operationsService.checkBranchArchiveImpact(tenantId, id)
          : { canArchive: true, canDeactivate: true, isLastActiveBranch: false, unresolvedCount: 0, bookings: [] };
        res.json({ success: true, data: impact });
      } catch (err) {
        next(err);
      }
    },

    async setBranchStatus(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can change location lifecycle status.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'branchId');
        const branch = await repos.branch.getBranchById(tenantId, id);
        if (!branch) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Location not found.');
        const nextStatus = String(req.body?.status || '').trim().toLowerCase();
        if (!['active', 'inactive', 'archived'].includes(nextStatus)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Status must be active, inactive, or archived.');
        }
        if (nextStatus !== 'active') {
          const impact = operationsService?.checkBranchArchiveImpact
            ? await operationsService.checkBranchArchiveImpact(tenantId, id)
            : { canArchive: true, canDeactivate: true, isLastActiveBranch: false, unresolvedCount: 0, bookings: [] };
          if (!impact.canArchive) {
            const msg = impact.isLastActiveBranch
              ? `Cannot ${nextStatus === 'archived' ? 'archive' : 'deactivate'} "${branch.name}" because it is the last active location.`
              : `Cannot ${nextStatus === 'archived' ? 'archive' : 'deactivate'} "${branch.name}" while ${impact.unresolvedCount} upcoming booking(s) remain unresolved.`;
            return res.status(409).json({
              success: false,
              error: {
                code: ERROR_CODES.BRANCH_HAS_UPCOMING_BOOKINGS,
                message: msg,
                impact,
              },
            });
          }
        }
        const isActiveVal = nextStatus === 'active' ? 1 : 0;
        await repos.branch.saveBranch(tenantId, { ...branch, is_active: isActiveVal, status: nextStatus });
        await repos.core.appendAuditLog({
          tenantId,
          branchId: id,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: `branch.${nextStatus}`,
          entityType: 'branch',
          entityId: id,
        });
        res.json({ success: true, data: { id, status: nextStatus, is_active: isActiveVal } });
      } catch (err) {
        next(err);
      }
    },

    async archiveBranch(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can archive locations.');
        const tenantId = req.bookingAuth.tenantId;
        const id = validatePositiveInt(req.params.id, 'branchId');
        const branch = await repos.branch.getBranchById(tenantId, id);
        if (!branch) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Location not found.');
        const impact = operationsService?.checkBranchArchiveImpact
          ? await operationsService.checkBranchArchiveImpact(tenantId, id)
          : { canArchive: true, isLastActiveBranch: false, unresolvedCount: 0, bookings: [] };
        if (!impact.canArchive) {
          const msg = impact.isLastActiveBranch
            ? `Cannot archive "${branch.name}" because it is the last active location.`
            : `Cannot archive "${branch.name}" while ${impact.unresolvedCount} upcoming booking(s) remain unresolved.`;
          return res.status(409).json({
            success: false,
            error: {
              code: ERROR_CODES.BRANCH_HAS_UPCOMING_BOOKINGS,
              message: msg,
              impact,
            },
          });
        }
        await repos.branch.saveBranch(tenantId, { ...branch, is_active: 0, status: 'archived' });
        await repos.core.appendAuditLog({
          tenantId,
          branchId: id,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'branch.archived',
          entityType: 'branch',
          entityId: id,
        });
        res.json({ success: true, data: { archived: true, id } });
      } catch (err) {
        next(err);
      }
    },

    async getServiceImpact(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'serviceId');
        const impact = await operationsService.checkServiceArchiveImpact(req.bookingAuth.tenantId, id);
        res.json({ success: true, data: impact });
      } catch (err) {
        next(err);
      }
    },

    async updateBookingItemStatus(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const itemId = validatePositiveInt(req.params.itemId, 'itemId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const updated = await operationsService.updateVisitItemStatus(req.bookingAuth.tenantId, bookingId, itemId, {
          status: req.body.status,
          staffNotes: req.body.notes,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          reason: req.body.reason || null,
          override: Boolean(req.body.override),
        });
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async previewBookingChange(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const preview = await operationsService.previewBookingChange(req.bookingAuth.tenantId, bookingId, {
          items: req.body.items || [],
          couponCode: req.body.couponCode ?? null,
          tipMinor: req.body.tipMinor || 0,
        });
        res.json({ success: true, data: preview });
      } catch (err) {
        next(err);
      }
    },

    async commitBookingChange(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const result = await operationsService.commitBookingChange(req.bookingAuth.tenantId, bookingId, {
          items: req.body.items || [],
          couponCode: req.body.couponCode ?? null,
          tipMinor: req.body.tipMinor || 0,
          reason: req.body.reason || 'Booking modified by staff',
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async recordItemRefund(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const itemId = validatePositiveInt(req.params.itemId, 'itemId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const updated = await operationsService.recordRefundAllocation(req.bookingAuth.tenantId, bookingId, itemId, {
          amountMinor: req.body.amountMinor,
          reason: req.body.reason || 'Item-level refund',
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
        });
        res.status(201).json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },

    async getBookingHistory(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const presetKey = req.query.presetKey ? String(req.query.presetKey).trim() : await getActivePresetKey(req.bookingAuth.tenantId);
        if (!matchesBookingPresetScope(existing, presetKey)) {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        }
        const [ledgerEntries, changeHistory] = await Promise.all([
          repos.ledger?.listEntries ? repos.ledger.listEntries(req.bookingAuth.tenantId, { bookingId, limit: 100 }) : Promise.resolve([]),
          repos.changeHistory?.listByBooking ? repos.changeHistory.listByBooking(req.bookingAuth.tenantId, bookingId) : Promise.resolve([]),
        ]);
        res.json({
          success: true,
          data: {
            statusHistory: existing.statusHistory || [],
            ledgerEntries,
            changeHistory,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async listOutstandingDues(req, res, next) {
      try {
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const dues = await operationsService.listOutstandingDues(req.bookingAuth.tenantId, {
          branchId: branchId || null,
          branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
          search: req.query.search || '',
        });
        res.json({ success: true, data: dues });
      } catch (err) {
        next(err);
      }
    },

    async waiveDue(req, res, next) {
      try {
        const bookingId = validatePositiveInt(req.params.bookingId, 'bookingId');
        const existing = await repos.booking.getBookingById(req.bookingAuth.tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);
        const result = await operationsService.waiveDue(req.bookingAuth.tenantId, bookingId, {
          amountMinor: req.body.amountMinor,
          feeType: req.body.feeType || 'due_balance',
          reason: req.body.reason,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
        });
        res.status(201).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },

    async listLedger(req, res, next) {
      try {
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const entries = repos.ledger?.listEntries
          ? await repos.ledger.listEntries(req.bookingAuth.tenantId, {
              branchId: branchId || null,
              branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
              bookingId: req.query.bookingId ? Number(req.query.bookingId) : null,
              entryType: req.query.entryType || null,
              limit: Number(req.query.limit || 200),
            })
          : [];
        res.json({ success: true, data: entries });
      } catch (err) {
        next(err);
      }
    },

    async listWaivers(req, res, next) {
      try {
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const waivers = repos.ledger?.listWaivers
          ? await repos.ledger.listWaivers(req.bookingAuth.tenantId, {
              branchId: branchId || null,
              branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
              limit: 200,
            })
          : [];
        res.json({ success: true, data: waivers });
      } catch (err) {
        next(err);
      }
    },

    async listMemberships(req, res, next) {
      try {
        const rows = repos.memberships?.listMemberships
          ? await repos.memberships.listMemberships(req.bookingAuth.tenantId, { activeOnly: false })
          : [];
        res.json({ success: true, data: rows });
      } catch (err) {
        next(err);
      }
    },

    async saveMembership(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can manage membership plans.');
        if (!req.body.name) throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Membership plan name is required.');
        const code = req.body.code || `MEM-${String(req.body.name).toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 16)}-${Math.floor(Math.random() * 900 + 100)}`;
        const id = await repos.memberships.saveMembership(req.bookingAuth.tenantId, { ...req.body, code });
        res.status(201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async listCustomerMemberships(req, res, next) {
      try {
        const rows = repos.memberships?.listCustomerMemberships
          ? await repos.memberships.listCustomerMemberships(req.bookingAuth.tenantId, {
              customerEmail: req.query.customerEmail || null,
            })
          : [];
        res.json({ success: true, data: rows });
      } catch (err) {
        next(err);
      }
    },

    async assignCustomerMembership(req, res, next) {
      try {
        const saved = await repos.memberships.assignCustomerMembership(req.bookingAuth.tenantId, req.body);
        res.status(201).json({ success: true, data: { id: saved } });
      } catch (err) {
        next(err);
      }
    },

    async getRolePermissions(req, res, next) {
      try {
        const matrix = repos.rbac?.getRolePermissions
          ? await repos.rbac.getRolePermissions(req.bookingAuth.tenantId)
          : { ...DEFAULT_ROLE_PERMISSIONS };
        res.json({ success: true, data: matrix });
      } catch (err) {
        next(err);
      }
    },

    async saveRolePermissions(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can modify role permissions.');
        const roleKey = String(req.body.roleKey || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '');
        if (!/^[a-z][a-z0-9_]{1,48}$/.test(roleKey)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Role key must start with a letter and contain only lowercase letters, numbers, or underscores.');
        }
        const rawPerms = Array.isArray(req.body.permissions) ? req.body.permissions : null;
        if (!rawPerms) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'permissions array is required.');
        }
        let permissions = [...new Set(rawPerms.map((p) => String(p || '').trim()).filter(Boolean))];
        if (roleKey === 'super_admin' && !permissions.includes('*')) {
          permissions = ['*'];
        }
        await repos.rbac.saveRolePermissions(req.bookingAuth.tenantId, roleKey, permissions, req.bookingAuth.user?.id || 'admin');
        req.bookingAuth.invalidateRbacCache?.();
        await repos.core.appendAuditLog({
          tenantId: req.bookingAuth.tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'rbac.updated',
          entityType: 'role',
          entityId: roleKey,
          after: { permissions },
        });
        res.json({ success: true, data: { roleKey, permissions } });
      } catch (err) {
        next(err);
      }
    },

    async deleteRolePermissions(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can delete custom roles.');
        const roleKey = String(req.params.roleKey || '').trim().toLowerCase();
        if (!/^[a-z][a-z0-9_]{1,48}$/.test(roleKey)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid role key.');
        }
        if (Object.prototype.hasOwnProperty.call(DEFAULT_ROLE_PERMISSIONS, roleKey)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Built-in system roles cannot be deleted. You can edit their permissions instead.');
        }
        const deleted = repos.rbac?.deleteRolePermissions
          ? await repos.rbac.deleteRolePermissions(req.bookingAuth.tenantId, roleKey)
          : false;
        if (!deleted) {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Custom role not found.');
        }
        req.bookingAuth.invalidateRbacCache?.();
        await repos.core.appendAuditLog({
          tenantId: req.bookingAuth.tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'rbac.deleted',
          entityType: 'role',
          entityId: roleKey,
        });
        res.json({ success: true, data: { deleted: true, roleKey } });
      } catch (err) {
        next(err);
      }
    },

    async listAdminAccessUsers(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can manage administrator and staff branch assignments.');
        const tenantId = req.bookingAuth.tenantId;
        const settings = (await repos.core.getSettings(tenantId)) || {};
        const dir = Array.isArray(settings.adminAccessDirectory?.value)
          ? settings.adminAccessDirectory.value
          : Array.isArray(settings.adminAccessDirectory)
          ? settings.adminAccessDirectory
          : [];
        const safeUsers = dir.map((u) => ({
          email: String(u.email || '').trim().toLowerCase(),
          name: String(u.name || '').trim(),
          roleKey: String(u.roleKey || 'staff').trim(),
          branchIds: Array.isArray(u.branchIds) ? u.branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [],
          permissions: Array.isArray(u.permissions) ? u.permissions.map(String) : [],
          isActive: u.isActive !== false,
          updatedAt: u.updatedAt || null,
          updatedBy: u.updatedBy || null,
        }));
        res.json({ success: true, data: safeUsers });
      } catch (err) {
        next(err);
      }
    },

    async saveAdminAccessUser(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can assign roles and branches.');
        const tenantId = req.bookingAuth.tenantId;
        const body = req.body || {};
        const email = String(body.email || '').trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'A valid email address is required.');
        }
        const roleKey = String(body.roleKey || body.role || 'branch_admin').trim().toLowerCase();
        if (!/^[a-z][a-z0-9_]{1,48}$/.test(roleKey)) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid role key.');
        }
        const callerIsSuper = await req.bookingAuth.hasRole(['super_admin']);
        if (roleKey === 'super_admin' && !callerIsSuper) {
          throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Only a Super Admin can grant the super_admin role.');
        }
        const branches = await repos.branch.listBranches(tenantId, { activeOnly: false });
        const validBranchSet = new Set(branches.map((b) => Number(b.id)));
        const branchIds = Array.isArray(body.branchIds)
          ? [...new Set(body.branchIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
          : [];
        const unknownBranches = branchIds.filter((bid) => !validBranchSet.has(bid));
        if (unknownBranches.length > 0) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, `Unknown location ID(s): ${unknownBranches.join(', ')}.`);
        }
        if (['branch_admin', 'branch_manager', 'receptionist', 'moderator', 'staff'].includes(roleKey) && branchIds.length === 0) {
          throw new BookingError(400, ERROR_CODES.BRANCH_REQUIRED, 'Assign at least one location for a branch-scoped role.');
        }
        const name = String(body.name || email.split('@')[0]).trim().slice(0, 120);
        const permissions = Array.isArray(body.permissions)
          ? [...new Set(body.permissions.map((p) => String(p || '').trim()).filter(Boolean))]
          : [];
        const isActive = body.isActive !== false;
        const actor = req.bookingAuth.user?.id || 'admin';
        const settings = (await repos.core.getSettings(tenantId)) || {};
        const currentDir = Array.isArray(settings.adminAccessDirectory?.value)
          ? [...settings.adminAccessDirectory.value]
          : Array.isArray(settings.adminAccessDirectory)
          ? [...settings.adminAccessDirectory]
          : [];
        const record = {
          email,
          name,
          roleKey,
          branchIds: roleKey === 'super_admin' ? [] : branchIds,
          permissions,
          isActive,
          updatedAt: new Date().toISOString(),
          updatedBy: actor,
        };
        const idx = currentDir.findIndex((u) => String(u?.email || '').trim().toLowerCase() === email);
        if (idx >= 0) {
          currentDir[idx] = record;
        } else {
          currentDir.push(record);
        }
        await repos.core.upsertSetting(tenantId, 'adminAccessDirectory', currentDir, false, actor);
        const syncedAssignments = Object.fromEntries(
          currentDir.filter((u) => u && u.email && u.isActive !== false).map((u) => [String(u.email).toLowerCase(), u.roleKey])
        );
        await repos.core.upsertSetting(tenantId, 'roleAssignments', syncedAssignments, false, actor);
        req.bookingAuth.invalidateRbacCache?.();
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: actor,
          actorRole: callerIsSuper ? 'super_admin' : 'admin',
          action: idx >= 0 ? 'rbac.user_updated' : 'rbac.user_created',
          entityType: 'rbac_user',
          entityId: email,
          after: { email, name, roleKey, branchIds: record.branchIds, isActive },
        });
        res.status(idx >= 0 ? 200 : 201).json({ success: true, data: record });
      } catch (err) {
        next(err);
      }
    },

    async deleteAdminAccessUser(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can remove access assignments.');
        const tenantId = req.bookingAuth.tenantId;
        const email = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
        if (!email) throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Email is required.');
        const callerEmail = String(req.bookingAuth.user?.email || '').trim().toLowerCase();
        if (callerEmail && callerEmail === email) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'You cannot remove your own access assignment.');
        }
        const actor = req.bookingAuth.user?.id || 'admin';
        const settings = (await repos.core.getSettings(tenantId)) || {};
        const currentDir = Array.isArray(settings.adminAccessDirectory?.value)
          ? settings.adminAccessDirectory.value
          : Array.isArray(settings.adminAccessDirectory)
          ? settings.adminAccessDirectory
          : [];
        const nextDir = currentDir.filter((u) => String(u?.email || '').trim().toLowerCase() !== email);
        if (nextDir.length === currentDir.length) {
          throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Access assignment not found.');
        }
        await repos.core.upsertSetting(tenantId, 'adminAccessDirectory', nextDir, false, actor);
        const syncedAssignments = Object.fromEntries(
          nextDir.filter((u) => u && u.email && u.isActive !== false).map((u) => [String(u.email).toLowerCase(), u.roleKey])
        );
        await repos.core.upsertSetting(tenantId, 'roleAssignments', syncedAssignments, false, actor);
        req.bookingAuth.invalidateRbacCache?.();
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: actor,
          actorRole: 'admin',
          action: 'rbac.user_deleted',
          entityType: 'rbac_user',
          entityId: email,
        });
        res.json({ success: true, data: { deleted: true, email } });
      } catch (err) {
        next(err);
      }
    },

    async getDashboardOverview(req, res, next) {
      try {
        if (!dashboardService) {
          throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Booking reports/dashboard module is not installed.');
        }
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const tenantId = req.bookingAuth.tenantId;
        const [presetKey, features] = await Promise.all([
          getActivePresetKey(tenantId),
          resolveTenantFeatures ? resolveTenantFeatures(tenantId) : Promise.resolve(baseFeatures || {}),
        ]);
        const data = await dashboardService.getOverview(tenantId, {
          presetKey,
          features,
          filters: {
            branchId,
            branchIds: allowedBranchIds,
            categoryId: req.query.categoryId ? Number(req.query.categoryId) : null,
            serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
            staffId: req.query.staffId ? Number(req.query.staffId) : null,
            resourceId: req.query.resourceId ? Number(req.query.resourceId) : null,
            bookingSource: req.query.bookingSource || null,
            datePreset: req.query.datePreset || 'all',
            fromDate: req.query.fromDate || null,
            toDate: req.query.toDate || null,
          },
        });
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },

    async getDashboardDrilldown(req, res, next) {
      try {
        if (!dashboardService) {
          throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Booking reports/dashboard module is not installed.');
        }
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const tenantId = req.bookingAuth.tenantId;
        const features = resolveTenantFeatures ? await resolveTenantFeatures(tenantId) : (baseFeatures || {});
        const data = await dashboardService.getDrilldown(tenantId, {
          type: String(req.query.type || 'bookings'),
          page: req.query.page ? Number(req.query.page) : 1,
          limit: req.query.limit ? Number(req.query.limit) : 15,
          status: req.query.status || null,
          date: req.query.date || null,
          features,
          filters: {
            branchId,
            branchIds: allowedBranchIds,
            categoryId: req.query.categoryId ? Number(req.query.categoryId) : null,
            serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
            staffId: req.query.staffId ? Number(req.query.staffId) : null,
            resourceId: req.query.resourceId ? Number(req.query.resourceId) : null,
            bookingSource: req.query.bookingSource || null,
            datePreset: req.query.datePreset || 'all',
            fromDate: req.query.fromDate || null,
            toDate: req.query.toDate || null,
          },
        });
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },

    async getReports(req, res, next) {
      try {
        if (!reportService) {
          throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Booking reports module is not installed.');
        }
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const report = await reportService.getDashboardReport(req.bookingAuth.tenantId, {
          branchId: branchId || (allowedBranchIds?.length === 1 ? allowedBranchIds[0] : null),
          branchIds: !branchId && allowedBranchIds?.length ? allowedBranchIds : null,
          serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
          staffId: req.query.staffId ? Number(req.query.staffId) : null,
          bookingSource: req.query.bookingSource || null,
          fromDate: req.query.fromDate || null,
          toDate: req.query.toDate || null,
        });
        res.json({ success: true, data: report });
      } catch (err) {
        next(err);
      }
    },

    async exportReportsCsv(req, res, next) {
      try {
        if (!reportService) {
          throw new BookingError(403, ERROR_CODES.FEATURE_DISABLED, 'Booking reports module is not installed.');
        }
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const csv = await reportService.exportBookingsCsv(req.bookingAuth.tenantId, {
          branchId: branchId || (allowedBranchIds?.length === 1 ? allowedBranchIds[0] : null),
          branchIds: !branchId && allowedBranchIds?.length ? allowedBranchIds : null,
          serviceId: req.query.serviceId ? Number(req.query.serviceId) : null,
          staffId: req.query.staffId ? Number(req.query.staffId) : null,
          bookingSource: req.query.bookingSource || null,
          fromDate: req.query.fromDate || null,
          toDate: req.query.toDate || null,
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="bookings-export.csv"');
        res.send(csv);
      } catch (err) {
        next(err);
      }
    },

    async listPricingRules(req, res, next) {
      try {
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const allRows = repos.discounts?.listAllPricingRules
          ? await repos.discounts.listAllPricingRules(req.bookingAuth.tenantId)
          : [];
        const rows = allRows.filter((r) => {
          if (branchId && r.branch_id != null && Number(r.branch_id) !== branchId) return false;
          if (allowedBranchIds !== null && r.branch_id != null && !allowedBranchIds.includes(Number(r.branch_id))) return false;
          return true;
        });
        res.json({ success: true, data: rows });
      } catch (err) {
        next(err);
      }
    },

    async savePricingRule(req, res, next) {
      try {
        const body = req.body || {};
        if (!body.name || !String(body.name).trim()) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Pricing rule name is required.');
        }
        const ruleBranchId = body.branch_id ? Number(body.branch_id) : null;
        if (!ruleBranchId) {
          assertGlobalAdmin(req, 'Only Super Admin can manage global pricing rules.');
        } else {
          await assertBranchScope(req, ruleBranchId);
        }
        const id = await repos.discounts.savePricingRule(req.bookingAuth.tenantId, {
          ...(body.id ? { id: Number(body.id) } : {}),
          branch_id: ruleBranchId,
          service_id: body.service_id ? Number(body.service_id) : null,
          name: String(body.name).trim(),
          rule_type: ['day_of_week', 'date_range', 'time_of_day'].includes(body.rule_type) ? body.rule_type : 'day_of_week',
          condition_json: body.condition_json || {},
          adjustment_type: ['percentage', 'fixed'].includes(body.adjustment_type) ? body.adjustment_type : 'percentage',
          adjustment_value: Number(body.adjustment_value || 0),
          is_active: body.is_active !== false,
        });
        res.status(body.id ? 200 : 201).json({ success: true, data: { id } });
      } catch (err) {
        next(err);
      }
    },

    async deletePricingRule(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'pricingRuleId');
        const allRows = repos.discounts?.listAllPricingRules
          ? await repos.discounts.listAllPricingRules(req.bookingAuth.tenantId)
          : [];
        const existing = allRows.find((r) => Number(r.id) === id);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Pricing rule not found.');
        if (!existing.branch_id) {
          assertGlobalAdmin(req, 'Only Super Admin can delete global pricing rules.');
        } else {
          await assertBranchScope(req, existing.branch_id);
        }
        const deleted = await repos.discounts.deletePricingRule(req.bookingAuth.tenantId, id);
        if (!deleted) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Pricing rule not found.');
        res.json({ success: true, data: { deleted: true, id } });
      } catch (err) {
        next(err);
      }
    },

    async listReviews(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const branchId = req.query.branchId ? Number(req.query.branchId) : null;
        const allowedBranchIds = await assertBranchScope(req, branchId);
        const activePresetKey = req.query.presetKey ? String(req.query.presetKey) : await getActivePresetKey(tenantId);
        const includeLegacy = req.query.includeLegacy === 'true' || req.query.includeLegacy === '1';
        const rawRows = repos.reviews?.listAll
          ? await repos.reviews.listAll(tenantId, {
              status: req.query.status || null,
              branchId: branchId || null,
              branchIds: !branchId && Array.isArray(allowedBranchIds) ? allowedBranchIds : null,
              limit: Number(req.query.limit || 100),
            })
          : [];
        const shouldFilterPreset = activePresetKey && activePresetKey !== 'all' && activePresetKey !== 'multi-domain';
        let rows = rawRows;
        if (shouldFilterPreset && rawRows.length > 0) {
          const bookings = await repos.booking.listBookings(tenantId, { limit: 1000, includeLegacy: true }).catch(() => []);
          const services = await repos.catalog.listServices(tenantId, { includeInactive: true, includeArchived: true }).catch(() => []);
          const servicePresetMap = buildServicePresetMap(services);
          const bookingMap = new Map((bookings || []).map((b) => [Number(b.id), b]));
          rows = rawRows.filter((rev) => {
            const bk = rev.booking_id ? bookingMap.get(Number(rev.booking_id)) : null;
            if (bk) return matchesBookingPresetScope(bk, activePresetKey, { servicePresetMap, includeLegacy });
            const pk = rev.preset_key || (rev.service_id ? servicePresetMap.get(Number(rev.service_id)) : null) || null;
            if (pk) return pk === activePresetKey;
            return includeLegacy || activePresetKey === 'legacy';
          });
        }
        res.json({ success: true, data: rows });
      } catch (err) {
        next(err);
      }
    },

    async moderateReview(req, res, next) {
      try {
        const id = validatePositiveInt(req.params.id, 'reviewId');
        const allowedBranchIds = getRestrictedBranchIds(req);
        if (allowedBranchIds !== null && repos.reviews?.listAll) {
          const allReviews = await repos.reviews.listAll(req.bookingAuth.tenantId, { limit: 500 });
          const target = allReviews.find((r) => Number(r.id) === id);
          if (!target) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Review not found.');
          let reviewBranchId = target.branch_id;
          if (!reviewBranchId && target.booking_id) {
            const booking = await repos.booking.getBookingById(req.bookingAuth.tenantId, target.booking_id);
            reviewBranchId = booking?.branch_id || null;
          }
          if (!reviewBranchId || !allowedBranchIds.includes(Number(reviewBranchId))) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'Access denied for this review.');
          }
        }
        const status = ['pending', 'published', 'hidden', 'flagged'].includes(req.body.status) ? req.body.status : null;
        const ok = await repos.reviews.moderate(req.bookingAuth.tenantId, id, {
          status,
          adminReply: req.body.adminReply ?? null,
          moderatedBy: req.bookingAuth.user?.id || 'admin',
        });
        if (!ok) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Review not found.');
        res.json({ success: true, data: { updated: true, id } });
      } catch (err) {
        next(err);
      }
    },

    async listIntegrationEvents(req, res, next) {
      try {
        assertGlobalAdmin(req, 'Only Super Admin can view tenant integration events.');
        const rows = repos.integrationEvents?.listAll
          ? await repos.integrationEvents.listAll(req.bookingAuth.tenantId, {
              eventName: req.query.eventName || null,
              status: req.query.status || null,
              limit: Number(req.query.limit || 100),
            })
          : [];
        res.json({ success: true, data: rows });
      } catch (err) {
        next(err);
      }
    },

    // Themes & Branding
    async getThemes(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const allowedBranchIds = await assertBranchScope(req, null);
        const allThemes = repos.core.getThemes ? await repos.core.getThemes(tenantId) : [];
        const themes =
          allowedBranchIds === null
            ? allThemes
            : allThemes.filter((t) => t.branch_id == null || allowedBranchIds.includes(Number(t.branch_id)));
        res.json({
          success: true,
          data: {
            themes,
            defaults: DEFAULT_THEME_TOKENS,
            predefined: PREDEFINED_THEMES,
            scopes: THEME_SCOPES,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async saveTheme(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const scope = THEME_SCOPES.includes(req.body?.scope) ? req.body.scope : 'global';
        const branchId = req.body?.branchId ? Number(req.body.branchId) : null;
        if (!branchId) {
          assertGlobalAdmin(req, 'Only Super Admin can modify global branding themes.');
        } else {
          await assertBranchScope(req, branchId);
          const hq = await repos.core.getSettings(tenantId);
          const policy = readBranchConfigPolicy(hq);
          if (policy.allowBranchThemeOverrides === false || policy.lockedKeys.includes('savedThemeDesigns')) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'HQ has locked branch theme overrides.');
          }
        }
        const name = String(req.body?.name || 'Custom Brand Theme').slice(0, 120);
        const note = req.body?.note ? String(req.body.note).slice(0, 240) : null;
        let validated;
        try {
          validated = validateAndSanitizeThemeTokens(req.body?.tokens || {});
        } catch (valErr) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, valErr.message);
        }
        const saved = await repos.core.saveThemeVersion(tenantId, {
          scope,
          branchId,
          name,
          tokens: validated.tokens,
          updatedBy: req.bookingAuth.user?.id || 'admin',
          note,
        });
        await repos.core.appendAuditLog({
          tenantId,
          branchId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'theme.saved',
          entityType: 'theme',
          entityId: saved.id,
          after: { scope, branchId, name, version: saved.version, passesAA: validated.contrast.passesAA },
        });
        res.status(201).json({
          success: true,
          data: { ...saved, tokens: validated.tokens, contrast: validated.contrast },
        });
      } catch (err) {
        next(err);
      }
    },

    async rollbackTheme(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const themeId = validatePositiveInt(req.params.id, 'themeId');
        const version = validatePositiveInt(req.body?.version, 'version');
        const existingThemes = repos.core.getThemes ? await repos.core.getThemes(tenantId) : [];
        const targetTheme = existingThemes.find((t) => Number(t.id) === themeId);
        if (!targetTheme) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Theme not found.');
        if (!targetTheme.branch_id) {
          assertGlobalAdmin(req, 'Only Super Admin can rollback global branding themes.');
        } else {
          await assertBranchScope(req, targetTheme.branch_id);
          if (getRestrictedBranchIds(req) !== null) {
            const hq = await repos.core.getSettings(tenantId);
            const policy = readBranchConfigPolicy(hq);
            if (policy.allowBranchThemeOverrides === false || policy.lockedKeys.includes('savedThemeDesigns')) {
              throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'HQ has locked branch theme overrides.');
            }
          }
        }
        const rolled = await repos.core.rollbackThemeVersion(
          tenantId,
          themeId,
          version,
          req.bookingAuth.user?.id || 'admin'
        );
        if (!rolled) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Theme version not found.');
        await repos.core.appendAuditLog({
          tenantId,
          actorUserId: req.bookingAuth.user?.id || 'admin',
          actorRole: 'admin',
          action: 'theme.rolled_back',
          entityType: 'theme',
          entityId: themeId,
          after: { targetVersion: version, newVersion: rolled.version },
        });
        res.json({ success: true, data: rolled });
      } catch (err) {
        next(err);
      }
    },

    async resetTheme(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const scope = THEME_SCOPES.includes(req.body?.scope) ? req.body.scope : 'global';
        const branchId = req.body?.branchId ? Number(req.body.branchId) : null;
        if (!branchId) {
          throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'branchId is required to reset a branch theme.');
        }
        await assertBranchScope(req, branchId);
        if (getRestrictedBranchIds(req) !== null) {
          const hq = await repos.core.getSettings(tenantId);
          const policy = readBranchConfigPolicy(hq);
          if (policy.allowBranchThemeOverrides === false || policy.lockedKeys.includes('savedThemeDesigns')) {
            throw new BookingError(403, ERROR_CODES.FORBIDDEN, 'HQ has locked branch theme overrides.');
          }
        }
        if (!repos.core.deleteTheme) {
          throw new BookingError(500, ERROR_CODES.INTERNAL_ERROR, 'Theme storage is unavailable.');
        }
        await repos.core.deleteTheme(tenantId, { scope, branchId });
        res.json({ success: true, data: { reset: true, scope, branchId } });
      } catch (err) {
        next(err);
      }
    },

    // Optional Inventory Integration Contract (no inventory product/stock tables owned here)
    async getInventoryStatus(req, res, next) {
      try {
        res.json({
          success: true,
          data: {
            inventoryInstalled: Boolean(inventoryProvider?.isInstalled),
            providerName: inventoryProvider?.name || 'none',
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async getServiceRecipe(req, res, next) {
      try {
        const serviceId = validatePositiveInt(req.params.id, 'serviceId');
        if (!inventoryProvider?.isInstalled) {
          return res.json({ success: true, data: { inventoryInstalled: false, recipe: null } });
        }
        const recipe = await inventoryProvider.getServiceRecipe({
          tenantId: req.bookingAuth.tenantId,
          serviceId,
          variantKey: req.query.variantKey || null,
        });
        res.json({ success: true, data: { inventoryInstalled: true, recipe } });
      } catch (err) {
        next(err);
      }
    },

    async completeItemWithMaterials(req, res, next) {
      try {
        const tenantId = req.bookingAuth.tenantId;
        const bookingId = validatePositiveInt(req.params.id, 'bookingId');
        const itemId = validatePositiveInt(req.params.itemId, 'itemId');
        const existing = await repos.booking.getBookingById(tenantId, bookingId);
        if (!existing) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking not found.');
        await assertBranchScope(req, existing.branch_id);

        const item = (existing.items || []).find((i) => Number(i.id) === itemId);
        if (!item) throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Booking item not found.');

        const idempotencyKey = `booking_item:${itemId}`;
        const actualMaterials = Array.isArray(req.body?.materials) ? req.body.materials : [];
        let materialResult = { status: 'not_applicable', inventoryInstalled: Boolean(inventoryProvider?.isInstalled) };

        if (integrationEventService?.emit) {
          await integrationEventService.emit({
            tenantId,
            branchId: existing.branch_id,
            eventName: 'booking.item.completion_requested',
            entityType: 'booking_item',
            entityId: itemId,
            idempotencyKey: `${idempotencyKey}:requested`,
            payload: { bookingId, itemId, serviceId: item.service_id, materials: actualMaterials },
          });
        }

        if (inventoryProvider?.isInstalled) {
          const priorRef = repos.core.getMaterialRefByKey
            ? await repos.core.getMaterialRefByKey(tenantId, idempotencyKey)
            : null;
          if (priorRef && priorRef.status === 'consumed') {
            materialResult = { status: 'consumed', duplicatePrevented: true, ref: priorRef };
          } else {
            try {
              const consumed = await inventoryProvider.confirmConsumption({
                tenantId,
                branchId: existing.branch_id,
                bookingId,
                bookingItemId: itemId,
                serviceId: item.service_id,
                idempotencyKey,
                materials: actualMaterials,
              });
              const ref = await repos.core.upsertMaterialRef(tenantId, {
                booking_item_id: itemId,
                idempotency_key: idempotencyKey,
                external_consumption_id: consumed?.externalConsumptionId || null,
                status: consumed?.consumed ? 'consumed' : 'pending',
                materials_json: actualMaterials,
                last_error: null,
              });
              materialResult = { status: ref.status, ref };
            } catch (invErr) {
              const ref = await repos.core.upsertMaterialRef(tenantId, {
                booking_item_id: itemId,
                idempotency_key: idempotencyKey,
                status: 'failed',
                materials_json: actualMaterials,
                last_error: invErr?.message || 'Inventory consumption failed',
              });
              materialResult = { status: 'failed', error: invErr?.message || 'Inventory consumption failed', ref };
            }
          }
        }

        // Complete the visit item regardless of optional inventory integration failure
        let updatedBooking = existing;
        if (operationsService?.updateVisitItemStatus) {
          updatedBooking = await operationsService.updateVisitItemStatus(tenantId, bookingId, itemId, {
            status: 'completed',
            staffNotes: req.body?.notes || undefined,
            actorUserId: req.bookingAuth.user?.id || 'admin',
            actorRole: 'admin',
          });
        }

        if (integrationEventService?.emit) {
          await integrationEventService.emit({
            tenantId,
            branchId: existing.branch_id,
            eventName: 'booking.item.completed',
            entityType: 'booking_item',
            entityId: itemId,
            idempotencyKey: `${idempotencyKey}:completed`,
            payload: { bookingId, itemId, serviceId: item.service_id, materialStatus: materialResult.status },
          });
        }

        res.json({ success: true, data: { booking: updatedBooking, materials: materialResult } });
      } catch (err) {
        next(err);
      }
    },
  };
}
