export type StaffCatalogEntry = {
  id: string;
  name?: string | null;
};

function asObject(value: unknown): Record<string, any> | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof value === 'object' ? (value as Record<string, any>) : null;
}

function trimmedName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 ? name : null;
}

function getSortedSegments(appointment: any): any[] {
  const segments = Array.isArray(appointment?.appointment_segments)
    ? appointment.appointment_segments
    : [];
  return [...segments].sort((a, b) =>
    String(a?.start_time || '').localeCompare(String(b?.start_time || ''))
  );
}

export function getServiceProfessionalId(
  service: any,
  appointment?: any,
  serviceIndex?: number
): string | null {
  const direct =
    service?.professional_id ||
    service?.selectedProfessional?.id ||
    service?.finalizedProfessional?.id ||
    service?.assigned_professional_id ||
    service?.staff_id ||
    service?.professional?.id ||
    null;
  if (direct) return String(direct);

  const segments = getSortedSegments(appointment);
  const segment =
    segments.find(
      (seg) =>
        seg?.service_index === serviceIndex ||
        seg?.service_id === service?.service_id ||
        seg?.service_id === service?.id
    ) || (typeof serviceIndex === 'number' ? segments[serviceIndex] : null);

  return segment?.professional_id ? String(segment.professional_id) : null;
}

/**
 * Resolve the staff name for one service line.
 * Does not fall back to the appointment-level primary professional —
 * that person is often Day 1 staff on a multi-day deal.
 */
export function resolveServiceStaffName(
  service: any,
  appointment: any,
  options?: {
    serviceIndex?: number;
    professionals?: StaffCatalogEntry[];
  }
): string | null {
  const named =
    trimmedName(service?.professional_name) ||
    trimmedName(service?.selectedProfessional?.name) ||
    trimmedName(service?.finalizedProfessional?.name) ||
    trimmedName(service?.professional?.name) ||
    trimmedName(service?.assigned_professional_name) ||
    trimmedName(service?.staff_name);
  if (named) return named;

  const id = getServiceProfessionalId(service, appointment, options?.serviceIndex);
  if (id && options?.professionals?.length) {
    const match = options.professionals.find((pro) => String(pro.id) === String(id));
    const catalogName = trimmedName(match?.name);
    if (catalogName) return catalogName;
  }

  const proData = asObject(appointment?.professional_data);
  const listedProfessionals =
    proData && Array.isArray(proData.professionals) ? proData.professionals : [];
  if (id && listedProfessionals.length > 0) {
    const listed = listedProfessionals.find(
      (pro: any) => String(pro?.id || pro?.professional_id || '') === id
    );
    const listedName = trimmedName(listed?.name);
    if (listedName) return listedName;
  }

  if (id) {
    const segment = getSortedSegments(appointment).find(
      (seg) => String(seg?.professional_id || '') === id
    );
    const segmentName = trimmedName(segment?.professional_name);
    if (segmentName) return segmentName;
  }

  return null;
}

export function formatServiceStaffLabel(
  service: any,
  appointment: any,
  options?: {
    serviceIndex?: number;
    professionals?: StaffCatalogEntry[];
  }
): string {
  const serviceName = service?.service_name || service?.name || service?.title || 'Service';
  const staff = resolveServiceStaffName(service, appointment, options);
  return staff ? `${serviceName} — ${staff}` : serviceName;
}
