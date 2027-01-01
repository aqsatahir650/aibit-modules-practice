import './loadEnv.js';
import mysql from 'mysql2/promise';
import { createMysqlRepositories } from '../server/src/modules/booking/repositories/index.js';
import { getIndustryCatalog, listIndustryCatalogKeys } from '../server/src/modules/booking/config/industryCatalogs.js';
import { addDaysToDateStr, localDateTimeToUtc } from '../server/src/modules/booking/utils/timezone.js';
import { isExecutedAsMain } from './isMain.js';

/**
 * Idempotently seeds realistic categories, resources, services, staff, shifts,
 * and upcoming group/event sessions for a specific industry preset.
 * Never overwrites existing customized records for that preset unless force=true.
 */
export async function seedPresetCatalog(repos, tenantId = 'default', presetKey, { force = false } = {}) {
  const catalog = getIndustryCatalog(presetKey);
  if (!catalog) {
    return { skipped: true, presetKey, reason: `No default catalog registered for preset "${presetKey}".` };
  }

  const existingServices = await repos.catalog.listServices(tenantId, { presetKey, includeInactive: true });
  if (existingServices.length > 0 && !force) {
    return {
      skipped: true,
      presetKey,
      existingServiceCount: existingServices.length,
      reason: 'Preset catalog already exists; existing customized records were preserved.',
    };
  }

  const branches = await repos.branch.listBranches(tenantId, { activeOnly: true });
  const primaryBranch = branches.find((b) => b.is_default) || branches[0];
  if (!primaryBranch) {
    return { skipped: true, presetKey, reason: 'No active branch found to attach preset resources.' };
  }
  const branchIds = branches.map((b) => b.id);
  const policy = await repos.core.resolvePolicy(tenantId, { branchId: primaryBranch.id });

  // 1. Categories
  const categoryIdBySlug = new Map();
  const existingCats = await repos.catalog.listCategories(tenantId, { presetKey, activeOnly: false });
  for (const c of existingCats) {
    categoryIdBySlug.set(c.slug, c.id);
  }
  for (const cat of catalog.categories || []) {
    if (categoryIdBySlug.has(cat.slug)) continue;
    const id = await repos.catalog.saveCategory(tenantId, {
      preset_key: presetKey,
      slug: `${presetKey}-${cat.slug}`,
      name: cat.name,
      description: cat.description || null,
      sort_order: cat.sort_order ?? 0,
      is_active: true,
    });
    categoryIdBySlug.set(cat.slug, id);
  }

  // 2. Resources (seed branch-local physical inventory for every active branch on overnight and resource-based presets so secondary locations never show zero availability)
  const isOvernightCatalog = (catalog.services || []).some((s) => s.booking_mode === 'overnight');
  const isMultiBranchResourceCatalog =
    isOvernightCatalog ||
    ['restaurant-reservations', 'car-wash-detailing', 'sports-facilities', 'meeting-rooms-coworking', 'car-vehicle-rental', 'equipment-rental'].includes(presetKey);
  const resourceIdByCode = new Map();
  const resourceIdsByCode = new Map();
  const existingRes = await repos.resource.listResources(tenantId, { presetKey, activeOnly: false });
  for (const r of existingRes) {
    resourceIdByCode.set(r.code, r.id);
    if (!resourceIdsByCode.has(r.code)) resourceIdsByCode.set(r.code, []);
    resourceIdsByCode.get(r.code).push(r.id);
  }
  const targetBranchesForResources = isMultiBranchResourceCatalog ? branches : [primaryBranch];
  for (const resDef of catalog.resources || []) {
    const idsForBase = resourceIdsByCode.get(resDef.code) || [];
    for (const branch of targetBranchesForResources) {
      const isPrimary = Number(branch.id) === Number(primaryBranch.id);
      const branchCodePrefix = String(branch.code || `B${branch.id}`).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const code = isPrimary ? resDef.code : `${branchCodePrefix}-${resDef.code}`;
      if (resourceIdByCode.has(code)) {
        const existingId = resourceIdByCode.get(code);
        if (!idsForBase.includes(existingId)) idsForBase.push(existingId);
        continue;
      }
      const id = await repos.resource.saveResource(tenantId, {
        preset_key: presetKey,
        branch_id: branch.id,
        category: resDef.category || 'room',
        code,
        name: isPrimary ? resDef.name : `${resDef.name} (${branch.name})`,
        description: resDef.description || null,
        sharing_mode: resDef.sharing_mode || 'exclusive',
        capacity: resDef.capacity || 1,
        status: 'active',
      });
      resourceIdByCode.set(code, id);
      idsForBase.push(id);
    }
    resourceIdsByCode.set(resDef.code, [...new Set(idsForBase)]);
  }

  // 3. Services
  const createdServiceIds = [];
  const createdGroupServices = [];
  for (let i = 0; i < (catalog.services || []).length; i += 1) {
    const svc = catalog.services[i];
    const id = await repos.catalog.saveService(tenantId, {
      preset_key: presetKey,
      category_id: categoryIdBySlug.get(svc.categorySlug) || null,
      code: svc.code,
      name: svc.name,
      description: svc.description || null,
      image_url: svc.image_url || catalog.image || null,
      booking_mode: svc.booking_mode || 'appointment',
      reservation_unit: svc.reservation_unit || 'appointment',
      delivery_type: svc.delivery_type || 'physical',
      pricing_type: svc.pricing_type || 'fixed',
      price_minor: svc.price_minor ?? 0,
      currency: primaryBranch.currency || 'USD',
      duration_minutes: svc.duration_minutes ?? 60,
      prep_minutes: svc.prep_minutes ?? 0,
      cleanup_minutes: svc.cleanup_minutes ?? 0,
      buffer_before_minutes: svc.buffer_before_minutes ?? 0,
      buffer_after_minutes: svc.buffer_after_minutes ?? 0,
      min_capacity: svc.min_capacity ?? 1,
      max_capacity: svc.max_capacity ?? 1,
      requires_staff: svc.requires_staff !== false,
      requires_resource: Boolean(svc.requires_resource),
      policy_id: policy?.id ?? null,
      status: 'active',
      sort_order: i + 1,
      addons: svc.addons || [],
      variants: svc.variants || [],
    });

    if (Array.isArray(svc.resourceCodes) && svc.resourceCodes.length > 0) {
      const linkedIds = [];
      for (const code of svc.resourceCodes) {
        const list = resourceIdsByCode.get(code) || [];
        for (const rid of list) linkedIds.push(rid);
      }
      const links = [...new Set(linkedIds)]
        .filter(Boolean)
        .map((rid) => ({ resource_id: rid, is_required: true, quantity_required: 1 }));
      if (links.length > 0) {
        await repos.resource.linkServiceResources(id, links);
      }
    }

    createdServiceIds.push(id);
    if (svc.booking_mode === 'group') {
      createdGroupServices.push({ id, svc });
    }
  }

  // 4. Staff (only for industries with staff roles)
  // Assign each seeded professional to one explicit branch so identical shifts
  // are never duplicated across multiple branches (preventing false cross-branch conflicts).
  const createdStaffIds = [];
  const staffList = catalog.staff || [];
  for (let sIdx = 0; sIdx < staffList.length; sIdx += 1) {
    const st = staffList[sIdx];
    const assignedBranchId =
      Array.isArray(st.branchIds) && st.branchIds.length > 0
        ? st.branchIds[0]
        : branchIds.length > 1
        ? branchIds[sIdx % branchIds.length]
        : primaryBranch.id;
    const assignedBranchIds = [assignedBranchId];
    const shiftBuilder = st.shiftFn;
    const shifts = typeof shiftBuilder === 'function' ? shiftBuilder(assignedBranchId) : [];
    const staffId = await repos.staff.saveStaff(tenantId, {
      preset_key: presetKey,
      display_name: st.display_name,
      title: st.title || null,
      email: st.email || null,
      avatar_url: st.avatar_url ?? null,
      skills_json: st.skills_json || [],
      branchIds: assignedBranchIds,
      services: createdServiceIds.map((sid) => ({ service_id: sid })),
      shifts,
      breaks: [{ day_of_week: null, start_time: '13:00:00', end_time: '13:30:00', label: 'Break' }],
      is_active: true,
    });
    createdStaffIds.push(staffId);
  }

  // 5. Upcoming group/event sessions for group-mode services
  const todayStr = new Date().toISOString().slice(0, 10);
  const tz = primaryBranch.timezone || 'America/New_York';
  for (const { id: serviceId, svc } of createdGroupServices) {
    const firstResId = (svc.resourceCodes || []).map((c) => resourceIdByCode.get(c)).filter(Boolean)[0] || null;
    for (let d = 1; d <= 4; d += 1) {
      const day = addDaysToDateStr(todayStr, d);
      const startAt = localDateTimeToUtc(day, '10:00:00', tz);
      const endAt = new Date(startAt.getTime() + Number(svc.duration_minutes || 60) * 60000);
      await repos.groups.saveSession(tenantId, {
        branch_id: primaryBranch.id,
        service_id: serviceId,
        staff_id: createdStaffIds[0] || null,
        resource_id: firstResId,
        title: `${svc.name} · ${day}`,
        start_at: startAt,
        end_at: endAt,
        max_capacity: svc.max_capacity || 12,
        min_attendance: 1,
        price_minor: svc.price_minor ?? 0,
      });
    }
  }

  return {
    skipped: false,
    presetKey,
    categories: categoryIdBySlug.size,
    resources: resourceIdByCode.size,
    services: createdServiceIds.length,
    staff: createdStaffIds.length,
    groupSessions: createdGroupServices.length * 4,
  };
}

if (isExecutedAsMain(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to auto-seed preset catalogs in production environment.');
    process.exit(1);
  }
  const arg = process.argv.find((a) => a.startsWith('--preset='));
  const targetPreset = arg ? arg.split('=')[1] : 'all';
  const keys = targetPreset === 'all' ? listIndustryCatalogKeys() : [targetPreset];

  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'universal_booking',
    timezone: 'Z',
  });
  const repos = createMysqlRepositories({
    pool,
    tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
  });

  Promise.resolve()
    .then(async () => {
      const results = [];
      for (const k of keys) {
        results.push(await seedPresetCatalog(repos, 'default', k));
      }
      console.log('Preset catalog seed results:', JSON.stringify(results, null, 2));
      await pool.end();
    })
    .catch((err) => {
      console.error('Preset seed failed:', err);
      process.exit(1);
    });
}
