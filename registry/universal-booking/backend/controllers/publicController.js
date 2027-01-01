import { validateDateStr, validatePositiveInt } from '../validation/schemas.js';
import { findPresetByKey, listAllPresets } from '../config/presets.js';
import { resolveOfferingConfig } from '../config/offeringConfig.js';
import { buildAdminNavigation } from '../config/adminNavigation.js';
import { DEFAULT_THEME_TOKENS } from '../utils/themeTokens.js';
import {
  getEffectiveSettingsMap,
  mergePublicSettings,
  resolveEffectiveTheme,
} from '../services/branchConfigService.js';

export function createPublicController({
  repos,
  availabilityService,
  pricingService,
  cartService = null,
  features,
  resolveTenantFeatures = null,
  settings,
  paymentProvider,
  calendarProvider,
  inventoryProvider = null,
}) {
  async function resolveActivePresetKey(tenantId, req) {
    if (req.query?.presetKey) {
      return String(req.query.presetKey).trim();
    }
    const dbSettings = await repos.core.getSettings(tenantId);
    return dbSettings.industryPreset?.value || settings.industryPreset || 'multi-domain';
  }

  async function getPublicConfig(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const requestedBranchId = req.query?.branchId ? Number(req.query.branchId) : null;
      const [hqSettings, allBranches, customFields, customPresets, resolvedFeatures, savedThemes] = await Promise.all([
        repos.core.getSettings(tenantId),
        repos.branch.listBranches(tenantId, { activeOnly: true }),
        repos.core.listCustomFields(tenantId),
        repos.core.listCustomPresets ? repos.core.listCustomPresets(tenantId).catch(() => []) : Promise.resolve([]),
        resolveTenantFeatures ? resolveTenantFeatures(tenantId) : Promise.resolve(features),
        repos.core.getThemes ? repos.core.getThemes(tenantId).catch(() => []) : Promise.resolve([]),
      ]);
      const effectiveFeatures = resolvedFeatures || features;

      const branches = effectiveFeatures['multi-branch'] ? allBranches : allBranches.slice(0, 1);
      const branchId =
        requestedBranchId && branches.some((b) => Number(b.id) === requestedBranchId) ? requestedBranchId : null;
      const dbSettings = await getEffectiveSettingsMap(repos, tenantId, branchId);
      const policy = await repos.core.resolvePolicy(tenantId, { branchId });

      const mergedSettings = mergePublicSettings(settings, dbSettings);

      const activePresetKey = req.query?.presetKey
        ? String(req.query.presetKey).trim()
        : mergedSettings.industryPreset || 'multi-domain';
      const activePreset = findPresetByKey(activePresetKey, customPresets);

      const baseFields = Array.isArray(mergedSettings.customerFields) ? mergedSettings.customerFields : [];
      const presetFields = Array.isArray(mergedSettings.defaultFields) ? mergedSettings.defaultFields : [];
      const adminCustomFields = customFields
        .filter((f) => f.is_system !== false)
        .map((f) => ({
          key: f.field_key,
          label: f.label,
          type: f.field_type,
          options: f.options_json,
          enabled: Boolean(f.is_enabled),
          required: Boolean(f.is_required),
          order: f.sort_order,
        }));

      let effectiveCustomerFields;
      if (activePresetKey && activePresetKey !== 'multi-domain' && presetFields.length > 0) {
        const presetKeys = new Set(presetFields.map((f) => f.key));
        const filteredBase = baseFields.filter((f) => !presetKeys.has(f.key));
        effectiveCustomerFields = [...filteredBase, ...presetFields].sort((a, b) => (a.order || 0) - (b.order || 0));
      } else if (customFields.length > 0) {
        effectiveCustomerFields = customFields.map((f) => ({
          key: f.field_key,
          label: f.label,
          type: f.field_type,
          options: f.options_json,
          enabled: Boolean(f.is_enabled),
          required: Boolean(f.is_required),
          order: f.sort_order,
        }));
      } else {
        effectiveCustomerFields = adminCustomFields.length ? adminCustomFields : baseFields;
      }

      const bm = mergedSettings.bookingModels || activePreset?.bookingModels || {};
      const activeMemberships = repos.memberships?.listMemberships
        ? await repos.memberships.listMemberships(tenantId, { activeOnly: true, presetKey: activePresetKey }).catch(() => [])
        : [];
      const bizPayPol = mergedSettings.paymentPolicy || {};
      const depositConfigured =
        Boolean(policy && Number(policy.deposit_bps || policy.deposit_fixed_minor || policy.deposit_minor || 0) > 0) ||
        Boolean(policy && policy.advance_payment_mode && policy.advance_payment_mode !== 'none') ||
        Boolean(bizPayPol.advancePaymentMode && bizPayPol.advancePaymentMode !== 'none') ||
        Boolean(mergedSettings.depositEnabled || Number(mergedSettings.depositBps || 0) > 0);
      const capabilities = {
        supportsStaffSelection: Boolean(effectiveFeatures['staff-scheduling'] && bm.staffBased !== false),
        supportsResourceSelection: Boolean(effectiveFeatures['resource-management'] && bm.resourceBased !== false),
        supportsMultiService: Boolean(effectiveFeatures['multi-service-booking'] && bm.multiService !== false),
        supportsRecurring: Boolean(effectiveFeatures['recurring-bookings'] && bm.recurring !== false),
        supportsPackages: Boolean(effectiveFeatures['package-booking'] && bm.packageCredits !== false),
        supportsGroupSessions: Boolean(effectiveFeatures['group-bookings'] && bm.groupCapacity === true),
        supportsOvernight: Boolean(effectiveFeatures['overnight-reservations'] && bm.overnight === true),
        supportsEvents: Boolean(effectiveFeatures['event-ticketing'] && bm.eventTicketing === true),
        supportsWalkInQueue: Boolean(effectiveFeatures['walk-in-booking'] && bm.walkIn === true),
        supportsMobile: Boolean((mergedSettings.serviceModes || []).includes('mobile') || bm.onDemand === true),
        supportsOnline: Boolean((mergedSettings.serviceModes || []).includes('online') || bm.onlineConsultation === true),
        supportsMemberships: Boolean(mergedSettings.membershipsEnabled ?? activeMemberships.length > 0),
        supportsDeposits: Boolean(depositConfigured),
        supportsApproval: Boolean(mergedSettings.approvalRequired || bm.approvalRequired === true),
        supportsCart: !(bm.overnight === true && !bm.appointment && !bm.staffBased),
      };

      const integrations = {
        paymentConfigured: Boolean(paymentProvider?.isConfigured || paymentProvider?.isLiveConfigured),
        paymentProvider: paymentProvider?.name || 'none',
        googleCalendarConfigured: Boolean(calendarProvider?.isConfigured),
        inventoryInstalled: Boolean(inventoryProvider?.isInstalled),
        inventoryProvider: inventoryProvider?.name || 'none',
      };
      const globalTheme = (savedThemes || []).find((t) => t.scope === 'global' && t.branch_id == null);
      const scopedThemes = {};
      for (const th of savedThemes || []) {
        const key = th.branch_id != null ? `${th.scope}:branch:${th.branch_id}` : th.scope;
        scopedThemes[key] = {
          id: th.id,
          name: th.name,
          scope: th.scope,
          branchId: th.branch_id ?? null,
          version: th.version,
          tokens: th.tokens_json || DEFAULT_THEME_TOKENS,
        };
      }
      const brandingTheme = resolveEffectiveTheme(savedThemes, { branchId, surface: 'customer_booking' })
        || globalTheme?.tokens_json
        || DEFAULT_THEME_TOKENS;
      const singleLocationMode = !effectiveFeatures['multi-branch'] || branches.length <= 1;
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
      const isBranchRestricted = typeof req.bookingAuth?.isBranchRestricted === 'function' ? req.bookingAuth.isBranchRestricted() : false;
      const allowedBranchIds = typeof req.bookingAuth?.getAllowedBranchIds === 'function' ? req.bookingAuth.getAllowedBranchIds() : null;
      const isSuperAdmin = typeof req.bookingAuth?.isSuperAdmin === 'function' ? req.bookingAuth.isSuperAdmin() : userRoles.includes('super_admin');
      const adminExperience = buildAdminNavigation({
        presetKey: activePresetKey,
        preset: activePreset || { presetKey: activePresetKey, terminology: mergedSettings.terminology, bookingModels: bm },
        terminology: mergedSettings.terminology,
        features: effectiveFeatures,
        bookingModels: bm,
        capabilities,
        integrations,
        userRoles,
        userPermissions,
        isSuperAdmin,
        branchCount: branches.length,
        singleLocationMode,
      });

      const scopedBranches =
        authUser && isBranchRestricted && Array.isArray(allowedBranchIds)
          ? branches.filter((b) => allowedBranchIds.includes(Number(b.id)))
          : branches;
      const userAccess = authUser
        ? {
            id: authUser.id || null,
            name: authUser.name || authUser.email || 'User',
            email: authUser.email || null,
            roles: userRoles,
            permissions: userPermissions,
            isSuperAdmin,
            isBranchRestricted,
            allowedBranchIds,
            roleLabel: adminExperience.roleLabel,
          }
        : null;

      res.json({
        success: true,
        data: {
          features: effectiveFeatures,
          capabilities,
          settings: mergedSettings,
          activePresetKey,
          branches: scopedBranches,
          singleLocationMode,
          customerFields: effectiveCustomerFields,
          policy: policy || null,
          integrations,
          adminExperience,
          offeringConfig: resolveOfferingConfig(activePresetKey, activePreset),
          brandingTheme,
          scopedThemes,
          effectiveBranchId: branchId,
          userAccess,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async function listPresets(req, res, next) {
    try {
      const customPresets = repos.core.listCustomPresets
        ? await repos.core.listCustomPresets(req.bookingAuth.tenantId)
        : [];
      res.json({ success: true, data: listAllPresets(customPresets) });
    } catch (err) {
      next(err);
    }
  }

  async function listBranches(req, res, next) {
    try {
      const branches = await repos.branch.listBranches(req.bookingAuth.tenantId, { activeOnly: true });
      res.json({ success: true, data: features['multi-branch'] ? branches : branches.slice(0, 1) });
    } catch (err) {
      next(err);
    }
  }

  async function listCatalog(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const branchId = req.query.branchId ? validatePositiveInt(req.query.branchId, 'branchId') : null;
      const categoryId = req.query.categoryId ? validatePositiveInt(req.query.categoryId, 'categoryId') : null;
      const presetKey = await resolveActivePresetKey(tenantId, req);
      const [categories, services, dbSettings] = await Promise.all([
        repos.catalog.listCategories(tenantId, { activeOnly: true, presetKey }),
        repos.catalog.listServices(tenantId, { branchId, categoryId, presetKey }),
        repos.core.getSettings ? repos.core.getSettings(tenantId).catch(() => ({})) : Promise.resolve({}),
      ]);
      const extMap = dbSettings?.offeringExtensions?.value || {};
      const hydratedServices = services.map((s) => {
        const ext = extMap[String(s.id)] || null;
        return ext ? { ...s, extension: ext, ...ext } : s;
      });
      res.json({ success: true, data: { categories, services: hydratedServices, presetKey } });
    } catch (err) {
      next(err);
    }
  }

  async function listStaff(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const branchId = req.query.branchId ? validatePositiveInt(req.query.branchId, 'branchId') : null;
      const serviceId = req.query.serviceId ? validatePositiveInt(req.query.serviceId, 'serviceId') : null;
      const presetKey = await resolveActivePresetKey(tenantId, req);
      const staff = await repos.staff.listStaff(tenantId, { branchId, serviceId, activeOnly: true, presetKey, customerVisibleOnly: true });
      res.json({
        success: true,
        data: staff.map((s) => ({
          id: s.id,
          display_name: s.display_name,
          title: s.title,
          avatar_url: s.avatar_url,
          bio: s.bio,
          experience_years: s.experience_years ?? null,
          skills_json: s.skills_json,
          branchIds: s.branchIds,
          services: s.services,
        })),
      });
    } catch (err) {
      next(err);
    }
  }

  async function listResources(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const branchId = req.query.branchId ? validatePositiveInt(req.query.branchId, 'branchId') : null;
      const serviceId = req.query.serviceId ? validatePositiveInt(req.query.serviceId, 'serviceId') : null;
      const presetKey = await resolveActivePresetKey(tenantId, req);
      const resources = await repos.resource.listResources(tenantId, { branchId, serviceId, activeOnly: true, presetKey });
      res.json({ success: true, data: resources });
    } catch (err) {
      next(err);
    }
  }

  async function getAvailabilitySlots(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const serviceId = validatePositiveInt(req.query.serviceId, 'serviceId');
      const date = validateDateStr(req.query.date, 'date');
      const staffId = req.query.staffId ? validatePositiveInt(req.query.staffId, 'staffId') : null;
      const resourceId = req.query.resourceId ? validatePositiveInt(req.query.resourceId, 'resourceId') : null;
      const extraDurationMinutes = req.query.extraDurationMinutes ? Number(req.query.extraDurationMinutes) : 0;
      const travelBufferMinutes = req.query.travelBufferMinutes ? Number(req.query.travelBufferMinutes) : 0;
      const partySize = req.query.partySize ? Number(req.query.partySize) : 1;

      const excludeHoldToken = req.query.excludeHoldToken ? String(req.query.excludeHoldToken) : null;

      const slots = await availabilityService.getAvailableSlots(req.bookingAuth.tenantId, {
        branchId,
        serviceId,
        date,
        staffId,
        resourceId,
        extraDurationMinutes,
        travelBufferMinutes,
        partySize,
        excludeHoldToken,
      });
      res.json({ success: true, data: slots });
    } catch (err) {
      next(err);
    }
  }

  async function getTogetherSchedules(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.body?.branchId, 'branchId');
      const date = validateDateStr(req.body?.date, 'date');
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const partySize = req.body?.partySize ? Number(req.body.partySize) : 1;
      const excludeHoldToken = req.body?.excludeHoldToken ? String(req.body.excludeHoldToken) : null;

      const schedules = await availabilityService.findTogetherSchedules(req.bookingAuth.tenantId, {
        branchId,
        date,
        items,
        partySize,
        excludeHoldToken,
      });
      res.json({ success: true, data: schedules });
    } catch (err) {
      next(err);
    }
  }

  async function getAvailabilityCalendar(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const month = String(req.query.month || new Date().toISOString().slice(0, 7));
      const partySize = req.query.partySize ? Number(req.query.partySize) : 1;
      const excludeHoldToken = req.query.excludeHoldToken ? String(req.query.excludeHoldToken) : null;
      let items = [];
      if (req.query.items) {
        try {
          items = JSON.parse(String(req.query.items));
        } catch {
          items = [];
        }
      } else if (req.query.serviceId) {
        items = [
          {
            serviceId: validatePositiveInt(req.query.serviceId, 'serviceId'),
            staffId: req.query.staffId ? validatePositiveInt(req.query.staffId, 'staffId') : null,
            resourceId: req.query.resourceId ? validatePositiveInt(req.query.resourceId, 'resourceId') : null,
            extraDurationMinutes: req.query.extraDurationMinutes ? Number(req.query.extraDurationMinutes) : 0,
          },
        ];
      }
      const cal = await availabilityService.getCalendarAvailability(req.bookingAuth.tenantId, {
        branchId,
        month,
        items,
        partySize,
        excludeHoldToken,
      });
      res.json({ success: true, data: cal });
    } catch (err) {
      next(err);
    }
  }

  async function discoverAvailability(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const date = validateDateStr(req.query.date, 'date');
      const targetTime = req.query.time ? String(req.query.time).slice(0, 5) : null;
      const staffId = req.query.staffId ? validatePositiveInt(req.query.staffId, 'staffId') : null;
      const partySize = req.query.partySize ? Number(req.query.partySize) : 1;
      const presetKey = await resolveActivePresetKey(tenantId, req);

      const results = await availabilityService.discoverAvailability(tenantId, {
        branchId,
        date,
        targetTime,
        staffId,
        partySize,
        presetKey,
      });
      res.json({ success: true, data: results });
    } catch (err) {
      next(err);
    }
  }

  async function checkOvernight(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const serviceId = validatePositiveInt(req.query.serviceId, 'serviceId');
      const checkinDate = validateDateStr(req.query.checkinDate, 'checkinDate');
      const checkoutDate = validateDateStr(req.query.checkoutDate, 'checkoutDate');
      const resourceId = req.query.resourceId ? validatePositiveInt(req.query.resourceId, 'resourceId') : null;
      const partySize = req.query.partySize ? Number(req.query.partySize) : undefined;
      const adults = req.query.adults !== undefined ? Number(req.query.adults) : undefined;
      const children = req.query.children !== undefined ? Number(req.query.children) : 0;
      const roomsCount = req.query.roomsCount !== undefined ? Number(req.query.roomsCount) : 1;

      const result = await availabilityService.checkOvernightAvailability(req.bookingAuth.tenantId, {
        branchId,
        serviceId,
        checkinDate,
        checkoutDate,
        resourceId,
        partySize: partySize ?? ((adults ?? 1) + (children || 0)),
        adults,
        children,
        roomsCount,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function searchOvernightRooms(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const checkinDate = validateDateStr(req.query.checkinDate, 'checkinDate');
      const checkoutDate = validateDateStr(req.query.checkoutDate, 'checkoutDate');
      const adults = req.query.adults !== undefined ? Math.max(1, Number(req.query.adults) || 1) : 2;
      const children = req.query.children !== undefined ? Math.max(0, Number(req.query.children) || 0) : 0;
      const roomsCount = req.query.roomsCount !== undefined ? Math.max(1, Number(req.query.roomsCount) || 1) : 1;
      const presetKey = await resolveActivePresetKey(tenantId, req);

      const result = await availabilityService.searchOvernightRoomTypes(tenantId, {
        branchId,
        checkinDate,
        checkoutDate,
        adults,
        children,
        roomsCount,
        presetKey,
      });

      // Enrich every room type and rate plan with authoritative backend quote pricing
      if (pricingService && Array.isArray(result.roomTypes) && result.roomTypes.length > 0 && result.nightsCount > 0) {
        const enrichedRoomTypes = await Promise.all(
          result.roomTypes.map(async (rt) => {
            if (!rt.pricingAvailable) {
              return { ...rt, quote: null, ratePlans: [] };
            }
            const variants = Array.isArray(rt.variants) ? rt.variants : [];
            try {
              const baseQuote = await pricingService.calculateQuote(tenantId, {
                branchId,
                items: [
                  {
                    serviceId: rt.serviceId,
                    roomsCount,
                    checkinDate,
                    checkoutDate,
                    adults,
                    children,
                  },
                ],
                participantCount: adults + children,
                adults,
                children,
                roomsCount,
                checkinDate,
                checkoutDate,
                nightsCount: result.nightsCount,
              });
              const baseLine = baseQuote.lineItems?.[0] || null;
              const ratePlans = await Promise.all(
                variants.map(async (v, idx) => {
                  const vKey = v.variantKey || v.variant_key || v.key || v.label || `plan_${idx}`;
                  try {
                    const pq = await pricingService.calculateQuote(tenantId, {
                      branchId,
                      items: [
                        {
                          serviceId: rt.serviceId,
                          variantKey: vKey,
                          roomsCount,
                          checkinDate,
                          checkoutDate,
                          adults,
                          children,
                        },
                      ],
                      participantCount: adults + children,
                      adults,
                      children,
                      roomsCount,
                      checkinDate,
                      checkoutDate,
                      nightsCount: result.nightsCount,
                    });
                    const pl = pq.lineItems?.[0] || null;
                    return {
                      variantKey: vKey,
                      label: v.label || vKey,
                      description: v.description || v.conditions || null,
                      conditions: v.conditions || v.description || null,
                      priceDeltaMinor: Number(v.priceDeltaMinor ?? v.price_delta_minor ?? 0),
                      nightlyRateMinor: pl?.averageNightlyRateMinor ?? pl?.unitPriceMinor ?? null,
                      staySubtotalMinor: pq.subtotalMinor,
                      extraGuestFeeTotalMinor: pl?.extraGuestFeeTotalMinor ?? 0,
                      feeMinor: pq.feeMinor,
                      taxMinor: pq.taxMinor,
                      taxExclusiveMinor: pq.taxExclusiveMinor,
                      taxInclusiveMinor: pq.taxInclusiveMinor,
                      taxBreakdown: pq.taxBreakdown,
                      feeBreakdown: pq.feeBreakdown,
                      totalMinor: pq.totalMinor,
                      depositDueMinor: pq.depositDueMinor,
                      currency: pq.currency,
                    };
                  } catch {
                    return {
                      variantKey: vKey,
                      label: v.label || vKey,
                      description: v.description || v.conditions || null,
                      conditions: v.conditions || v.description || null,
                      priceDeltaMinor: Number(v.priceDeltaMinor ?? v.price_delta_minor ?? 0),
                      nightlyRateMinor: null,
                      staySubtotalMinor: null,
                      extraGuestFeeTotalMinor: 0,
                      feeMinor: 0,
                      taxMinor: 0,
                      totalMinor: null,
                      currency: rt.currency,
                    };
                  }
                })
              );

              return {
                ...rt,
                currency: baseQuote.currency || rt.currency,
                pricingAvailable: baseLine?.pricingAvailable !== false,
                nightlyRateMinor: baseLine?.averageNightlyRateMinor ?? rt.priceMinor,
                averageNightlyRateMinor: baseLine?.averageNightlyRateMinor ?? rt.priceMinor,
                baseNightlyRateMinor: baseLine?.unitPriceMinor ?? rt.priceMinor,
                roomSubtotalMinor: baseLine?.roomSubtotalMinor ?? baseQuote.subtotalMinor,
                extraGuests: baseLine?.extraGuests ?? 0,
                extraGuestFeeTotalMinor: baseLine?.extraGuestFeeTotalMinor ?? 0,
                nightlyBreakdown: baseLine?.nightlyBreakdown || null,
                staySubtotalMinor: baseQuote.subtotalMinor,
                feeMinor: baseQuote.feeMinor,
                feeBreakdown: baseQuote.feeBreakdown,
                taxMinor: baseQuote.taxMinor,
                taxExclusiveMinor: baseQuote.taxExclusiveMinor,
                taxInclusiveMinor: baseQuote.taxInclusiveMinor,
                taxBreakdown: baseQuote.taxBreakdown,
                totalMinor: baseQuote.totalMinor,
                depositDueMinor: baseQuote.depositDueMinor,
                ratePlans,
              };
            } catch {
              return { ...rt, pricingAvailable: false, ratePlans: [] };
            }
          })
        );
        result.roomTypes = enrichedRoomTypes;
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function calculateQuote(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.body.branchId, 'branchId');
      const quote = await pricingService.calculateQuote(req.bookingAuth.tenantId, {
        branchId,
        items: req.body.items || [],
        couponCode: req.body.couponCode || null,
        participantCount: req.body.participantCount || 1,
        adults: req.body.adults != null ? Number(req.body.adults) : null,
        children: req.body.children != null ? Number(req.body.children) : null,
        roomsCount: req.body.roomsCount != null ? Math.max(1, Number(req.body.roomsCount)) : 1,
        checkinDate: req.body.checkinDate || null,
        checkoutDate: req.body.checkoutDate || null,
        nightsCount: req.body.nightsCount || 1,
      });
      res.json({ success: true, data: quote });
    } catch (err) {
      next(err);
    }
  }

  async function diagnoseAvailability(req, res, next) {
    try {
      const branchId = validatePositiveInt(req.query.branchId, 'branchId');
      const serviceId = validatePositiveInt(req.query.serviceId, 'serviceId');
      const date = validateDateStr(req.query.date, 'date');
      const staffId = req.query.staffId ? validatePositiveInt(req.query.staffId, 'staffId') : null;
      const resourceId = req.query.resourceId ? validatePositiveInt(req.query.resourceId, 'resourceId') : null;
      const partySize = req.query.partySize ? Number(req.query.partySize) : 1;
      const startAt = req.query.startAt || null;
      const customerEmail = req.query.customerEmail || null;

      const diagnosis = await availabilityService.diagnoseAvailability(req.bookingAuth.tenantId, {
        branchId,
        serviceId,
        date,
        startAt,
        staffId,
        resourceId,
        partySize,
        customerEmail,
      });
      res.json({ success: true, data: diagnosis });
    } catch (err) {
      next(err);
    }
  }

  function resolveCartIdentity(req) {
    const customerId = req.bookingAuth?.customerId || req.bookingAuth?.user?.id || null;
    const cartToken =
      req.body?.cartToken ||
      req.query?.cartToken ||
      req.headers['x-booking-cart-session'] ||
      req.query?.sessionKey ||
      req.body?.sessionKey ||
      (customerId ? `cust_${customerId}` : null);
    return {
      cartToken,
      customerId,
      branchId: req.body?.branchId ? Number(req.body.branchId) : req.query?.branchId ? Number(req.query.branchId) : null,
      schedulingMode: req.body?.schedulingMode || 'together',
    };
  }

  async function getCart(req, res, next) {
    try {
      const id = resolveCartIdentity(req);
      const cart = await cartService.getOrCreateCart(req.bookingAuth.tenantId, id);
      res.json({ success: true, data: cart });
    } catch (err) {
      next(err);
    }
  }

  async function addCartItem(req, res, next) {
    try {
      const id = resolveCartIdentity(req);
      const body = req.body || {};
      const item = body.item || body;
      const updated = await cartService.addItem(req.bookingAuth.tenantId, {
        cartToken: id.cartToken,
        customerId: id.customerId,
        branchId: id.branchId,
        item,
      });
      res.status(updated.deduplicated ? 200 : 201).json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async function updateCartItem(req, res, next) {
    try {
      const itemId = validatePositiveInt(req.params.itemId, 'cartItemId');
      const id = resolveCartIdentity(req);
      const patch = req.body?.patch || req.body || {};
      const updated = await cartService.updateItem(req.bookingAuth.tenantId, {
        cartToken: id.cartToken,
        itemId,
        patch,
        branchId: id.branchId,
        excludeHoldToken: req.body?.excludeHoldToken || patch.excludeHoldToken || null,
        strictValidate: req.body?.strictValidate !== false,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async function removeCartItem(req, res, next) {
    try {
      const itemId = validatePositiveInt(req.params.itemId, 'cartItemId');
      const id = resolveCartIdentity(req);
      const updated = await cartService.removeItem(req.bookingAuth.tenantId, {
        cartToken: id.cartToken,
        itemId,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async function clearCart(req, res, next) {
    try {
      const id = resolveCartIdentity(req);
      const updated = await cartService.clearCart(req.bookingAuth.tenantId, {
        cartToken: id.cartToken,
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  async function mergeCart(req, res, next) {
    try {
      const customerId = req.bookingAuth?.customerId || req.bookingAuth?.user?.id || null;
      const guestCartToken =
        req.body?.guestCartToken ||
        req.body?.guestSessionKey ||
        req.headers['x-booking-cart-session'] ||
        null;
      const userCartToken =
        req.body?.userCartToken ||
        (customerId ? `cust_${customerId}` : null);
      const merged = await cartService.mergeCarts(req.bookingAuth.tenantId, {
        guestCartToken,
        userCartToken,
        customerId,
      });
      res.json({ success: true, data: merged });
    } catch (err) {
      next(err);
    }
  }

  async function revalidateCart(req, res, next) {
    try {
      const id = resolveCartIdentity(req);
      const result = await cartService.revalidateCart(req.bookingAuth.tenantId, {
        cartToken: id.cartToken,
        branchId: id.branchId,
        couponCode: req.body?.couponCode || null,
        excludeHoldToken: req.body?.excludeHoldToken || null,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async function listPublicMemberships(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const presetKey = await resolveActivePresetKey(tenantId, req);
      const rows = repos.memberships?.listMemberships
        ? await repos.memberships.listMemberships(tenantId, { activeOnly: true, presetKey })
        : [];
      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  }

  async function listMyMemberships(req, res, next) {
    try {
      const tenantId = req.bookingAuth.tenantId;
      const email = req.bookingAuth.user?.email || null;
      const customerId = req.bookingAuth.customerId || req.bookingAuth.user?.id || null;
      const all = repos.memberships?.listCustomerMemberships
        ? await repos.memberships.listCustomerMemberships(tenantId, { customerEmail: email || undefined })
        : [];
      const plans = repos.memberships?.listMemberships
        ? await repos.memberships.listMemberships(tenantId, { activeOnly: false })
        : [];
      const planMap = new Map(plans.map((p) => [Number(p.id), p]));
      const filtered = all
        .filter((m) => (email && String(m.customer_email || '').toLowerCase() === String(email).toLowerCase()) || (customerId && m.external_customer_id && String(m.external_customer_id) === String(customerId)))
        .map((m) => ({
          ...m,
          plan: planMap.get(Number(m.membership_id)) || null,
        }));
      res.json({ success: true, data: filtered });
    } catch (err) {
      next(err);
    }
  }

  return {
    getPublicConfig,
    listPresets,
    listBranches,
    listCatalog,
    listStaff,
    listResources,
    getAvailabilitySlots,
    getTogetherSchedules,
    getAvailabilityCalendar,
    discoverAvailability,
    diagnoseAvailability,
    checkOvernight,
    searchOvernightRooms,
    calculateQuote,
    getCart,
    addCartItem,
    updateCartItem,
    removeCartItem,
    clearCart,
    mergeCart,
    revalidateCart,
    listPublicMemberships,
    listMyMemberships,
  };
}
