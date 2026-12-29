import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE TABLE users (
      id CHAR(36) NOT NULL PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      password_hash VARCHAR(255) NULL,
      email_verified_at DATETIME(3) NULL,
      last_login_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_users_email (email)
    )
  `);

  await knex.raw(`
    CREATE TABLE refresh_tokens (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      token_hash CHAR(64) NOT NULL,
      audience VARCHAR(32) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE KEY uq_refresh_hash (token_hash),
      KEY idx_refresh_user (user_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE email_tokens (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      purpose ENUM('verify_email','reset_password') NOT NULL,
      token_hash CHAR(64) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      consumed_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_email_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE KEY uq_email_token_hash (token_hash)
    )
  `);

  await knex.raw(`
    CREATE TABLE salons (
      id CHAR(36) NOT NULL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      slug VARCHAR(160) NULL,
      email VARCHAR(255) NULL,
      phone VARCHAR(50) NULL,
      country_code VARCHAR(16) NULL,
      location TEXT NULL,
      city VARCHAR(120) NULL,
      description TEXT NULL,
      image_urls JSON NULL,
      map_image_urls JSON NULL,
      business_hours JSON NULL,
      additional_info JSON NULL,
      default_professional_schedule JSON NULL,
      latitude DECIMAL(10,7) NULL,
      longitude DECIMAL(10,7) NULL,
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Karachi',
      rating DECIMAL(3,2) NOT NULL DEFAULT 0,
      total_reviews INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      salon_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      deleted_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_salons_slug (slug),
      UNIQUE KEY uq_salons_reference (reference_id),
      KEY idx_salons_active (is_active, deleted_at)
    )
  `);

  await knex.raw(`
    CREATE TABLE profiles (
      id CHAR(36) NOT NULL PRIMARY KEY,
      first_name VARCHAR(120) NULL,
      last_name VARCHAR(120) NULL,
      mobile VARCHAR(40) NULL,
      country_code VARCHAR(16) NULL,
      email VARCHAR(255) NULL,
      date_of_birth DATE NULL,
      gender VARCHAR(24) NULL,
      profile_image_url TEXT NULL,
      role VARCHAR(32) NOT NULL DEFAULT 'customer',
      account_status VARCHAR(24) NOT NULL DEFAULT 'active',
      deactivated_at DATETIME(3) NULL,
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      preferred_salon_id CHAR(36) NULL,
      customer_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_profiles_user FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_profiles_salon FOREIGN KEY (preferred_salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT chk_profiles_role CHECK (role IN ('customer','web_customer','admin')),
      CONSTRAINT chk_profiles_status CHECK (account_status IN ('active','inactive')),
      UNIQUE KEY uq_profiles_reference (reference_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE admins (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      admin_type VARCHAR(32) NOT NULL DEFAULT 'admin',
      role VARCHAR(16) NOT NULL DEFAULT 'admin',
      permissions JSON NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      last_login DATETIME(3) NULL,
      created_by CHAR(36) NULL,
      mobile TEXT NULL,
      country_code VARCHAR(16) NULL,
      profile_image_url TEXT NULL,
      salon_id CHAR(36) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_admins_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_admins_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT chk_admins_type CHECK (admin_type IN ('super_admin','admin','moderator')),
      CONSTRAINT chk_admins_role CHECK (role = 'admin'),
      UNIQUE KEY uq_admins_user (user_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE service_categories (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      name VARCHAR(255) NOT NULL,
      description TEXT NULL,
      icon VARCHAR(120) NULL,
      sort_order INT NOT NULL DEFAULT 0,
      category_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_categories_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      UNIQUE KEY uq_categories_reference (reference_id),
      KEY idx_categories_salon (salon_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE services (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      category_id CHAR(36) NULL,
      name VARCHAR(255) NOT NULL,
      description TEXT NULL,
      duration_minutes INT NOT NULL,
      price_from DECIMAL(12,2) NOT NULL,
      base_currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      service_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_services_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT fk_services_category FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE SET NULL,
      UNIQUE KEY uq_services_reference (reference_id),
      KEY idx_services_salon_active (salon_id, is_active)
    )
  `);

  await knex.raw(`
    CREATE TABLE professionals (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      name VARCHAR(255) NOT NULL,
      role VARCHAR(120) NOT NULL,
      rating DECIMAL(3,2) NOT NULL DEFAULT 0,
      image_url TEXT NULL,
      bio TEXT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      professional_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_professionals_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      UNIQUE KEY uq_professionals_reference (reference_id),
      KEY idx_professionals_salon_active (salon_id, is_active)
    )
  `);

  await knex.raw(`
    CREATE TABLE professional_specializations (
      id CHAR(36) NOT NULL PRIMARY KEY,
      professional_id CHAR(36) NOT NULL,
      category_id CHAR(36) NOT NULL,
      excluded_service_ids JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_spec_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE CASCADE,
      CONSTRAINT fk_spec_cat FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE CASCADE,
      UNIQUE KEY uq_spec_pro_cat (professional_id, category_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE professional_schedules (
      professional_id CHAR(36) NOT NULL PRIMARY KEY,
      schedule JSON NOT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_ps_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE CASCADE
    )
  `);

  await knex.raw(`
    CREATE TABLE hero_offers (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NOT NULL,
      parent_id CHAR(36) NULL,
      title VARCHAR(255) NOT NULL,
      subtitle TEXT NULL,
      cta_label VARCHAR(120) NOT NULL DEFAULT 'Book now',
      image_url TEXT NOT NULL,
      discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
      sort_order INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      starts_at DATETIME(3) NULL,
      ends_at DATETIME(3) NULL,
      total_days INT NULL,
      payment_methods VARCHAR(16) NOT NULL DEFAULT 'both',
      allow_reschedule TINYINT(1) NOT NULL DEFAULT 1,
      allow_cancel TINYINT(1) NOT NULL DEFAULT 1,
      override_reschedule_policy TINYINT(1) NOT NULL DEFAULT 0,
      override_cancel_policy TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_offers_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      CONSTRAINT fk_offers_parent FOREIGN KEY (parent_id) REFERENCES hero_offers(id) ON DELETE CASCADE,
      CONSTRAINT chk_offers_discount CHECK (discount_percent >= 0 AND discount_percent <= 100),
      CONSTRAINT chk_offers_pay CHECK (payment_methods IN ('cash','card','both')),
      KEY idx_offers_salon_active (salon_id, is_active)
    )
  `);

  await knex.raw(`
    CREATE TABLE hero_offer_services (
      offer_id CHAR(36) NOT NULL,
      service_id CHAR(36) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      day_number INT NOT NULL DEFAULT 1,
      PRIMARY KEY (offer_id, service_id, day_number),
      CONSTRAINT fk_hos_offer FOREIGN KEY (offer_id) REFERENCES hero_offers(id) ON DELETE CASCADE,
      CONSTRAINT fk_hos_service FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
    )
  `);

  await knex.raw(`
    CREATE TABLE cancellation_policies (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      fee_policy_enabled TINYINT(1) NOT NULL DEFAULT 0,
      fee_window_hours INT NOT NULL DEFAULT 24,
      fee_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
      cutoff_policy_enabled TINYINT(1) NOT NULL DEFAULT 0,
      cutoff_hours_before INT NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_cancel_pol_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      UNIQUE KEY uq_cancel_pol_salon (salon_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE reschedule_policies (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      fee_policy_enabled TINYINT(1) NOT NULL DEFAULT 0,
      fee_window_hours INT NOT NULL DEFAULT 24,
      fee_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
      cutoff_policy_enabled TINYINT(1) NOT NULL DEFAULT 0,
      cutoff_hours_before INT NOT NULL DEFAULT 0,
      max_reschedules_enabled TINYINT(1) NOT NULL DEFAULT 0,
      max_reschedules INT NOT NULL DEFAULT 1,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_resched_pol_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      UNIQUE KEY uq_resched_pol_salon (salon_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE tax_policies (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      tax_percentage DECIMAL(5,2) NOT NULL DEFAULT 0,
      tax_enabled TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_tax_pol_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE CASCADE,
      UNIQUE KEY uq_tax_pol_salon (salon_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE appointments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NULL,
      profile_id CHAR(36) NULL,
      professional_id CHAR(36) NULL,
      salon_id CHAR(36) NULL,
      offer_id CHAR(36) NULL,
      group_booking_id CHAR(36) NULL,
      rescheduled_from_id CHAR(36) NULL,
      rescheduled_to_id CHAR(36) NULL,
      appointment_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NULL,
      appointment_time TIME NULL,
      total_amount DECIMAL(12,2) NOT NULL,
      duration_minutes INT NOT NULL,
      services JSON NOT NULL,
      professional_data JSON NULL,
      walkin_contact JSON NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'confirmed',
      payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid',
      payment_method VARCHAR(16) NOT NULL DEFAULT 'cash',
      payment_intent_id VARCHAR(120) NULL,
      notes TEXT NULL,
      is_payment_hold TINYINT(1) NOT NULL DEFAULT 0,
      reschedule_count INT NOT NULL DEFAULT 0,
      can_be_rescheduled TINYINT(1) NOT NULL DEFAULT 1,
      last_rescheduled_at DATETIME(3) NULL,
      cancelled_at DATETIME(3) NULL,
      cancellation_reason TEXT NULL,
      admin_cancellation_reason TEXT NULL,
      appointment_number INT NULL,
      payment_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      payment_reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_appt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_appt_profile FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE SET NULL,
      CONSTRAINT fk_appt_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE SET NULL,
      CONSTRAINT fk_appt_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT fk_appt_offer FOREIGN KEY (offer_id) REFERENCES hero_offers(id) ON DELETE SET NULL,
      CONSTRAINT chk_appt_status CHECK (status IN ('pending','confirmed','completed','cancelled','no_show')),
      CONSTRAINT chk_appt_pay_status CHECK (payment_status IN ('unpaid','paid','partial','refunded')),
      CONSTRAINT chk_appt_pay_method CHECK (payment_method IN ('cash','card','other')),
      UNIQUE KEY uq_appt_reference (reference_id),
      KEY idx_appt_user_date (user_id, appointment_date),
      KEY idx_appt_salon_date (salon_id, appointment_date, status),
      KEY idx_appt_pro_date (professional_id, appointment_date),
      KEY idx_appt_group (group_booking_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE appointment_segments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      appointment_id CHAR(36) NOT NULL,
      professional_id CHAR(36) NOT NULL,
      appointment_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      duration_minutes INT NOT NULL,
      CONSTRAINT fk_seg_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
      CONSTRAINT fk_seg_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE CASCADE,
      KEY idx_seg_pro_date (professional_id, appointment_date, start_time, end_time)
    )
  `);

  await knex.raw(`
    CREATE TABLE appointment_payments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      appointment_id CHAR(36) NOT NULL,
      user_id CHAR(36) NOT NULL,
      payment_type VARCHAR(32) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      amount_usd DECIMAL(12,2) NOT NULL,
      currency VARCHAR(8) NOT NULL DEFAULT 'usd',
      payment_intent_id VARCHAR(120) NULL,
      refund_id VARCHAR(120) NULL,
      policy_snapshot JSON NULL,
      meta JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_pay_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
      CONSTRAINT fk_pay_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT chk_pay_dir CHECK (direction IN ('charge','refund')),
      CONSTRAINT chk_pay_type CHECK (payment_type IN ('booking_charge','reschedule_fee','cancellation_fee','refund')),
      KEY idx_pay_appt (appointment_id),
      KEY idx_pay_intent (payment_intent_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE reviews (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NULL,
      professional_id CHAR(36) NULL,
      appointment_id CHAR(36) NULL,
      salon_id CHAR(36) NULL,
      rating INT NOT NULL,
      review_text TEXT NULL,
      reviewer_name VARCHAR(160) NULL,
      reviewer_avatar TEXT NULL,
      is_verified TINYINT(1) NOT NULL DEFAULT 0,
      is_hidden TINYINT(1) NOT NULL DEFAULT 0,
      review_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_rev_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_rev_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE CASCADE,
      CONSTRAINT fk_rev_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL,
      CONSTRAINT fk_rev_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT chk_rev_rating CHECK (rating >= 1 AND rating <= 5),
      UNIQUE KEY uq_reviews_reference (reference_id),
      KEY idx_reviews_salon (salon_id, is_hidden)
    )
  `);

  await knex.raw(`
    CREATE TABLE notifications (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      salon_id CHAR(36) NULL,
      title VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      message TEXT NOT NULL,
      type VARCHAR(64) NOT NULL,
      related_id VARCHAR(64) NULL,
      data JSON NULL,
      \`read\` TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_notif_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      KEY idx_notif_user_read (user_id, \`read\`, created_at)
    )
  `);

  await knex.raw(`
    CREATE TABLE admin_notifications (
      id CHAR(36) NOT NULL PRIMARY KEY,
      salon_id CHAR(36) NULL,
      type VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      related_id CHAR(36) NULL,
      related_type VARCHAR(64) NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      metadata JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_admin_notif_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      KEY idx_admin_notif_salon (salon_id, is_read, created_at)
    )
  `);

  await knex.raw(`
    CREATE TABLE support_requests (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NULL,
      salon_id CHAR(36) NULL,
      first_name VARCHAR(120) NULL,
      last_name VARCHAR(120) NULL,
      email VARCHAR(255) NULL,
      phone VARCHAR(40) NULL,
      note TEXT NOT NULL,
      admin_comment TEXT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      support_number INT NULL,
      year INT NULL,
      month INT NULL,
      reference_id VARCHAR(32) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_support_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_support_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      CONSTRAINT chk_support_status CHECK (status IN ('pending','in_progress','resolved','closed')),
      UNIQUE KEY uq_support_reference (reference_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE user_favorite_services (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      service_id CHAR(36) NOT NULL,
      professional_id CHAR(36) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_fav_svc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_fav_svc_svc FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE,
      CONSTRAINT fk_fav_svc_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE SET NULL,
      UNIQUE KEY uq_fav_svc (user_id, service_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE user_favorite_professionals (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      professional_id CHAR(36) NOT NULL,
      service_ids JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_fav_pro_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_fav_pro_pro FOREIGN KEY (professional_id) REFERENCES professionals(id) ON DELETE CASCADE,
      UNIQUE KEY uq_fav_pro (user_id, professional_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE user_favorite_appointments (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NOT NULL,
      appointment_id CHAR(36) NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_fav_appt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_fav_appt_appt FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
      UNIQUE KEY uq_fav_appt_user (user_id, appointment_id)
    )
  `);

  await knex.raw(`
    CREATE TABLE files (
      id CHAR(36) NOT NULL PRIMARY KEY,
      owner_user_id CHAR(36) NULL,
      salon_id CHAR(36) NULL,
      bucket VARCHAR(64) NOT NULL,
      path VARCHAR(512) NOT NULL,
      mime_type VARCHAR(120) NOT NULL,
      size_bytes INT NOT NULL,
      public_url TEXT NOT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT fk_files_user FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT fk_files_salon FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE SET NULL,
      KEY idx_files_bucket (bucket)
    )
  `);

  await knex.raw(`
    CREATE TABLE reference_counters (
      scope VARCHAR(32) NOT NULL,
      year INT NOT NULL,
      month INT NOT NULL,
      last_number INT NOT NULL DEFAULT 0,
      PRIMARY KEY (scope, year, month)
    )
  `);

  await knex.raw(`
    CREATE TABLE idempotency_keys (
      id CHAR(36) NOT NULL PRIMARY KEY,
      user_id CHAR(36) NULL,
      \`key\` VARCHAR(128) NOT NULL,
      request_hash CHAR(64) NOT NULL,
      response_json JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_idem_key (user_id, \`key\`)
    )
  `);

  await knex.raw(`
    CREATE TABLE audit_logs (
      id CHAR(36) NOT NULL PRIMARY KEY,
      actor_user_id CHAR(36) NULL,
      salon_id CHAR(36) NULL,
      module VARCHAR(64) NOT NULL,
      action VARCHAR(64) NOT NULL,
      entity_type VARCHAR(64) NULL,
      entity_id CHAR(36) NULL,
      metadata JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY idx_audit_salon (salon_id, created_at)
    )
  `);
}

export async function down(knex: Knex): Promise<void> {
  const tables = [
    "audit_logs",
    "idempotency_keys",
    "reference_counters",
    "files",
    "user_favorite_appointments",
    "user_favorite_professionals",
    "user_favorite_services",
    "support_requests",
    "admin_notifications",
    "notifications",
    "reviews",
    "appointment_payments",
    "appointment_segments",
    "appointments",
    "tax_policies",
    "reschedule_policies",
    "cancellation_policies",
    "hero_offer_services",
    "hero_offers",
    "professional_schedules",
    "professional_specializations",
    "professionals",
    "services",
    "service_categories",
    "admins",
    "profiles",
    "salons",
    "email_tokens",
    "refresh_tokens",
    "users",
  ];
  for (const table of tables) {
    await knex.raw(`DROP TABLE IF EXISTS ${table}`);
  }
}
