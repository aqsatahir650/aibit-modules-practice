import type { Knex } from "knex";
import { errors } from "../../common/errors/app-error.js";
import { newId } from "../../common/ids.js";
import { mysqlUtcDateTimeToIso } from "../../common/mysql-datetime.js";
import { parsePagination } from "../../common/pagination.js";
import { EventBus } from "../../events/bus.js";

/** Knex dateStrings omit `Z`; stamp ISO so clients parse as UTC. */
function withUtcCreatedAt<T extends { created_at?: unknown }>(row: T): T {
  const iso = mysqlUtcDateTimeToIso(row.created_at);
  return iso ? { ...row, created_at: iso } : row;
}

export class NotificationService {
  constructor(
    private readonly db: Knex,
    private readonly events: EventBus,
  ) {}

  async createCustomer(input: {
    userId: string;
    title: string;
    body: string;
    type: string;
    relatedId?: string | null;
    salonId?: string | null;
    data?: Record<string, unknown> | null;
  }) {
    const dataPayload = {
      type: input.type,
      relatedId: input.relatedId ?? null,
      ...(input.data || {}),
    };
    const row = {
      id: newId(),
      user_id: input.userId,
      salon_id: input.salonId ?? null,
      title: input.title,
      body: input.body,
      message: input.body,
      type: input.type,
      related_id: input.relatedId ?? null,
      data: JSON.stringify(dataPayload),
      read: 0,
    };
    await this.db("notifications").insert(row);
    const notification = { ...row, created_at: new Date().toISOString() };
    this.events.emit("notification.created", { userId: input.userId, notification });
    return notification;
  }

  async createAdmin(input: {
    salonId?: string | null;
    type: string;
    title: string;
    message: string;
    relatedId?: string | null;
    relatedType?: string | null;
    metadata?: unknown;
  }) {
    const row = {
      id: newId(),
      salon_id: input.salonId ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      related_id: input.relatedId ?? null,
      related_type: input.relatedType ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      is_read: 0,
    };
    await this.db("admin_notifications").insert(row);
    const notification = { ...row, created_at: new Date().toISOString() };
    this.events.emit("admin_notification.created", { salonId: input.salonId, notification });
    return notification;
  }

  async listMine(userId: string, query: Record<string, unknown>, salonId?: string | null) {
    const { page, pageSize, offset } = parsePagination(query);
    let q = this.db("notifications").where({ user_id: userId });
    if (salonId) q = q.andWhere({ salon_id: salonId });
    const totalRow = await q.clone().count({ c: "*" }).first();
    const items = await q.clone().orderBy("created_at", "desc").limit(pageSize).offset(offset);
    const normalized = items.map((row) => {
      let data = row.data;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          data = null;
        }
      }
      return withUtcCreatedAt({ ...row, data });
    });
    return { items: normalized, page, pageSize, total: Number(totalRow?.c ?? 0) };
  }

  async markRead(userId: string, id: string) {
    await this.db("notifications").where({ id, user_id: userId }).update({ read: 1 });
    return { id, read: true };
  }

  async listAdmin(salonId: string | null, query: Record<string, unknown>, isHq: boolean) {
    const { page, pageSize, offset } = parsePagination(query);
    let q = this.db("admin_notifications");
    // Branch admins are locked to their salon. HQ can view all, or a selected branch when salonId is set.
    if (salonId) q = q.where({ salon_id: salonId });
    else if (!isHq) q = q.whereRaw("1 = 0");
    const totalRow = await q.clone().count({ c: "*" }).first();
    const items = await q.clone().orderBy("created_at", "desc").limit(pageSize).offset(offset);
    const normalized = items.map((row) => {
      let metadata = row.metadata;
      if (typeof metadata === "string") {
        try {
          metadata = JSON.parse(metadata);
        } catch {
          metadata = null;
        }
      }
      return withUtcCreatedAt({
        ...row,
        metadata,
        is_read: Boolean(row.is_read),
      });
    });
    return { items: normalized, page, pageSize, total: Number(totalRow?.c ?? 0) };
  }

  async markAdminRead(
    id: string,
    salonId?: string | null,
    actor?: { adminType?: string | null; salonId?: string | null },
  ) {
    const row = await this.db("admin_notifications").where({ id }).first();
    if (!row) throw errors.notFound("Notification not found");
    if (actor?.adminType !== "super_admin") {
      const scoped = salonId || actor?.salonId;
      if (row.salon_id && scoped && String(row.salon_id) !== String(scoped)) {
        throw errors.forbidden("Cross-branch access denied");
      }
    }
    await this.db("admin_notifications").where({ id }).update({ is_read: 1 });
    return { id, is_read: true };
  }
}
