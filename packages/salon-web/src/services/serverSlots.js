/**
 * Slot helpers that compose times from the availability API.
 * When multiple package visit IDs are excluded, rebuilds from row window +
 * filtered busy (API only accepts one excludeAppointmentId).
 */

const parseTime = (t) => {
  if (!t) return null;
  const [h, m] = String(t).split(':');
  const hh = parseInt(h, 10);
  const mm = parseInt(m || '0', 10);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
};

const minutesToTime = (mins) => {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const slotKey = (professionalId, durationMinutes) =>
  `${String(professionalId)}:${Number(durationMinutes) || 0}`;

const toExcludeIdSet = (extraOpts = {}) => {
  const ids = new Set();
  if (extraOpts.excludeAppointmentId != null && extraOpts.excludeAppointmentId !== '') {
    ids.add(String(extraOpts.excludeAppointmentId));
  }
  (Array.isArray(extraOpts.excludeAppointmentIds) ? extraOpts.excludeAppointmentIds : []).forEach(
    (id) => {
      if (id != null && id !== '') ids.add(String(id));
    },
  );
  return ids;
};

const rebuildSlotsFromRow = (row, dateISO, durationMinutes, excludeIds) => {
  if (!row || row.open === false) return [];
  const startMin = parseTime(String(row.start || '').substring(0, 5));
  const endMin = parseTime(String(row.end || '').substring(0, 5));
  if (startMin == null || endMin == null || endMin <= startMin) return [];
  const duration = Math.max(1, Number(durationMinutes) || 60);
  const step = Math.max(1, Number(row.slotStepMinutes) || 15);
  let leadCutoff = -Infinity;
  if (dateISO && row.sameDayLeadMinutes != null && Number.isFinite(Number(row.sameDayLeadMinutes))) {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (String(dateISO).slice(0, 10) === todayIso) {
      leadCutoff = now.getHours() * 60 + now.getMinutes() + Number(row.sameDayLeadMinutes);
    }
  }
  const busy = (row.busy || [])
    .filter((b) => {
      const aid = b.appointment_id || b.appointmentId;
      return !(aid && excludeIds.has(String(aid)));
    })
    .map((b) => ({
      start: parseTime(String(b.start_time || b.start || '').substring(0, 5)),
      end: parseTime(String(b.end_time || b.end || '').substring(0, 5)),
    }))
    .filter((b) => b.start != null && b.end != null);

  const slots = [];
  for (let t = startMin; t + duration <= endMin; t += step) {
    if (t < leadCutoff) continue;
    const slotEnd = t + duration;
    if (busy.some((b) => t < b.end && b.start < slotEnd)) continue;
    slots.push(minutesToTime(t));
  }
  return slots;
};

/**
 * Fetch API slots grouped by professionalId + duration.
 * @returns {Promise<Record<string, Set<string>>>} keys `${proId}:${duration}` → Set of HH:mm
 */
export async function fetchServerSlotsByProDuration(apiAvailability, dateISO, requests, extraOpts = {}) {
  const byDur = new Map();
  (requests || []).forEach((r) => {
    const pid = String(r.professionalId || '').trim();
    const dur = Math.max(1, Number(r.durationMinutes) || 60);
    if (!pid) return;
    if (!byDur.has(dur)) byDur.set(dur, new Set());
    byDur.get(dur).add(pid);
  });

  const excludeIds = toExcludeIdSet(extraOpts);
  const apiOpts = { ...extraOpts };
  if (!apiOpts.excludeAppointmentId && excludeIds.size > 0) {
    apiOpts.excludeAppointmentId = [...excludeIds][0];
  }
  if (excludeIds.size > 0) {
    apiOpts.excludeAppointmentIds = [...excludeIds];
  }

  const out = {};
  await Promise.all(
    [...byDur.entries()].map(async ([dur, idSet]) => {
      const ids = [...idSet];
      if (!dateISO || ids.length === 0) return;
      const rows = await apiAvailability(dateISO, ids, { durationMinutes: dur, ...apiOpts });
      (rows || []).forEach((row) => {
        const pid = String(row.professionalId || '');
        if (!pid) return;
        const leaked =
          excludeIds.size > 1 &&
          (row.busy || []).some((b) => {
            const aid = b.appointment_id || b.appointmentId;
            return aid && excludeIds.has(String(aid));
          });
        const starts = leaked
          ? rebuildSlotsFromRow(row, dateISO, dur, excludeIds)
          : (row.slots || []).map((s) => String(s).slice(0, 5));
        out[slotKey(pid, dur)] = new Set(starts);
      });
    }),
  );
  return out;
}

function getStarts(map, professionalId, durationMinutes) {
  const pid = String(professionalId);
  return (
    map[slotKey(pid, durationMinutes)] ||
    map[slotKey(pid.toLowerCase(), durationMinutes)] ||
    new Set()
  );
}

/**
 * Sequential multi-service starts from server slot lists only.
 * @param {'locked'|'any'} mode
 * @param {Array} steps locked: {professionalId, durationMinutes}[]; any: {professionalIds[], durationMinutes}[]
 */
export function sequentialStartsFromServerSlots({
  steps,
  slotsByProDuration,
  mode = 'locked',
}) {
  const normalized = (steps || [])
    .map((s) =>
      mode === 'any'
        ? {
            professionalIds: [...new Set((s.professionalIds || []).map(String).filter(Boolean))],
            durationMinutes: Math.max(1, Number(s.durationMinutes) || 0),
          }
        : {
            professionalId: String(s.professionalId || ''),
            durationMinutes: Math.max(1, Number(s.durationMinutes) || 0),
          },
    )
    .filter((s) =>
      mode === 'any'
        ? s.professionalIds.length > 0 && s.durationMinutes > 0
        : s.professionalId && s.durationMinutes > 0,
    );

  if (normalized.length === 0 || normalized.length !== (steps || []).length) return [];

  // If any required specialist has 0 slots on this date, sequential chain is impossible
  if (mode === 'locked') {
    const hasAnyEmptyStep = normalized.some(
      (s) => getStarts(slotsByProDuration, s.professionalId, s.durationMinutes).size === 0,
    );
    if (hasAnyEmptyStep) return [];
  } else if (mode === 'any') {
    const hasAnyUnfulfillableStep = normalized.some((s) =>
      s.professionalIds.every(
        (pid) => getStarts(slotsByProDuration, pid, s.durationMinutes).size === 0,
      ),
    );
    if (hasAnyUnfulfillableStep) return [];
  }

  const totalDur = normalized.reduce((sum, s) => sum + s.durationMinutes, 0);
  const first = normalized[0];
  const candidates = new Set();
  if (mode === 'any') {
    first.professionalIds.forEach((pid) => {
      getStarts(slotsByProDuration, pid, first.durationMinutes).forEach((t) => candidates.add(t));
    });
  } else {
    getStarts(slotsByProDuration, first.professionalId, first.durationMinutes).forEach((t) =>
      candidates.add(t),
    );
  }

  const results = [];
  [...candidates].sort().forEach((startStr) => {
    const start = parseTime(startStr);
    if (start == null) return;
    let cursor = start;
    let ok = true;
    for (const step of normalized) {
      const want = minutesToTime(cursor);
      if (mode === 'any') {
        const pick = step.professionalIds.find((pid) =>
          getStarts(slotsByProDuration, pid, step.durationMinutes).has(want),
        );
        if (!pick) {
          ok = false;
          break;
        }
      } else if (!getStarts(slotsByProDuration, step.professionalId, step.durationMinutes).has(want)) {
        ok = false;
        break;
      }
      cursor += step.durationMinutes;
    }
    if (ok) {
      results.push({ start: startStr, end: minutesToTime(start + totalDur) });
    }
  });
  return results;
}

export { parseTime, minutesToTime, slotKey, getStarts };
