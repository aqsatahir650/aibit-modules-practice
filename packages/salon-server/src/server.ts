import { mkdir } from "node:fs/promises";
import { env } from "./config/env.js";
import { createContainer } from "./container.js";
import { createDb } from "./database/connection.js";
import { startReminderJob } from "./jobs/reminder.job.js";
import { startOutstandingDuesReminderJob } from "./jobs/outstanding-dues-reminder.job.js";
import { startAppointmentStatusReminderJob } from "./jobs/appointment-status-reminder.job.js";
import { startCampaignSendJob } from "./jobs/campaign-send.job.js";
import { buildApp } from "./app.js";

async function main() {
  await mkdir(env.UPLOAD_DIR, { recursive: true });
  const db = createDb();
  const container = createContainer(db);
  const app = await buildApp(container);
  const job = startReminderJob(db, container.notifications);
  const duesReminderJob = startOutstandingDuesReminderJob(db, container.mail);
  const statusReminderJob = startAppointmentStatusReminderJob(db, container.mail);
  const campaignSendJob = startCampaignSendJob(db, container.campaigns);

  const shutdown = async () => {
    job.stop();
    duesReminderJob.stop();
    statusReminderJob.stop();
    campaignSendJob.stop();
    await app.close();
    await db.destroy();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Listen on all network interfaces (0.0.0.0) so LAN devices can connect
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
}

main().catch((error) => {
  console.error(error);
});