import cron from "node-cron";
import type { Knex } from "knex";
import { env } from "../config/env.js";
import { NotificationService } from "../modules/notifications/notification.service.js";

export function startReminderJob(db: Knex, notifications: NotificationService) {
  return cron.schedule(
    env.REMINDER_CRON,
    async () => {
      const { SolutionService } = await import("../modules/solution/solution.service.js");
      if (!(await new SolutionService(db).isEnabled("salon.reminders"))) return;
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const date = tomorrow.toISOString().slice(0, 10);
      const appointments = await db("appointments")
        .where({ appointment_date: date })
        .whereIn("status", ["pending", "confirmed"]);
      for (const appt of appointments) {
        if (!appt.user_id) continue;
        await notifications.createCustomer({
          userId: appt.user_id,
          title: "Tomorrow's Appointment",
          body: `Your appointment ${appt.reference_id} is scheduled tomorrow at ${appt.start_time}.`,
          type: "appointment_reminder",
          relatedId: appt.id,
          salonId: appt.salon_id,
        });
      }
    },
    { timezone: env.REMINDER_TIMEZONE },
  );
}
