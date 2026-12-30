-- ============================================================================
-- Smart Food Donation Platform - FoodShare
-- SQLite 3 Database Schema (SRS v1.0 Compliant — All 15 Tables)
-- Zero-password local development schema mirroring database/schema.sql
-- All timestamps stored in UTC ('YYYY-MM-DD HH:MM:SS')
-- ============================================================================

PRAGMA foreign_keys = OFF;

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

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 1. Users (Authentication, Role Management & Token Revocation)
-- ----------------------------------------------------------------------------
CREATE TABLE Users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('donor', 'ngo', 'volunteer', 'admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('pending', 'active', 'suspended', 'rejected')),
  language_pref TEXT NOT NULL DEFAULT 'en' CHECK (language_pref IN ('en', 'ta')),
  avatar_url TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_verified INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_users_role ON Users(role);
CREATE INDEX idx_users_active ON Users(is_active);
CREATE INDEX idx_users_status ON Users(account_status);

-- ----------------------------------------------------------------------------
-- 2. Donors (Restaurants, Bakeries, Hotels, Households, Event Caterers)
-- ----------------------------------------------------------------------------
CREATE TABLE Donors (
  donor_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  business_name TEXT NOT NULL,
  donor_type TEXT NOT NULL DEFAULT 'restaurant' CHECK (donor_type IN ('restaurant', 'bakery', 'hotel', 'supermarket', 'caterer', 'household')),
  address TEXT NOT NULL,
  area_label TEXT NOT NULL DEFAULT 'Central Chennai',
  city TEXT NOT NULL DEFAULT 'Chennai',
  latitude REAL NOT NULL DEFAULT 13.0827000,
  longitude REAL NOT NULL DEFAULT 80.2707000,
  fssai_license TEXT NULL,
  total_donations_count INTEGER NOT NULL DEFAULT 0,
  total_meals_donated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX idx_donors_coords ON Donors(latitude, longitude);

-- ----------------------------------------------------------------------------
-- 3. NGOs (Verified Community Kitchens & Charitable Organizations)
-- ----------------------------------------------------------------------------
CREATE TABLE NGOs (
  ngo_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  organization_name TEXT NOT NULL,
  registration_number TEXT NOT NULL,
  service_area TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Chennai',
  latitude REAL NOT NULL DEFAULT 13.0604000,
  longitude REAL NOT NULL DEFAULT 80.2496000,
  beneficiaries_capacity INTEGER NOT NULL DEFAULT 100,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  total_meals_received INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX idx_ngos_status ON NGOs(verification_status);
CREATE INDEX idx_ngos_coords ON NGOs(latitude, longitude);

-- ----------------------------------------------------------------------------
-- 4. Volunteers (Pickup & Delivery Champions)
-- ----------------------------------------------------------------------------
CREATE TABLE Volunteers (
  volunteer_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  vehicle_type TEXT NOT NULL DEFAULT 'two_wheeler' CHECK (vehicle_type IN ('bicycle', 'two_wheeler', 'car', 'van')),
  vehicle_number TEXT NULL,
  service_area TEXT NOT NULL DEFAULT 'Central Chennai',
  latitude REAL NOT NULL DEFAULT 13.0732000,
  longitude REAL NOT NULL DEFAULT 80.2609000,
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'busy', 'offline')),
  total_deliveries_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX idx_volunteers_availability ON Volunteers(availability_status);

-- ----------------------------------------------------------------------------
-- 5. Food_Categories (Admin-Configurable Bilingual Categories — FR-ADM-07)
-- ----------------------------------------------------------------------------
CREATE TABLE Food_Categories (
  category_id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  category_name_en TEXT NOT NULL,
  category_name_ta TEXT NOT NULL,
  default_shelf_life_hours INTEGER NOT NULL DEFAULT 4,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ----------------------------------------------------------------------------
-- 6. Food_Donations (Surplus Listings + AI Assistance + Expiry & Moderation)
-- ----------------------------------------------------------------------------
CREATE TABLE Food_Donations (
  donation_id INTEGER PRIMARY KEY AUTOINCREMENT,
  donor_id INTEGER NOT NULL,
  batch_code TEXT NOT NULL UNIQUE,
  food_name TEXT NOT NULL,
  description TEXT NULL,
  category TEXT NOT NULL,
  ai_predicted_category TEXT NULL,
  ai_confidence REAL NULL,
  ai_predicted_label TEXT NULL,
  ai_confirmed INTEGER NOT NULL DEFAULT 0,
  dietary_type TEXT NOT NULL DEFAULT 'veg' CHECK (dietary_type IN ('veg', 'non_veg', 'vegan')),
  quantity REAL NOT NULL CHECK (quantity > 0),
  quantity_unit TEXT NOT NULL DEFAULT 'meals' CHECK (quantity_unit IN ('meals', 'kg', 'boxes', 'liters', 'packets')),
  estimated_meals INTEGER NOT NULL DEFAULT 1,
  allocated_meals INTEGER NOT NULL DEFAULT 0,
  image_url TEXT NULL,
  preparation_time TEXT NOT NULL,
  available_from TEXT NULL,
  expiry_time TEXT NOT NULL,
  pickup_area TEXT NOT NULL DEFAULT 'Chennai',
  pickup_address TEXT NOT NULL,
  pickup_city TEXT NOT NULL DEFAULT 'Chennai',
  pickup_latitude REAL NOT NULL,
  pickup_longitude REAL NOT NULL,
  pickup_notes TEXT NULL,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN (
    'draft', 'available', 'requested', 'approved',
    'picked_up', 'in_transit', 'delivered', 'expired', 'cancelled'
  )),
  is_hidden INTEGER NOT NULL DEFAULT 0,
  moderation_reason TEXT NULL,
  qr_code_value TEXT NULL UNIQUE,
  qr_token_hash TEXT NULL UNIQUE,
  qr_signature TEXT NULL,
  qr_expires_at TEXT NULL,
  qr_revoked INTEGER NOT NULL DEFAULT 0,
  expiry_alert_2h_sent INTEGER NOT NULL DEFAULT 0,
  expiry_alert_30m_sent INTEGER NOT NULL DEFAULT 0,
  expiry_alert_expired_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (expiry_time > preparation_time),
  FOREIGN KEY (donor_id) REFERENCES Donors(donor_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX idx_donations_status ON Food_Donations(status);
CREATE INDEX idx_donations_category ON Food_Donations(category);
CREATE INDEX idx_donations_expiry ON Food_Donations(expiry_time);
CREATE INDEX idx_donations_hidden ON Food_Donations(is_hidden);
CREATE INDEX idx_donations_coords ON Food_Donations(pickup_latitude, pickup_longitude);

-- ----------------------------------------------------------------------------
-- 7. Donation_Requests (NGO Claims & Volunteer Assignment)
-- ----------------------------------------------------------------------------
CREATE TABLE Donation_Requests (
  request_id INTEGER PRIMARY KEY AUTOINCREMENT,
  donation_id INTEGER NOT NULL,
  ngo_id INTEGER NOT NULL,
  assigned_volunteer_id INTEGER NULL,
  requested_meals INTEGER NULL,
  message TEXT NULL,
  rejection_reason TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
  decided_by_user_id INTEGER NULL,
  approved_at TEXT NULL,
  completed_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (ngo_id) REFERENCES NGOs(ngo_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (assigned_volunteer_id) REFERENCES Volunteers(volunteer_id) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (decided_by_user_id) REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX idx_requests_status ON Donation_Requests(status);
CREATE INDEX idx_requests_donation ON Donation_Requests(donation_id);
CREATE INDEX idx_requests_ngo ON Donation_Requests(ngo_id);
CREATE INDEX idx_requests_volunteer ON Donation_Requests(assigned_volunteer_id);

-- ----------------------------------------------------------------------------
-- 8. QR_Verifications (Tamper-Proof Pickup & Delivery Scan Log)
--    Unique key (donation_id, verification_stage) prevents duplicate scans!
-- ----------------------------------------------------------------------------
CREATE TABLE QR_Verifications (
  verification_id INTEGER PRIMARY KEY AUTOINCREMENT,
  donation_id INTEGER NOT NULL,
  request_id INTEGER NULL,
  volunteer_id INTEGER NOT NULL,
  qr_code_value TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  verification_stage TEXT NOT NULL CHECK (verification_stage IN ('pickup', 'delivery')),
  is_manual_override INTEGER NOT NULL DEFAULT 0,
  manual_reason TEXT NULL,
  verified_at TEXT NOT NULL DEFAULT (datetime('now')),
  scan_latitude REAL NULL,
  scan_longitude REAL NULL,
  notes TEXT NULL,
  UNIQUE (donation_id, verification_stage),
  FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (request_id) REFERENCES Donation_Requests(request_id) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (volunteer_id) REFERENCES Volunteers(volunteer_id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX idx_qr_code ON QR_Verifications(qr_code_value);
CREATE INDEX idx_qr_hash ON QR_Verifications(token_hash);

-- ----------------------------------------------------------------------------
-- 9. Notifications (Bilingual English + Tamil Instant Alerts)
-- ----------------------------------------------------------------------------
CREATE TABLE Notifications (
  notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  donation_id INTEGER NULL,
  type TEXT NOT NULL DEFAULT 'system' CHECK (type IN (
    'new_donation', 'request_created', 'request_approved', 'request_rejected',
    'volunteer_assigned', 'pickup_verified', 'delivery_status',
    'expiry_warning', 'expiry_urgent', 'donation_expired', 'moderation', 'system'
  )),
  title_en TEXT NOT NULL,
  title_ta TEXT NOT NULL,
  message_en TEXT NOT NULL,
  message_ta TEXT NOT NULL,
  link_path TEXT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'error')),
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX idx_notifications_user_read ON Notifications(user_id, is_read, created_at);

-- ----------------------------------------------------------------------------
-- 10. Delivery_Tracking (Complete Chain-of-Custody Timeline)
-- ----------------------------------------------------------------------------
CREATE TABLE Delivery_Tracking (
  tracking_id INTEGER PRIMARY KEY AUTOINCREMENT,
  donation_id INTEGER NOT NULL,
  request_id INTEGER NULL,
  volunteer_id INTEGER NULL,
  updated_by_user_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'donation_listed', 'donation_updated', 'requested', 'approved',
    'volunteer_assigned', 'picked_up', 'in_transit', 'delivered',
    'issue_reported', 'expired', 'cancelled', 'hidden_by_admin'
  )),
  location_label TEXT NULL,
  latitude REAL NULL,
  longitude REAL NULL,
  remarks TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (request_id) REFERENCES Donation_Requests(request_id) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (volunteer_id) REFERENCES Volunteers(volunteer_id) ON DELETE SET NULL ON UPDATE CASCADE,
  FOREIGN KEY (updated_by_user_id) REFERENCES Users(user_id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX idx_tracking_donation ON Delivery_Tracking(donation_id, created_at);

-- ----------------------------------------------------------------------------
-- 11. Audit_Logs (Immutable Admin, Security & Verification Audit — SRS §13)
-- ----------------------------------------------------------------------------
CREATE TABLE Audit_Logs (
  log_id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER NULL,
  actor_role TEXT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NULL,
  reason TEXT NULL,
  correlation_id TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (actor_id) REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX idx_audit_action ON Audit_Logs(action);
CREATE INDEX idx_audit_entity ON Audit_Logs(entity_type, entity_id);
CREATE INDEX idx_audit_created ON Audit_Logs(created_at);

-- ----------------------------------------------------------------------------
-- 12. Notification_Preferences (User Channel Preferences — FR-NOT-09)
-- ----------------------------------------------------------------------------
CREATE TABLE Notification_Preferences (
  user_id INTEGER PRIMARY KEY,
  new_donation_alerts INTEGER NOT NULL DEFAULT 1,
  expiry_reminders INTEGER NOT NULL DEFAULT 1,
  status_updates INTEGER NOT NULL DEFAULT 1,
  email_alerts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- ----------------------------------------------------------------------------
-- 13. Password_Resets (Time-Limited Hashed Reset Tokens — FR-AUTH-08)
-- ----------------------------------------------------------------------------
CREATE TABLE Password_Resets (
  reset_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX idx_resets_expires ON Password_Resets(expires_at);

-- ----------------------------------------------------------------------------
-- 14. Donation_Reports (User Reports & Admin Moderation — FR-ADM-04/05)
-- ----------------------------------------------------------------------------
CREATE TABLE Donation_Reports (
  report_id INTEGER PRIMARY KEY AUTOINCREMENT,
  donation_id INTEGER NOT NULL,
  reporter_user_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'action_taken', 'dismissed')),
  resolution_note TEXT NULL,
  resolved_by_user_id INTEGER NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT NULL,
  FOREIGN KEY (donation_id) REFERENCES Food_Donations(donation_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (reporter_user_id) REFERENCES Users(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (resolved_by_user_id) REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX idx_reports_status ON Donation_Reports(status);

-- ----------------------------------------------------------------------------
-- 15. System_Settings (Admin-Configurable Intervals — FR-ADM-07/FR-EXP-05)
-- ----------------------------------------------------------------------------
CREATE TABLE System_Settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  description TEXT NULL,
  updated_by_user_id INTEGER NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (updated_by_user_id) REFERENCES Users(user_id) ON DELETE SET NULL ON UPDATE CASCADE
);
