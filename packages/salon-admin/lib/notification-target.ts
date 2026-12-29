const APPOINTMENT_TYPES = new Set([
  'new_booking',
  'appointment_rescheduled',
  'appointment_cancelled',
  'status_change',
  'appointment_status_change',
]);

const SUPPORT_TYPES = new Set(['new_support_request', 'support_request']);

type NotificationTarget = {
  related_id?: string | null;
  related_type?: string | null;
  type?: string | null;
};

function recordId(value: string | null | undefined): string | null {
  const id = String(value || '').trim();
  return id || null;
}

/** Admin page that shows the record this notification is about. */
export function notificationHref(notification: NotificationTarget): string | null {
  const id = recordId(notification.related_id);
  if (!id) return null;

  const relatedType = String(notification.related_type || '').trim();
  const type = String(notification.type || '').trim();
  const encoded = encodeURIComponent(id);

  if (relatedType === 'appointment' || APPOINTMENT_TYPES.has(type)) {
    return `/dashboard/appointments/?appointment_id=${encoded}`;
  }
  if (relatedType === 'support_request' || SUPPORT_TYPES.has(type)) {
    return `/dashboard/support/?support_id=${encoded}`;
  }
  return null;
}
