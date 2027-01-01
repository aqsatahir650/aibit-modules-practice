import cron from "node-cron";
import type { Knex } from "knex";
import { env } from "../config/env.js";
import type { MailService } from "../modules/mail/mail.service.js";
import { AppointmentStatusReminderService } from "../modules/appointments/appointment-status-reminder.service.js";

/**
 * Per-salon Completed/Missed status reminders:
 * - 30 minutes after that salon opens
 * - 15 minutes before that salon closes
 * Closed days: no email. Remind-only (never auto-updates status).
 *
 * Cron ticks frequently (UTC); the service gates on each salon's local hours.
 */
export function startAppointmentStatusReminderJob(db: Knex, mail: MailService) {
  if (!env.APPOINTMENT_STATUS_REMINDER_ENABLED) {
    console.log("[appointment-status-reminder] disabled via env");
    return { stop: () => undefined };
  }

  const service = new AppointmentStatusReminderService(db, mail);
  let running = false;

  const task = cron.schedule(
    env.APPOINTMENT_STATUS_REMINDER_CRON,
    async () => {
      const { SolutionService } = await import("../modules/solution/solution.service.js");
      if (!(await new SolutionService(db).isEnabled("salon.reminders"))) return;
      if (running) return;
      running = true;
      try {
        const result = await service.run();
        if (
          result.dueSalons > 0 ||
          result.sent > 0 ||
          result.failed > 0
        ) {
          console.log(
            "[appointment-status-reminder]",
            JSON.stringify({
              checkedSalons: result.checkedSalons,
              dueSalons: result.dueSalons,
              sent: result.sent,
              skippedClosed: result.skippedClosed,
              skippedAlreadySent: result.skippedAlreadySent,
              skippedNoRecipients: result.skippedNoRecipients,
              failed: result.failed,
            })
          );
        }
      } catch (err) {
        console.error("[appointment-status-reminder] tick failed:", err);
      } finally {
        running = false;
      }
    },
    { timezone: "UTC" }
  );

  return task;
}
