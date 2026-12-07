import express from 'express';
import { PERMISSIONS } from '../../core/authorization/authAdapter.js';

export function createAnalyticsService({ db }) {
  async function getDashboardStats(tenantId = 'default', { fromDate = null, toDate = null } = {}) {
    let dateFilter = '';
    const params = [tenantId];
    if (fromDate) {
      dateFilter += ' AND start_at >= ?';
      params.push(`${fromDate} 00:00:00`);
    }
    if (toDate) {
      dateFilter += ' AND start_at <= ?';
      params.push(`${toDate} 23:59:59`);
    }

    const [summaryRows] = await db.query(
      `SELECT
        COUNT(*) AS totalBookings,
        SUM(CASE WHEN DATE(start_at) = UTC_DATE() THEN 1 ELSE 0 END) AS todaysBookings,
        SUM(CASE WHEN start_at >= UTC_TIMESTAMP() AND status IN ('confirmed', 'pending') THEN 1 ELSE 0 END) AS upcomingBookings,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingBookings,
        SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmedBookings,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelledBookings,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completedBookings,
        SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS noShowBookings,
        SUM(CASE WHEN status IN ('confirmed', 'completed') THEN price_minor_units ELSE 0 END) AS totalRevenueMinorUnits
      FROM booking_reservations
      WHERE tenant_id = ? ${dateFilter}`,
      params
    );

    const row = summaryRows[0] || {};
    const total = Number(row.totalBookings || 0);
    const cancelled = Number(row.cancelledBookings || 0);

    const [popularServices] = await db.query(
      `SELECT s.id, s.name, COUNT(r.id) AS booking_count, SUM(r.price_minor_units) AS revenue_minor_units
       FROM booking_reservations r
       JOIN booking_services s ON s.id = r.service_id
       WHERE r.tenant_id = ? ${dateFilter}
       GROUP BY s.id, s.name
       ORDER BY booking_count DESC
       LIMIT 8`,
      params
    );

    return {
      totalBookings: total,
      todaysBookings: Number(row.todaysBookings || 0),
      upcomingBookings: Number(row.upcomingBookings || 0),
      pendingBookings: Number(row.pendingBookings || 0),
      confirmedBookings: Number(row.confirmedBookings || 0),
      cancelledBookings: cancelled,
      completedBookings: Number(row.completedBookings || 0),
      noShowBookings: Number(row.noShowBookings || 0),
      cancellationRate: total > 0 ? Number(((cancelled / total) * 100).toFixed(1)) : 0,
      totalRevenueMinorUnits: Number(row.totalRevenueMinorUnits || 0),
      popularServices,
    };
  }

  async function getBookingTrends(tenantId = 'default', { days = 14 } = {}) {
    const safeDays = Math.min(90, Math.max(7, Number(days)));
    const [rows] = await db.query(
      `SELECT DATE_FORMAT(start_at, '%Y-%m-%d') AS date,
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
              SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
       FROM booking_reservations
       WHERE tenant_id = ? AND start_at >= DATE_SUB(UTC_DATE(), INTERVAL ? DAY)
       GROUP BY DATE_FORMAT(start_at, '%Y-%m-%d')
       ORDER BY date ASC`,
      [tenantId, safeDays]
    );
    return rows;
  }

  async function getResourceUtilization(tenantId = 'default') {
    const [rows] = await db.query(
      `SELECT res.id, res.name, res.capacity,
              COUNT(r.id) AS total_bookings,
              COALESCE(SUM(CASE WHEN r.status IN ('confirmed', 'completed') THEN r.duration_minutes ELSE 0 END), 0) AS booked_minutes
       FROM booking_resources res
       LEFT JOIN booking_reservations r ON r.resource_id = res.id AND r.tenant_id = res.tenant_id
       WHERE res.tenant_id = ? AND res.is_active = 1
       GROUP BY res.id, res.name, res.capacity
       ORDER BY booked_minutes DESC`,
      [tenantId]
    );
    return rows;
  }

  return { getDashboardStats, getBookingTrends, getResourceUtilization };
}

export function createAnalyticsRouter({ analyticsService, featureRegistry, authGuard }) {
  const router = express.Router();

  router.get(
    '/stats',
    featureRegistry.requireFeature('dashboardAnalytics'),
    authGuard.requirePermission(PERMISSIONS.VIEW_REPORTS),
    async (req, res, next) => {
      try {
        const data = await analyticsService.getDashboardStats(req.bookingTenantId || 'default', req.query);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get(
    '/trends',
    featureRegistry.requireFeature('dashboardAnalytics'),
    authGuard.requirePermission(PERMISSIONS.VIEW_REPORTS),
    async (req, res, next) => {
      try {
        const data = await analyticsService.getBookingTrends(req.bookingTenantId || 'default', req.query);
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  router.get(
    '/resource-utilization',
    featureRegistry.requireFeature('dashboardAnalytics'),
    authGuard.requirePermission(PERMISSIONS.VIEW_REPORTS),
    async (req, res, next) => {
      try {
        const data = await analyticsService.getResourceUtilization(req.bookingTenantId || 'default');
        res.json({ success: true, data });
      } catch (err) { next(err); }
    }
  );

  return router;
}
