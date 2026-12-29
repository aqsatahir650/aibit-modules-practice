import cron from "node-cron";
import type { Knex } from "knex";
import type { CampaignService } from "../modules/campaigns/campaign.service.js";

/** Process due scheduled insight campaigns every minute. */
export function startCampaignSendJob(db: Knex, campaigns: CampaignService) {
  let running = false;
  const task = cron.schedule(
    "* * * * *",
    async () => {
      if (running) return;
      running = true;
      try {
        const { SolutionService } = await import("../modules/solution/solution.service.js");
        if (!(await new SolutionService(db).isEnabled("salon.campaigns"))) return;
        const result = await campaigns.processDue(25);
        if (result.processed > 0) {
          console.log("[campaign-send]", JSON.stringify(result));
        }
      } catch (err) {
        console.error("[campaign-send] tick failed:", err);
      } finally {
        running = false;
      }
    },
    { timezone: "UTC" },
  );
  return task;
}
