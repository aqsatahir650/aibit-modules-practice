import { generateOpaqueToken } from '../utils/tokens.js';
import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function createWaitlistService({ repos, notificationOutboxService }) {
  async function joinWaitlist(tenantId, data, customerId = null) {
    return repos.waitlist.createEntry(tenantId, {
      ...data,
      branch_id: data.branch_id ?? data.branchId,
      service_id: data.service_id ?? data.serviceId,
      staff_id: data.staff_id ?? data.staffId ?? null,
      resource_id: data.resource_id ?? data.resourceId ?? null,
      group_session_id: data.group_session_id ?? data.groupSessionId ?? null,
      desired_date: data.desired_date ?? data.desiredDate,
      customer_name: data.customer_name ?? data.customerName,
      customer_email: data.customer_email ?? data.customerEmail,
      customer_phone: data.customer_phone ?? data.customerPhone ?? null,
      time_window_start: data.time_window_start ?? data.timeWindowStart ?? null,
      time_window_end: data.time_window_end ?? data.timeWindowEnd ?? null,
      party_size: data.party_size ?? data.partySize ?? 1,
      external_customer_id: customerId,
    });
  }

  async function notifyNextWaitlistCandidate(tenantId, { branchId, serviceId, desiredDate }) {
    const entries = await repos.waitlist.listEntries(tenantId, {
      branchId,
      serviceId,
      desiredDate,
      status: 'waiting',
    });
    if (!entries.length) return null;
    const candidate = entries[0];
    const claimToken = generateOpaqueToken(16);
    const claimExpiresAt = new Date(Date.now() + 2 * 3600 * 1000);
    await repos.waitlist.updateEntryStatus(tenantId, candidate.id, {
      status: 'notified',
      claimToken,
      claimExpiresAt,
    });

    if (notificationOutboxService) {
      await notificationOutboxService.enqueueDirect({
        tenantId,
        eventKey: 'waitlist.available',
        channel: 'email',
        recipient: candidate.customer_email,
        dedupeKey: `waitlist:${candidate.id}:${claimToken}`,
        payload: {
          customerName: candidate.customer_name,
          desiredDate: candidate.desired_date,
          claimToken,
          claimExpiresAt: claimExpiresAt.toISOString(),
        },
      });
    }
    return { ...candidate, status: 'notified', claimToken, claimExpiresAt };
  }

  async function claimWaitlistEntry(tenantId, entryId, claimToken) {
    const entries = await repos.waitlist.listEntries(tenantId, {});
    const entry = entries.find((e) => Number(e.id) === Number(entryId));
    if (!entry || entry.claim_token !== claimToken) {
      throw new BookingError(404, ERROR_CODES.NOT_FOUND, 'Waitlist claim not found.');
    }
    if (entry.claim_expires_at && new Date(entry.claim_expires_at).getTime() <= Date.now()) {
      await repos.waitlist.updateEntryStatus(tenantId, entry.id, { status: 'expired' });
      throw new BookingError(409, ERROR_CODES.HOLD_EXPIRED, 'Waitlist claim window has expired.');
    }
    await repos.waitlist.updateEntryStatus(tenantId, entry.id, { status: 'claimed' });
    return { ...entry, status: 'claimed' };
  }

  return { joinWaitlist, notifyNextWaitlistCandidate, claimWaitlistEntry };
}
