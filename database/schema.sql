-- ============================================================================
-- Smart Food Donation Platform - FoodShare
-- MySQL 8.0 Database Schema (SRS v1.0 Compliant)
-- Encoding: utf8mb4 (Full Tamil & English Unicode support)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS foodshare_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE foodshare_db;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS Audit_Logs;
DROP TABLE IF EXISTS Donation_Reports;
DROP TABLE IF EXISTS Notification_Preferences;
DROP TABLE IF EXISTS Password_Resets;
DROP TABLE IF EXISTS System_Settings;
DROP TABLE IF EXISTS Delivery_Tracking;
DROP TABLE IF EXISTS QR_Verifications;
DROP TABLE IF EXISTS Notifications;
DROP TABLE IF EXISTS Donation_Requests;
DROP TABLE IF EXISTS Food_Donations;
DROP TABLE IF EXISTS Food_Categories;
DROP TABLE IF EXISTS Volunteers;
DROP TABLE IF EXISTS NGOs;
DROP TABLE IF EXISTS Donors;
DROP TABLE IF EXISTS Users;
SET FOREIGN_KEY_CHECKS = 1;

-- ----------------------------------------------------------------------------
-- 1. Users (Authentication, Role Management & Token Revocation)
-- ----------------------------------------------------------------------------
CREATE TABLE Users (
  user_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(24) NOT NULL,
  role ENUM('donor', 'ngo', 'volunteer', 'admin') NOT NULL,
  account_status ENUM('pending', 'active', 'suspended', 'rejected') NOT NULL DEFAULT 'active',
  language_pref ENUM('en', 'ta') NOT NULL DEFAULT 'en',
  avatar_url VARCHAR(500) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  token_version INT UNSIGNED NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role),
  INDEX idx_users_active (is_active),
  INDEX idx_users_status (account_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Donors (Restaurants, Bakeries, Hotels, Households, Event Caterers)
-- ----------------------------------------------------------------------------
CREATE TABLE Donors (
  donor_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL UNIQUE,
  business_name VARCHAR(160) NOT NULL,
  donor_type ENUM('restaurant', 'bakery', 'hotel', 'supermarket', 'caterer', 'household') NOT NULL DEFAULT 'restaurant',
  address VARCHAR(255) NOT NULL,
  area_label VARCHAR(100) NOT NULL DEFAULT 'Central Chennai',
  city VARCHAR(80) NOT NULL DEFAULT 'Chennai',
  latitude DECIMAL(10, 7) NOT NULL DEFAULT 13.0827000,
  longitude DECIMAL(10, 7) NOT NULL DEFAULT 80.2707000,
  fssai_license VARCHAR(60) NULL,
  total_donations_count INT UNSIGNED NOT NULL DEFAULT 0,
  total_meals_donated INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_donors_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_donors_coords (latitude, longitude)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. NGOs (Verified Community Kitchens & Charitable Organizations)
-- ----------------------------------------------------------------------------
CREATE TABLE NGOs (
  ngo_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL UNIQUE,
  organization_name VARCHAR(180) NOT NULL,
  registration_number VARCHAR(80) NOT NULL,
  service_area VARCHAR(160) NOT NULL,
  address VARCHAR(255) NOT NULL,
  city VARCHAR(80) NOT NULL DEFAULT 'Chennai',
  latitude DECIMAL(10, 7) NOT NULL DEFAULT 13.0604000,
  longitude DECIMAL(10, 7) NOT NULL DEFAULT 80.2496000,
  beneficiaries_capacity INT UNSIGNED NOT NULL DEFAULT 100,
  verification_status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  total_meals_received INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_ngos_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_ngos_status (verification_status),
  INDEX idx_ngos_coords (latitude, longitude)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Volunteers (Pickup & Delivery Champions)
-- ----------------------------------------------------------------------------
CREATE TABLE Volunteers (
  volunteer_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL UNIQUE,
  vehicle_type ENUM('bicycle', 'two_wheeler', 'car', 'van') NOT NULL DEFAULT 'two_wheeler',
  vehicle_number VARCHAR(30) NULL,
  service_area VARCHAR(160) NOT NULL DEFAULT 'Central Chennai',
  latitude DECIMAL(10, 7) NOT NULL DEFAULT 13.0732000,
  longitude DECIMAL(10, 7) NOT NULL DEFAULT 80.2609000,
  availability_status ENUM('available', 'busy', 'offline') NOT NULL DEFAULT 'available',
  total_deliveries_completed INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_volunteers_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_volunteers_availability (availability_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Food_Categories (Admin-Configurable Bilingual Categories — FR-ADM-07)
-- ----------------------------------------------------------------------------
CREATE TABLE Food_Categories (
  category_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(60) NOT NULL UNIQUE,
  category_name_en VARCHAR(100) NOT NULL,
  category_name_ta VARCHAR(140) NOT NULL,
  default_shelf_life_hours INT UNSIGNED NOT NULL DEFAULT 4,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Food_Donations (Surplus Listings + AI Assistance + Expiry & Moderation)
-- ----------------------------------------------------------------------------
CREATE TABLE Food_Donations (
  donation_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donor_id INT UNSIGNED NOT NULL,
  batch_code VARCHAR(24) NOT NULL UNIQUE,
  food_name VARCHAR(160) NOT NULL,
  description TEXT NULL,
  category VARCHAR(60) NOT NULL,
  ai_predicted_category VARCHAR(60) NULL,
  ai_confidence DECIMAL(5, 2) NULL,
  ai_predicted_label VARCHAR(160) NULL,
  ai_confirmed TINYINT(1) NOT NULL DEFAULT 0,
  dietary_type ENUM('veg', 'non_veg', 'vegan') NOT NULL DEFAULT 'veg',
  quantity DECIMAL(10, 2) NOT NULL,
  quantity_unit ENUM('meals', 'kg', 'boxes', 'liters', 'packets') NOT NULL DEFAULT 'meals',
  estimated_meals INT UNSIGNED NOT NULL DEFAULT 1,
  allocated_meals INT UNSIGNED NOT NULL DEFAULT 0,
  image_url VARCHAR(500) NULL,
  preparation_time DATETIME NOT NULL,
  available_from DATETIME NULL,
  expiry_time DATETIME NOT NULL,
  pickup_area VARCHAR(100) NOT NULL DEFAULT 'Chennai',
  pickup_address VARCHAR(255) NOT NULL,
  pickup_city VARCHAR(80) NOT NULL DEFAULT 'Chennai',
  pickup_latitude DECIMAL(10, 7) NOT NULL,
  pickup_longitude DECIMAL(10, 7) NOT NULL,
  pickup_notes VARCHAR(300) NULL,
  status ENUM(
    'draft',
    'available',
    'requested',
    'approved',
    'picked_up',
    'in_transit',
    'delivered',
    'expired',
    'cancelled'
  ) NOT NULL DEFAULT 'available',
  is_hidden TINYINT(1) NOT NULL DEFAULT 0,
  moderation_reason VARCHAR(300) NULL,
  qr_code_value VARCHAR(120) NULL UNIQUE,
  qr_token_hash CHAR(64) NULL UNIQUE,
  qr_signature VARCHAR(128) NULL,
  qr_expires_at DATETIME NULL,
  qr_revoked TINYINT(1) NOT NULL DEFAULT 0,
  expiry_alert_2h_sent TINYINT(1) NOT NULL DEFAULT 0,
  expiry_alert_30m_sent TINYINT(1) NOT NULL DEFAULT 0,
  expiry_alert_expired_sent TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_donations_donor
    FOREIGN KEY (donor_id) REFERENCES Donors(donor_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_donation_quantity CHECK (quantity > 0),
  CONSTRAINT chk_donation_times CHECK (expiry_time > preparation_time),
  INDEX idx_donations_status (status),
  INDEX idx_donations_category (category),
  INDEX idx_donations_expiry (expiry_time),
  INDEX idx_donations_hidden (is_hidden),
  INDEX idx_donations_coords (pickup_latitude, pickup_longitude)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Donation_Requests (NGO Claims & Volunteer Assignment)
-- ----------------------------------------------------------------------------
CREATE TABLE Donation_Requests (
  request_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id INT UNSIGNED NOT NULL,
  ngo_id INT UNSIGNED NOT NULL,
  assigned_volunteer_id INT UNSIGNED NULL,
  requested_meals INT UNSIGNED NULL,
  message VARCHAR(400) NULL,
  rejection_reason VARCHAR(300) NULL,
  status ENUM('pending', 'approved', 'rejected', 'cancelled', 'completed') NOT NULL DEFAULT 'pending',
  decided_by_user_id INT UNSIGNED NULL,
  approved_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_requests_donation
    FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_requests_ngo
    FOREIGN KEY (ngo_id) REFERENCES NGOs(ngo_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_requests_volunteer
    FOREIGN KEY (assigned_volunteer_id) REFERENCES Volunteers(volunteer_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_requests_decider
    FOREIGN KEY (decided_by_user_id) REFERENCES Users(user_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  INDEX idx_requests_status (status),
  INDEX idx_requests_donation (donation_id),
  INDEX idx_requests_ngo (ngo_id),
  INDEX idx_requests_volunteer (assigned_volunteer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. QR_Verifications (Tamper-Proof Pickup & Delivery Scan Log)
--    Unique key (donation_id, verification_stage) prevents duplicate scans!
-- ----------------------------------------------------------------------------
CREATE TABLE QR_Verifications (
  verification_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id INT UNSIGNED NOT NULL,
  request_id INT UNSIGNED NULL,
  volunteer_id INT UNSIGNED NOT NULL,
  qr_code_value VARCHAR(120) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  verification_stage ENUM('pickup', 'delivery') NOT NULL,
  is_manual_override TINYINT(1) NOT NULL DEFAULT 0,
  manual_reason VARCHAR(300) NULL,
  verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  scan_latitude DECIMAL(10, 7) NULL,
  scan_longitude DECIMAL(10, 7) NULL,
  notes VARCHAR(300) NULL,
  CONSTRAINT fk_qr_donation
    FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_qr_request
    FOREIGN KEY (request_id) REFERENCES Donation_Requests(request_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_qr_volunteer
    FOREIGN KEY (volunteer_id) REFERENCES Volunteers(volunteer_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT uq_donation_stage UNIQUE (donation_id, verification_stage),
  INDEX idx_qr_code (qr_code_value),
  INDEX idx_qr_hash (token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Notifications (Bilingual English + Tamil Instant Alerts)
-- ----------------------------------------------------------------------------
CREATE TABLE Notifications (
  notification_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  donation_id INT UNSIGNED NULL,
  type ENUM(
    'new_donation',
    'request_created',
    'request_approved',
    'request_rejected',
    'volunteer_assigned',
    'pickup_verified',
    'delivery_status',
    'expiry_warning',
    'expiry_urgent',
    'donation_expired',
    'moderation',
    'system'
  ) NOT NULL DEFAULT 'system',
  title_en VARCHAR(180) NOT NULL,
  title_ta VARCHAR(220) NOT NULL,
  message_en VARCHAR(500) NOT NULL,
  message_ta VARCHAR(600) NOT NULL,
  link_path VARCHAR(200) NULL,
  severity ENUM('info', 'success', 'warning', 'error') NOT NULL DEFAULT 'info',
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_notifications_donation
    FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  INDEX idx_notifications_user_read (user_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 10. Delivery_Tracking (Complete Chain-of-Custody Timeline)
-- ----------------------------------------------------------------------------
CREATE TABLE Delivery_Tracking (
  tracking_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id INT UNSIGNED NOT NULL,
  request_id INT UNSIGNED NULL,
  volunteer_id INT UNSIGNED NULL,
  updated_by_user_id INT UNSIGNED NOT NULL,
  status ENUM(
    'donation_listed',
    'donation_updated',
    'requested',
    'approved',
    'volunteer_assigned',
    'picked_up',
    'in_transit',
    'delivered',
    'issue_reported',
    'expired',
    'cancelled',
    'hidden_by_admin'
  ) NOT NULL,
  location_label VARCHAR(200) NULL,
  latitude DECIMAL(10, 7) NULL,
  longitude DECIMAL(10, 7) NULL,
  remarks VARCHAR(400) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tracking_donation
    FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_tracking_request
    FOREIGN KEY (request_id) REFERENCES Donation_Requests(request_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_tracking_volunteer
    FOREIGN KEY (volunteer_id) REFERENCES Volunteers(volunteer_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_tracking_user
    FOREIGN KEY (updated_by_user_id) REFERENCES Users(user_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  INDEX idx_tracking_donation (donation_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 11. Audit_Logs (Immutable Admin, Security & Verification Audit — SRS §13)
-- ----------------------------------------------------------------------------
CREATE TABLE Audit_Logs (
  log_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id INT UNSIGNED NULL,
  actor_role VARCHAR(30) NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(60) NULL,
  reason VARCHAR(400) NULL,
  correlation_id VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_actor
    FOREIGN KEY (actor_id) REFERENCES Users(user_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  INDEX idx_audit_action (action),
  INDEX idx_audit_entity (entity_type, entity_id),
  INDEX idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 12. Notification_Preferences (User Channel Preferences — FR-NOT-09)
-- ----------------------------------------------------------------------------
CREATE TABLE Notification_Preferences (
  user_id INT UNSIGNED PRIMARY KEY,
  new_donation_alerts TINYINT(1) NOT NULL DEFAULT 1,
  expiry_reminders TINYINT(1) NOT NULL DEFAULT 1,
  status_updates TINYINT(1) NOT NULL DEFAULT 1,
  email_alerts TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_notif_prefs_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 13. Password_Resets (Time-Limited Hashed Reset Tokens — FR-AUTH-08)
-- ----------------------------------------------------------------------------
CREATE TABLE Password_Resets (
  reset_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_resets_user
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_resets_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 14. Donation_Reports (User Reports & Admin Moderation — FR-ADM-04/05)
-- ----------------------------------------------------------------------------
CREATE TABLE Donation_Reports (
  report_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  donation_id INT UNSIGNED NOT NULL,
  reporter_user_id INT UNSIGNED NOT NULL,
  reason VARCHAR(400) NOT NULL,
  status ENUM('open', 'action_taken', 'dismissed') NOT NULL DEFAULT 'open',
  resolution_note VARCHAR(300) NULL,
  resolved_by_user_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  CONSTRAINT fk_reports_donation
    FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_reports_reporter
    FOREIGN KEY (reporter_user_id) REFERENCES Users(user_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_reports_resolver
    FOREIGN KEY (resolved_by_user_id) REFERENCES Users(user_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  INDEX idx_reports_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 15. System_Settings (Admin-Configurable Intervals — FR-ADM-07/FR-EXP-05)
-- ----------------------------------------------------------------------------
CREATE TABLE System_Settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  description VARCHAR(300) NULL,
  updated_by_user_id INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_settings_updater
    FOREIGN KEY (updated_by_user_id) REFERENCES Users(user_id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
