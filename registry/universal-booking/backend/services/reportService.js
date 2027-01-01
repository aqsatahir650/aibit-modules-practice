import { toCsv } from '../utils/csv.js';

export function createReportService({ repos }) {
  async function getDashboardReport(tenantId, filters = {}) {
    const metrics = await repos.reports.getOverviewMetrics(tenantId, filters);
    const total = metrics.summary.totalBookings || 0;
    const completedOrConfirmed = metrics.summary.confirmedBookings + metrics.summary.completedBookings;
    const byBranch = Array.isArray(metrics.byBranch) ? metrics.byBranch : [];
    const hasMixed = Boolean(metrics.hasMixedCurrencies);
    const topBranchByRevenue =
      !hasMixed && byBranch.length > 0
        ? [...byBranch].sort((a, b) => (b.collectedPaymentMinor || 0) - (a.collectedPaymentMinor || 0))[0]
        : null;
    const topBranchByVolume =
      byBranch.length > 0
        ? [...byBranch].sort((a, b) => (b.totalBookings || 0) - (a.totalBookings || 0))[0]
        : null;
    return {
      ...metrics,
      summary: {
        ...metrics.summary,
        noShowRatePct: total > 0 ? Number(((metrics.summary.noShowBookings / total) * 100).toFixed(2)) : 0,
        averageBookingValueMinor:
          !hasMixed && completedOrConfirmed > 0
            ? Math.round(metrics.summary.recognizedRevenueMinor / completedOrConfirmed)
            : 0,
      },
      topBranchByRevenue,
      topBranchByVolume,
    };
  }

  async function exportBookingsCsv(tenantId, filters = {}) {
    const { items } = await repos.booking.listBookings(tenantId, { ...filters, page: 1, limit: 1000 });
    return toCsv(
      items.map((b) => {
        const total = Number(b.total_minor || 0);
        const paid = Number(b.paid_minor || 0);
        const waived = Number(b.waived_fee_minor || 0);
        const refunded = Number(b.refunded_minor || 0);
        const due = ['cancelled', 'rejected'].includes(b.status) ? 0 : Math.max(0, total - paid - waived);
        return {
          reference_code: b.reference_code,
          booking_source: b.booking_source || 'customer_web',
          communication_channel: b.communication_channel || '',
          status: b.status,
          payment_status: b.payment_status,
          customer_name: `${b.customer_first_name} ${b.customer_last_name || ''}`.trim(),
          customer_email: b.customer_email,
          start_at: new Date(b.start_at).toISOString(),
          end_at: new Date(b.end_at).toISOString(),
          subtotal_major: (Number(b.subtotal_minor || 0) / 100).toFixed(2),
          discount_major: (Number(b.discount_minor || 0) / 100).toFixed(2),
          tax_major: (Number(b.tax_minor || 0) / 100).toFixed(2),
          fee_major: (Number(b.fee_minor || 0) / 100).toFixed(2),
          total_major: (total / 100).toFixed(2),
          paid_major: (paid / 100).toFixed(2),
          refunded_major: (refunded / 100).toFixed(2),
          net_major: (Math.max(0, paid - refunded) / 100).toFixed(2),
          due_major: (due / 100).toFixed(2),
          currency: b.currency,
        };
      }),
      [
        { key: 'reference_code', label: 'Reference' },
        { key: 'booking_source', label: 'Source' },
        { key: 'communication_channel', label: 'Channel' },
        { key: 'status', label: 'Booking Status' },
        { key: 'payment_status', label: 'Payment Status' },
        { key: 'customer_name', label: 'Customer' },
        { key: 'customer_email', label: 'Email' },
        { key: 'start_at', label: 'Start (UTC)' },
        { key: 'end_at', label: 'End (UTC)' },
        { key: 'subtotal_major', label: 'Subtotal' },
        { key: 'discount_major', label: 'Discount' },
        { key: 'tax_major', label: 'Tax' },
        { key: 'fee_major', label: 'Fees' },
        { key: 'total_major', label: 'Recognized Total' },
        { key: 'paid_major', label: 'Collected Payment' },
        { key: 'refunded_major', label: 'Refunded' },
        { key: 'net_major', label: 'Net Collections' },
        { key: 'due_major', label: 'Outstanding Due' },
        { key: 'currency', label: 'Currency' },
      ]
    );
  }

  return { getDashboardReport, exportBookingsCsv };
}
