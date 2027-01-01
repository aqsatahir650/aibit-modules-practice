import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

export function createGroupService({ repos }) {
  async function listAvailableSessions(tenantId, filters = {}) {
    return repos.groups.listSessions(tenantId, filters);
  }

  async function markAttendance(tenantId, sessionId, participantId, attendanceStatus) {
    const allowed = ['registered', 'checked_in', 'attended', 'no_show', 'cancelled'];
    if (!allowed.includes(attendanceStatus)) {
      throw new BookingError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid attendance status.');
    }
    await repos.groups.updateParticipantAttendance(participantId, attendanceStatus);
    return repos.groups.listParticipants(sessionId);
  }

  return { listAvailableSessions, markAttendance };
}
