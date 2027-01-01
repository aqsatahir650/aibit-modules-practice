import { tbl } from '../utils/tablePrefix.js';

export function createCatalogRepository({ prefix, query }) {
  const T_CATS = tbl(prefix, 'service_categories');
  const T_SVCS = tbl(prefix, 'services');
  const T_ADDONS = tbl(prefix, 'service_addons');
  const T_SBA = tbl(prefix, 'service_branch_availability');

  return {
    async listCategories(tenantId, { activeOnly = false, presetKey = null } = {}, conn = null) {
      const clauses = ['tenant_id = ?'];
      const params = [tenantId];
      if (activeOnly) clauses.push('is_active = 1');
      if (presetKey && presetKey !== 'all') {
        if (presetKey === 'multi-domain') {
          clauses.push(`(preset_key IS NULL OR preset_key = 'multi-domain')`);
        } else {
          clauses.push('preset_key = ?');
          params.push(presetKey);
        }
      }
      return query(`SELECT * FROM ${T_CATS} WHERE ${clauses.join(' AND ')} ORDER BY sort_order ASC, id ASC`, params, conn);
    },

    async saveCategory(tenantId, data, conn = null) {
      const slug =
        data.slug ||
        String(data.name || 'category')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      const status = data.status || (data.is_active === false ? 'inactive' : 'active');
      const isActive = status === 'active' && data.is_active !== false ? 1 : 0;
      if (data.id) {
        await query(
          `UPDATE ${T_CATS}
           SET slug = ?, name = ?, description = ?, parent_id = ?, image_url = ?, icon = ?, sort_order = ?, is_active = ?, status = ?, preset_key = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            slug,
            data.name,
            data.description ?? null,
            data.parent_id ?? null,
            data.image_url ?? null,
            data.icon ?? null,
            data.sort_order ?? 0,
            isActive,
            status,
            data.preset_key ?? null,
            data.id,
            tenantId,
          ],
          conn
        );
        return data.id;
      }
      const res = await query(
        `INSERT INTO ${T_CATS} (tenant_id, preset_key, parent_id, slug, name, description, image_url, icon, sort_order, is_active, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId,
          data.preset_key ?? null,
          data.parent_id ?? null,
          slug,
          data.name,
          data.description ?? null,
          data.image_url ?? null,
          data.icon ?? null,
          data.sort_order ?? 0,
          isActive,
          status,
        ],
        conn
      );
      return res.insertId;
    },

    async deleteCategory(tenantId, categoryId, { reassignToCategoryId = null } = {}, conn = null) {
      const activeSvcs = await query(
        `SELECT COUNT(*) AS cnt FROM ${T_SVCS} WHERE tenant_id = ? AND category_id = ? AND status != 'archived'`,
        [tenantId, categoryId],
        conn
      );
      const count = Number(activeSvcs[0]?.cnt || 0);
      if (count > 0) {
        if (!reassignToCategoryId) {
          return { blocked: true, activeServiceCount: count };
        }
        await query(
          `UPDATE ${T_SVCS} SET category_id = ? WHERE tenant_id = ? AND category_id = ?`,
          [reassignToCategoryId, tenantId, categoryId],
          conn
        );
      }
      await query(
        `UPDATE ${T_CATS} SET is_active = 0, status = 'archived' WHERE id = ? AND tenant_id = ?`,
        [categoryId, tenantId],
        conn
      );
      return { blocked: false, archived: true, reassignedCount: count };
    },

    async listServices(tenantId, { branchId = null, categoryId = null, includeInactive = false, presetKey = null } = {}, conn = null) {
      const clauses = ['s.tenant_id = ?'];
      const params = [tenantId];
      if (!includeInactive) {
        clauses.push(`s.status = 'active'`);
      } else {
        clauses.push(`s.status != 'archived'`);
      }
      if (categoryId) {
        clauses.push('s.category_id = ?');
        params.push(categoryId);
      }
      if (presetKey && presetKey !== 'all') {
        if (presetKey === 'multi-domain') {
          clauses.push(`(s.preset_key IS NULL OR s.preset_key = 'multi-domain')`);
        } else {
          clauses.push('s.preset_key = ?');
          params.push(presetKey);
        }
      }

      const services = await query(
        `SELECT s.*, c.name AS category_name, c.slug AS category_slug
         FROM ${T_SVCS} s
         LEFT JOIN ${T_CATS} c ON c.id = s.category_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY s.sort_order ASC, s.id ASC`,
        params,
        conn
      );
      if (!services.length) return [];

      const svcIds = services.map((s) => s.id);
      const placeholders = svcIds.map(() => '?').join(',');
      const addons = await query(
        `SELECT * FROM ${T_ADDONS} WHERE service_id IN (${placeholders}) AND is_active = 1 ORDER BY id ASC`,
        svcIds,
        conn
      );
      const branchAvail = await query(
        `SELECT * FROM ${T_SBA} WHERE service_id IN (${placeholders})`,
        svcIds,
        conn
      );
      const T_VARIANTS = tbl(prefix, 'service_variants');
      const variants = await query(
        `SELECT * FROM ${T_VARIANTS} WHERE service_id IN (${placeholders}) AND is_active = 1 ORDER BY sort_order ASC, id ASC`,
        svcIds,
        conn
      );

      return services
        .map((svc) => {
          const sbaRows = branchAvail.filter((b) => b.service_id === svc.id);
          let effectivePrice = Number(svc.price_minor);
          let availableInBranch = true;
          if (branchId && sbaRows.length > 0) {
            const match = sbaRows.find((b) => Number(b.branch_id) === Number(branchId));
            if (!match || !match.is_active) {
              availableInBranch = false;
            } else if (match.override_price_minor !== null) {
              effectivePrice = Number(match.override_price_minor);
            }
          }
          return {
            ...svc,
            effective_price_minor: effectivePrice,
            addons: addons.filter((a) => a.service_id === svc.id),
            variants: variants.filter((v) => v.service_id === svc.id),
            branchAvailability: sbaRows,
            _availableInBranch: availableInBranch,
          };
        })
        .filter((s) => !branchId || includeInactive || s._availableInBranch);
    },

    async getServiceById(tenantId, serviceId, conn = null) {
      const rows = await query(
        `SELECT s.*, c.name AS category_name FROM ${T_SVCS} s LEFT JOIN ${T_CATS} c ON c.id = s.category_id WHERE s.tenant_id = ? AND s.id = ? LIMIT 1`,
        [tenantId, serviceId],
        conn
      );
      if (!rows.length) return null;
      const T_VARIANTS = tbl(prefix, 'service_variants');
      const addons = await query(`SELECT * FROM ${T_ADDONS} WHERE service_id = ? ORDER BY id ASC`, [serviceId], conn);
      const variants = await query(`SELECT * FROM ${T_VARIANTS} WHERE service_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC`, [serviceId], conn);
      const branchAvailability = await query(`SELECT * FROM ${T_SBA} WHERE service_id = ?`, [serviceId], conn);
      return { ...rows[0], addons, variants, branchAvailability };
    },

    async saveService(tenantId, data, conn = null) {
      let serviceId = data.id;
      const onlineVisible = data.online_visible === false || data.online_visible === 0 ? 0 : 1;
      const depositOverride =
        data.deposit_override_bps === null || data.deposit_override_bps === undefined || data.deposit_override_bps === ''
          ? null
          : Number(data.deposit_override_bps);
      const minNotice =
        data.min_notice_minutes === null || data.min_notice_minutes === undefined || data.min_notice_minutes === ''
          ? null
          : Number(data.min_notice_minutes);
      const maxAdvance =
        data.max_advance_days === null || data.max_advance_days === undefined || data.max_advance_days === ''
          ? null
          : Number(data.max_advance_days);

      if (serviceId) {
        const existingRows = await query(
          `SELECT id FROM ${T_SVCS} WHERE id = ? AND tenant_id = ? LIMIT 1`,
          [Number(serviceId), tenantId],
          conn
        );
        if (!existingRows.length) {
          const err = new Error(`Service #${serviceId} not found.`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        serviceId = Number(serviceId);
        await query(
          `UPDATE ${T_SVCS}
           SET preset_key = ?, category_id = ?, code = ?, name = ?, description = ?, detailed_description = ?, instructions = ?,
               image_url = ?, booking_mode = ?, booking_format = ?, reservation_unit = ?, delivery_type = ?, delivery_method = ?,
               pricing_type = ?, pricing_model = ?, tax_category = ?, deposit_override_bps = ?, price_minor = ?, currency = ?,
               duration_minutes = ?, prep_minutes = ?, cleanup_minutes = ?, buffer_before_minutes = ?, buffer_after_minutes = ?,
               min_notice_minutes = ?, max_advance_days = ?, online_visible = ?,
               min_capacity = ?, max_capacity = ?, requires_staff = ?, requires_resource = ?,
               policy_id = ?, status = ?, sort_order = ?
           WHERE id = ? AND tenant_id = ?`,
          [
            data.preset_key ?? null,
            data.category_id ?? null,
            data.code,
            data.name,
            data.description ?? null,
            data.detailed_description ?? null,
            data.instructions ?? null,
            data.image_url ?? null,
            data.booking_mode || 'appointment',
            data.booking_format ?? null,
            data.reservation_unit || 'appointment',
            data.delivery_type || 'physical',
            data.delivery_method ?? null,
            data.pricing_type || 'fixed',
            data.pricing_model ?? data.pricing_type ?? 'fixed',
            data.tax_category ?? null,
            depositOverride,
            Number(data.price_minor || 0),
            data.currency || 'USD',
            Number(data.duration_minutes || 60),
            Number(data.prep_minutes || 0),
            Number(data.cleanup_minutes || 0),
            Number(data.buffer_before_minutes || 0),
            Number(data.buffer_after_minutes || 0),
            minNotice,
            maxAdvance,
            onlineVisible,
            Number(data.min_capacity || 1),
            Number(data.max_capacity || 1),
            data.requires_staff !== false ? 1 : 0,
            data.requires_resource ? 1 : 0,
            data.policy_id ?? null,
            data.status || 'active',
            Number(data.sort_order || 0),
            serviceId,
            tenantId,
          ],
          conn
        );
      } else {
        const res = await query(
          `INSERT INTO ${T_SVCS}
           (tenant_id, preset_key, category_id, code, name, description, detailed_description, instructions, image_url,
            booking_mode, booking_format, reservation_unit, delivery_type, delivery_method, pricing_type, pricing_model,
            tax_category, deposit_override_bps, price_minor, currency, duration_minutes, prep_minutes, cleanup_minutes,
            buffer_before_minutes, buffer_after_minutes, min_notice_minutes, max_advance_days, online_visible,
            min_capacity, max_capacity, requires_staff, requires_resource, policy_id, status, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            data.preset_key ?? null,
            data.category_id ?? null,
            data.code,
            data.name,
            data.description ?? null,
            data.detailed_description ?? null,
            data.instructions ?? null,
            data.image_url ?? null,
            data.booking_mode || 'appointment',
            data.booking_format ?? null,
            data.reservation_unit || 'appointment',
            data.delivery_type || 'physical',
            data.delivery_method ?? null,
            data.pricing_type || 'fixed',
            data.pricing_model ?? data.pricing_type ?? 'fixed',
            data.tax_category ?? null,
            depositOverride,
            Number(data.price_minor || 0),
            data.currency || 'USD',
            Number(data.duration_minutes || 60),
            Number(data.prep_minutes || 0),
            Number(data.cleanup_minutes || 0),
            Number(data.buffer_before_minutes || 0),
            Number(data.buffer_after_minutes || 0),
            minNotice,
            maxAdvance,
            onlineVisible,
            Number(data.min_capacity || 1),
            Number(data.max_capacity || 1),
            data.requires_staff !== false ? 1 : 0,
            data.requires_resource ? 1 : 0,
            data.policy_id ?? null,
            data.status || 'active',
            Number(data.sort_order || 0),
          ],
          conn
        );
        serviceId = res.insertId;
      }

      if (Array.isArray(data.addons)) {
        await query(`DELETE FROM ${T_ADDONS} WHERE service_id = ?`, [serviceId], conn);
        for (const a of data.addons) {
          await query(
            `INSERT INTO ${T_ADDONS} (service_id, name, description, price_minor, currency, extra_duration_minutes, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              serviceId,
              a.name,
              a.description ?? null,
              Number(a.price_minor || 0),
              a.currency || data.currency || 'USD',
              Number(a.extra_duration_minutes || 0),
              a.is_active !== false ? 1 : 0,
            ],
            conn
          );
        }
      }

      if (Array.isArray(data.branchAvailability)) {
        await query(`DELETE FROM ${T_SBA} WHERE service_id = ?`, [serviceId], conn);
        for (const ba of data.branchAvailability) {
          await query(
            `INSERT INTO ${T_SBA} (service_id, branch_id, override_price_minor, is_active) VALUES (?, ?, ?, ?)`,
            [serviceId, ba.branch_id, ba.override_price_minor ?? null, ba.is_active !== false ? 1 : 0],
            conn
          );
        }
      }

      if (Array.isArray(data.variants)) {
        const T_VARIANTS = tbl(prefix, 'service_variants');
        await query(`DELETE FROM ${T_VARIANTS} WHERE service_id = ?`, [serviceId], conn);
        for (let i = 0; i < data.variants.length; i += 1) {
          const v = data.variants[i];
          await query(
            `INSERT INTO ${T_VARIANTS} (tenant_id, service_id, variant_key, label, duration_minutes, price_minor, sort_order, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tenantId,
              serviceId,
              v.variant_key || v.variantKey || `var-${i + 1}`,
              v.label,
              v.duration_minutes ?? v.durationMinutes ?? null,
              v.price_minor ?? v.priceMinor ?? null,
              v.sort_order ?? i,
              v.is_active !== false ? 1 : 0,
            ],
            conn
          );
        }
      }
      return serviceId;
    },

    async archiveService(tenantId, serviceId, conn = null) {
      await query(
        `UPDATE ${T_SVCS} SET status = 'archived' WHERE id = ? AND tenant_id = ?`,
        [serviceId, tenantId],
        conn
      );
    },
  };
}
