import type { Knex } from "knex";

/**
 * Insights Promotions — real campaign persistence + per-recipient send log.
 * Email / in-app can deliver; WhatsApp / SMS stay draft/scheduled until a gateway is wired.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE insight_campaigns (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      created_by CHAR(36) NULL,
      title VARCHAR(120) NOT NULL,
      message TEXT NOT NULL,
      channel VARCHAR(16) NOT NULL,
      audience_key VARCHAR(32) NOT NULL DEFAULT 'all',
      discount_percent DECIMAL(6,2) NOT NULL DEFAULT 0,
      expected_response_rate DECIMAL(6,2) NOT NULL DEFAULT 0,
      status VARCHAR(16) NOT NULL DEFAULT 'draft',
      scheduled_at DATETIME(3) NULL,
      sent_at DATETIME(3) NULL,
      predicted_revenue DECIMAL(12,2) NOT NULL DEFAULT 0,
      audience_count INT NOT NULL DEFAULT 0,
      sent_count INT NOT NULL DEFAULT 0,
      failed_count INT NOT NULL DEFAULT 0,
      skipped_count INT NOT NULL DEFAULT 0,
      last_error TEXT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT chk_insight_campaign_channel CHECK (channel IN ('email','whatsapp','sms','in_app')),
      CONSTRAINT chk_insight_campaign_status CHECK (status IN ('draft','scheduled','sending','sent','failed','cancelled')),
      CONSTRAINT fk_insight_campaign_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT fk_insight_campaign_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      KEY idx_insight_campaign_salon (salon_id),
      KEY idx_insight_campaign_status_sched (status, scheduled_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await knex.raw(`
    CREATE TABLE insight_campaign_recipients (
      id CHAR(36) NOT NULL PRIMARY KEY,
      campaign_id CHAR(36) NOT NULL,
      user_id CHAR(36) NULL,
      email VARCHAR(255) NULL,
      display_name VARCHAR(160) NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      error TEXT NULL,
      sent_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT chk_insight_recip_status CHECK (status IN ('pending','sent','failed','skipped')),
      CONSTRAINT fk_insight_recip_campaign FOREIGN KEY (campaign_id) REFERENCES insight_campaigns(id) ON DELETE CASCADE,
      CONSTRAINT fk_insight_recip_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      KEY idx_insight_recip_campaign (campaign_id),
      KEY idx_insight_recip_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP TABLE IF EXISTS insight_campaign_recipients`);
  await knex.raw(`DROP TABLE IF EXISTS insight_campaigns`);
}
