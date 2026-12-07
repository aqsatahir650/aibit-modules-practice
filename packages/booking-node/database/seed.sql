-- Development Seed Data (Do NOT run automatically in production)

INSERT INTO booking_locations (id, tenant_id, name, address, timezone, is_active) VALUES
  (1, 'default', 'Main Studio', '140 Gulberg III, Lahore', 'Asia/Karachi', 1),
  (2, 'default', 'Remote / Online', 'Video & Phone Channels', 'Asia/Karachi', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO booking_service_categories (id, tenant_id, name, slug, description, sort_order, is_active) VALUES
  (1, 'default', 'Advisory & Strategy', 'advisory-strategy', 'Executive consultations and planning sessions.', 1, 1),
  (2, 'default', 'Technical & Design', 'technical-design', 'Architecture reviews, audits, and hands-on workshops.', 2, 1),
  (3, 'default', 'Facility & Rooms', 'facility-rooms', 'Bookable private rooms and studio equipment.', 3, 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO booking_services (id, tenant_id, category_id, name, description, duration_minutes, min_duration_minutes, max_duration_minutes, price_minor_units, currency, buffer_before_minutes, buffer_after_minutes, capacity, booking_mode, is_active) VALUES
  (1, 'default', 1, 'Initial Discovery Consultation', 'One-on-one 45-minute scoping and requirements review.', 45, 30, 60, 500000, 'PKR', 0, 15, 1, 'appointment', 1),
  (2, 'default', 1, 'Executive Strategy Session', 'Comprehensive 60-minute roadmap and operational planning session.', 60, 60, 120, 1200000, 'PKR', 5, 15, 1, 'appointment', 1),
  (3, 'default', 2, 'System Architecture Review', 'Deep-dive 90-minute technical review with actionable findings.', 90, 60, 120, 1800000, 'PKR', 10, 15, 1, 'fixed_duration', 1),
  (4, 'default', 3, 'Boardroom A Reservation', 'Equipped 10-person conference room with AV display.', 60, 30, 240, 400000, 'PKR', 0, 15, 1, 'appointment', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO booking_resource_types (id, tenant_id, code, label, is_active) VALUES
  (1, 'default', 'consultant', 'Consultant', 1),
  (2, 'default', 'specialist', 'Specialist', 1),
  (3, 'default', 'room', 'Meeting Room', 1)
ON DUPLICATE KEY UPDATE label = VALUES(label);

INSERT INTO booking_resources (id, tenant_id, resource_type_id, location_id, name, email, description, capacity, is_active) VALUES
  (1, 'default', 1, 1, 'Ayesha Siddiqui', 'ayesha.siddiqui@example.com', 'Principal Strategy Consultant specializing in SaaS operations.', 1, 1),
  (2, 'default', 2, 2, 'Bilal Ahmed', 'bilal.ahmed@example.com', 'Lead Solutions Architect covering distributed systems and APIs.', 1, 1),
  (3, 'default', 1, 1, 'Sana Tariq', 'sana.tariq@example.com', 'Client Advisory Specialist for onboarding and process optimization.', 1, 1),
  (4, 'default', 3, 1, 'Boardroom A', NULL, 'Quiet glass-walled meeting room on Floor 3.', 1, 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT IGNORE INTO booking_resource_services (resource_id, service_id) VALUES
  (1, 1), (1, 2),
  (2, 1), (2, 3),
  (3, 1), (3, 2),
  (4, 4);

-- Business-wide & resource working hours (Monday=1 to Friday=5, 09:00-17:00)
INSERT INTO booking_resource_availability (id, tenant_id, resource_id, day_of_week, start_time, end_time, is_available) VALUES
  (1, 'default', NULL, 1, '09:00:00', '17:00:00', 1),
  (2, 'default', NULL, 2, '09:00:00', '17:00:00', 1),
  (3, 'default', NULL, 3, '09:00:00', '17:00:00', 1),
  (4, 'default', NULL, 4, '09:00:00', '17:00:00', 1),
  (5, 'default', NULL, 5, '09:00:00', '17:00:00', 1),
  (6, 'default', 1, 6, '10:00:00', '14:00:00', 1)
ON DUPLICATE KEY UPDATE start_time = VALUES(start_time), end_time = VALUES(end_time);

-- Lunch break 13:00 - 14:00 business-wide
INSERT INTO booking_resource_breaks (id, tenant_id, resource_id, day_of_week, start_time, end_time, label) VALUES
  (1, 'default', NULL, 1, '13:00:00', '14:00:00', 'Midday Break'),
  (2, 'default', NULL, 2, '13:00:00', '14:00:00', 'Midday Break'),
  (3, 'default', NULL, 3, '13:00:00', '14:00:00', 'Midday Break'),
  (4, 'default', NULL, 4, '13:00:00', '14:00:00', 'Midday Break'),
  (5, 'default', NULL, 5, '13:00:00', '14:00:00', 'Midday Break')
ON DUPLICATE KEY UPDATE label = VALUES(label);

INSERT INTO booking_custom_fields (id, tenant_id, field_key, version, field_type, label, placeholder, help_text, field_group, service_id, is_required, is_visible, sort_order, default_value, options_json, validation_json) VALUES
  (1, 'default', 'sessionMode', 1, 'radio', 'Preferred Format', NULL, 'Choose how you would like to attend.', 'Preferences', NULL, 1, 1, 1, 'online', JSON_ARRAY('online', 'in-person'), NULL),
  (2, 'default', 'bookingNotes', 1, 'textarea', 'Reason & Goals', 'Briefly describe what you want to cover', 'Helps the team prepare in advance.', 'Context', NULL, 1, 1, 2, '', NULL, JSON_OBJECT('minLength', 5, 'maxLength', 500)),
  (3, 'default', 'companyName', 1, 'text', 'Organization / Company', 'e.g. Northstar Labs', NULL, 'Context', NULL, 0, 1, 3, '', NULL, JSON_OBJECT('maxLength', 120))
ON DUPLICATE KEY UPDATE label = VALUES(label);

INSERT INTO booking_customers (id, tenant_id, full_name, email, phone, notes) VALUES
  (1, 'default', 'Hassan Raza', 'hassan.raza@example.com', '+92-300-5550101', 'Returning advisory client'),
  (2, 'default', 'Zainab Malik', 'zainab.malik@example.com', '+92-321-5550199', 'Prefers afternoon slots')
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name);

INSERT INTO booking_reservations (id, tenant_id, booking_reference, service_id, resource_id, customer_id, location_id, start_at, end_at, buffer_before_minutes, buffer_after_minutes, duration_minutes, price_minor_units, currency, status, notes, created_by_actor) VALUES
  (1, 'default', 'BK-2026-1001', 1, 1, 1, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY), DATE_ADD(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY), INTERVAL 45 MINUTE), 0, 15, 45, 500000, 'PKR', 'confirmed', 'Initial scope call', 'seed'),
  (2, 'default', 'BK-2026-1002', 2, 3, 2, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 DAY), DATE_ADD(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 DAY), INTERVAL 60 MINUTE), 5, 15, 60, 1200000, 'PKR', 'confirmed', 'Quarterly roadmap session', 'seed'),
  (3, 'default', 'BK-2026-1003', 3, 2, 1, 2, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY), DATE_SUB(DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY), INTERVAL -90 MINUTE), 10, 15, 90, 1800000, 'PKR', 'completed', 'Completed architecture review', 'seed')
ON DUPLICATE KEY UPDATE status = VALUES(status);
