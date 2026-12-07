import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';

/**
 * Prevents spreadsheet formula injection (CSV Injection) when opened in Excel/Sheets.
 */
export function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const DEFAULT_EXPORT_COLUMNS = [
  'booking_reference',
  'status',
  'service_name',
  'resource_name',
  'customer_name',
  'customer_email',
  'start_at',
  'end_at',
  'duration_minutes',
  'price_minor_units',
  'currency',
];

export function createExportService({ bookingsService }) {
  async function generateCsv(tenantId = 'default', filters = {}, columns = DEFAULT_EXPORT_COLUMNS, actor) {
    const safeCols = (Array.isArray(columns) && columns.length ? columns : DEFAULT_EXPORT_COLUMNS)
      .filter((col) => DEFAULT_EXPORT_COLUMNS.includes(col) || ['notes', 'created_at', 'cancellation_reason'].includes(col));

    const result = await bookingsService.listBookings(
      tenantId,
      { ...filters, page: 1, pageSize: 1000 },
      actor
    );

    const header = safeCols.map(sanitizeCsvCell).join(',');
    const lines = result.items.map((row) =>
      safeCols.map((col) => sanitizeCsvCell(row[col])).join(',')
    );
    return [header, ...lines].join('\r\n');
  }

  return { generateCsv };
}

export function createExportRouter({ exportService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get(
    '/export',
    featureRegistry.requireFeature('csvExport'),
    authGuard.requirePermission(PERMISSIONS.EXPORT),
    async (req, res, next) => {
      try {
        const columns = req.query.columns ? String(req.query.columns).split(',') : undefined;
        const csv = await exportService.generateCsv(
          req.bookingTenantId || 'default',
          req.query,
          columns,
          req.bookingActor
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="bookings-export.csv"');
        res.send(csv);
      } catch (err) { next(err); }
    }
  );

  return router;
}
