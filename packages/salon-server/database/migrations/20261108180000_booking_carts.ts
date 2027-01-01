import type { Knex } from "knex";

/**
 * Persistent booking cart (customer app + website).
 * Drafts only — does NOT reserve appointment slots.
 * Owner is either user_id (logged-in) or guest_token (anonymous).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE booking_carts (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NULL,
      guest_token VARCHAR(64) NULL,
      salon_id CHAR(36) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_booking_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_booking_cart_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      CONSTRAINT chk_booking_cart_owner CHECK (
        (user_id IS NOT NULL AND guest_token IS NULL) OR
        (user_id IS NULL AND guest_token IS NOT NULL)
      ),
      UNIQUE KEY uq_booking_cart_user_salon (user_id, salon_id),
      UNIQUE KEY uq_booking_cart_guest_salon (guest_token, salon_id),
      KEY idx_booking_cart_salon (salon_id),
      KEY idx_booking_cart_guest (guest_token)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await knex.raw(`
    CREATE TABLE booking_cart_items (
      id CHAR(36) NOT NULL PRIMARY KEY,
      cart_id CHAR(36) NOT NULL,
      booking_type VARCHAR(16) NOT NULL,
      salon_id CHAR(36) NOT NULL,
      offer_id CHAR(36) NULL,
      scheduling_mode VARCHAR(16) NOT NULL DEFAULT 'continuous',
      package_manage_mode VARCHAR(16) NULL,
      services JSON NOT NULL,
      day_selections JSON NULL,
      pricing_snapshot JSON NULL,
      offer_policy_snapshot JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_booking_cart_item_cart FOREIGN KEY (cart_id) REFERENCES booking_carts(id) ON DELETE CASCADE,
      CONSTRAINT fk_booking_cart_item_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      CONSTRAINT fk_booking_cart_item_offer FOREIGN KEY (offer_id) REFERENCES hero_offers(id) ON DELETE SET NULL,
      CONSTRAINT chk_cart_item_booking_type CHECK (booking_type IN ('normal', 'multi_day', 'offer')),
      CONSTRAINT chk_cart_item_scheduling CHECK (scheduling_mode IN ('continuous', 'per_service')),
      CONSTRAINT chk_cart_item_manage CHECK (
        package_manage_mode IS NULL OR package_manage_mode IN ('all', 'per_day')
      ),
      KEY idx_cart_item_cart (cart_id),
      KEY idx_cart_item_salon (salon_id),
      KEY idx_cart_item_offer (offer_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("booking_cart_items");
  await knex.schema.dropTableIfExists("booking_carts");
}
