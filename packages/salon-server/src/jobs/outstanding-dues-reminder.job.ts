import cron from "node-cron";
import type { Knex } from "knex";
import { env } from "../config/env.js";
import type { MailService } from "../modules/mail/mail.service.js";
import { OutstandingDuesReminderService } from "../modules/payments/outstanding-dues-reminder.service.js";

/**
 * Soft outstanding-dues emails at each branch's local 10:00, every 3 days.
 *
 * Cron ticks every 15 minutes (UTC). The service gates on salon timezone so
 * only branches currently in the 10:00 local hour are processed; the send log
 * enforces the 3-day cooldown (and same-day idempotency within the hour).
 */
export function startOutstandingDuesReminderJob(db: Knex, mail: MailService) {
  if (!env.OUTSTANDING_DUES_REMINDER_ENABLED) {
    console.log("[outstanding-dues-reminder] disabled via env");
    return { stop: () => undefined };
  }

  const service = new OutstandingDuesReminderService(db, mail);
  let running = false;

  const task = cron.schedule(
    env.OUTSTANDING_DUES_REMINDER_CRON,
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
            "[outstanding-dues-reminder]",
            JSON.stringify({
              checkedSalons: result.checkedSalons,
              dueSalons: result.dueSalons,
              candidates: result.candidates,
              sent: result.sent,
              skippedCooldown: result.skippedCooldown,
              skippedNoEmail: result.skippedNoEmail,
              skippedCleared: result.skippedCleared,
              failed: result.failed,
            })
          );
        }
      } catch (err) {
        console.error("[outstanding-dues-reminder] tick failed:", err);
      } finally {
        running = false;
      }
    },
    { timezone: "UTC" }
  );

  return task;
}
