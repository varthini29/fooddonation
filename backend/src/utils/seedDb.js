/**
 * FoodShare Database Initializer & Seeder (SRS v1.0 Compliant)
 * Applies database/schema.sql (15 tables) and seeds realistic Chennai demo data
 * with real bcrypt-hashed passwords (Password@123), SHA-256 hashed QR tokens,
 * categories, system settings, and audit trail records.
 *
 * Run: npm run seed
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { pool } = require('../config/db');
const { generateQrPayload } = require('../services/qrService');

function futureDate(hoursFromNow) {
  return new Date(Date.now() + hoursFromNow * 3600 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

function pastDate(hoursAgo) {
  return new Date(Date.now() - hoursAgo * 3600 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

async function seed() {
  const isSqlite = env.dbClient !== 'mysql';
  console.log(
    isSqlite
      ? `🌱 Initializing FoodShare SQLite database (${env.sqlitePath})...`
      : '🌱 Initializing FoodShare MySQL database (SRS v1.0)...'
  );

  let rootConn;
  if (isSqlite) {
    rootConn = await pool.getConnection();
  } else {
    const mysql = require('mysql2/promise');
    const isLocalDb = env.db.host === '127.0.0.1' || env.db.host === 'localhost';
    rootConn = await mysql.createConnection({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      multipleStatements: true,
      charset: 'utf8mb4',
      ...(isLocalDb ? { allowPublicKeyRetrieval: true } : {}),
    });
  }

  try {
    if (isSqlite) {
      const schemaPath = path.resolve(__dirname, '../../../database/schema.sqlite.sql');
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      rootConn.execRaw(schemaSql);
      console.log('✅ SQLite schema applied successfully (15 SRS v1.0 tables created).');
    } else {
      await rootConn.query("SET time_zone = '+00:00'");
      const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await rootConn.query(schemaSql);
      console.log('✅ MySQL schema applied successfully (15 SRS v1.0 tables created).');
      await rootConn.query(`USE \`${env.db.database}\``);
    }

    // 1. Seed Food Categories (FR-ADM-07)
    const categories = [
      ['cooked_meals', 'Cooked Meals', 'சமைத்த உணவு', 4],
      ['bakery', 'Bakery & Bread', 'பேக்கரி மற்றும் ரொட்டி', 12],
      ['fresh_produce', 'Fresh Produce', 'புதிய காய்கறி & பழங்கள்', 24],
      ['packaged_food', 'Packaged Food', 'பொட்டல உணவு', 48],
      ['dairy', 'Dairy Products', 'பால் பொருட்கள்', 8],
      ['beverages', 'Beverages', 'பானங்கள்', 10],
      ['grains_dry', 'Grains & Dry Ration', 'தானியங்கள் & உலர் உணவு', 72],
      ['desserts', 'Sweets & Desserts', 'இனிப்புகள்', 8],
      ['other', 'Other Surplus Food', 'பிற உபரி உணவு', 6],
    ];
    for (const c of categories) {
      await rootConn.execute(
        `INSERT INTO Food_Categories (slug, category_name_en, category_name_ta, default_shelf_life_hours)
         VALUES (?, ?, ?, ?)`,
        c
      );
    }

    // 2. Seed System Settings (FR-EXP-05)
    await rootConn.execute(
      `INSERT INTO System_Settings (setting_key, setting_value, description) VALUES
       ('expiry_warning_minutes', '120', 'Minutes before expiry to send advance warning notification'),
       ('expiry_urgent_minutes', '30', 'Minutes before expiry to send urgent pickup alert')`
    );

    const passwordHash = await bcrypt.hash('Password@123', 10);

    // 3. Seed Users
    const usersToInsert = [
      ['Annapoorna Kitchen', 'donor@foodshare.org', passwordHash, '+91 98401 11001', 'donor', 'active', 'en', 1, 1],
      ['Green Oven Bakery', 'bakery@foodshare.org', passwordHash, '+91 98401 11002', 'donor', 'active', 'en', 1, 1],
      ['Koyambedu Fresh Mart', 'mart@foodshare.org', passwordHash, '+91 98401 11003', 'donor', 'active', 'ta', 1, 1],
      ['Udhavum Ullangal NGO', 'ngo@foodshare.org', passwordHash, '+91 98402 22001', 'ngo', 'active', 'en', 1, 1],
      ['Anbu Karangal Trust', 'anbu@foodshare.org', passwordHash, '+91 98402 22002', 'ngo', 'active', 'ta', 1, 1],
      ['Karthik Subramanian', 'volunteer@foodshare.org', passwordHash, '+91 98403 33001', 'volunteer', 'active', 'en', 1, 1],
      ['Priya Sundaram', 'priya@foodshare.org', passwordHash, '+91 98403 33002', 'volunteer', 'active', 'ta', 1, 1],
      ['FoodShare Admin', 'admin@foodshare.org', passwordHash, '+91 98400 00001', 'admin', 'active', 'en', 1, 1],
    ];

    const userIds = {};
    for (const u of usersToInsert) {
      const [res] = await rootConn.execute(
        `INSERT INTO Users (full_name, email, password_hash, phone, role, account_status, language_pref, is_active, is_verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        u
      );
      userIds[u[1]] = res.insertId;
      await rootConn.execute('INSERT INTO Notification_Preferences (user_id) VALUES (?)', [res.insertId]);
    }

    // 4. Seed Donors
    const [d1] = await rootConn.execute(
      `INSERT INTO Donors (user_id, business_name, donor_type, address, area_label, city, latitude, longitude, fssai_license, total_donations_count, total_meals_donated)
       VALUES (?, 'Annapoorna Kitchen', 'restaurant', '24 Pondy Bazaar, T. Nagar', 'T. Nagar', 'Chennai', 13.0418, 80.2341, 'FSSAI-TN-20240018', 28, 1240)`,
      [userIds['donor@foodshare.org']]
    );
    const [d2] = await rootConn.execute(
      `INSERT INTO Donors (user_id, business_name, donor_type, address, area_label, city, latitude, longitude, fssai_license, total_donations_count, total_meals_donated)
       VALUES (?, 'Green Oven Bakery', 'bakery', '12 Sardar Patel Rd, Adyar', 'Adyar', 'Chennai', 13.0067, 80.2571, 'FSSAI-TN-20240092', 19, 680)`,
      [userIds['bakery@foodshare.org']]
    );
    const [d3] = await rootConn.execute(
      `INSERT INTO Donors (user_id, business_name, donor_type, address, area_label, city, latitude, longitude, fssai_license, total_donations_count, total_meals_donated)
       VALUES (?, 'Koyambedu Fresh Mart', 'supermarket', 'Gate 3 Wholesale Complex, Koyambedu', 'Koyambedu', 'Chennai', 13.0694, 80.1948, 'FSSAI-TN-20240115', 34, 2100)`,
      [userIds['mart@foodshare.org']]
    );

    // 5. Seed NGOs
    const [n1] = await rootConn.execute(
      `INSERT INTO NGOs (user_id, organization_name, registration_number, service_area, address, city, latitude, longitude, beneficiaries_capacity, verification_status, total_meals_received)
       VALUES (?, 'Udhavum Ullangal NGO', 'TN-SOC-4821/2018', 'T. Nagar, Kodambakkam & Adyar', '45 North Usman Rd, T. Nagar', 'Chennai', 13.0462, 80.2328, 250, 'verified', 1840)`,
      [userIds['ngo@foodshare.org']]
    );
    const [n2] = await rootConn.execute(
      `INSERT INTO NGOs (user_id, organization_name, registration_number, service_area, address, city, latitude, longitude, beneficiaries_capacity, verification_status, total_meals_received)
       VALUES (?, 'Anbu Karangal Trust', 'TN-TRUST-9104/2020', 'Mylapore, Velachery & Guindy', '88 Kutchery Rd, Mylapore', 'Chennai', 13.0339, 80.2699, 180, 'verified', 920)`,
      [userIds['anbu@foodshare.org']]
    );

    // 6. Seed Volunteers
    const [v1] = await rootConn.execute(
      `INSERT INTO Volunteers (user_id, vehicle_type, vehicle_number, service_area, latitude, longitude, availability_status, total_deliveries_completed)
       VALUES (?, 'two_wheeler', 'TN-09-CR-4521', 'T. Nagar & Adyar', 13.0382, 80.2446, 'available', 42)`,
      [userIds['volunteer@foodshare.org']]
    );
    const [v2] = await rootConn.execute(
      `INSERT INTO Volunteers (user_id, vehicle_type, vehicle_number, service_area, latitude, longitude, availability_status, total_deliveries_completed)
       VALUES (?, 'van', 'TN-01-BA-7780', 'Koyambedu & Anna Nagar', 13.0790, 80.2140, 'available', 29)`,
      [userIds['priya@foodshare.org']]
    );

    // 7. Seed Food Donations
    const donationsData = [
      {
        donor_id: d1.insertId,
        batch_code: 'FS-4108',
        food_name: 'Fresh Vegetable Biryani',
        description: '45 sealed eco-friendly meal boxes with vegetable raita, freshly prepared lunch banquet surplus.',
        category: 'cooked_meals',
        ai_cat: 'cooked_meals',
        ai_conf: 96.4,
        ai_label: 'Cooked Veg Meal',
        dietary: 'veg',
        qty: 45,
        unit: 'boxes',
        meals: 45,
        allocated: 0,
        image: '/images/image_2.png',
        prep: pastDate(1.2),
        exp: futureDate(1.75),
        area: 'T. Nagar',
        address: '24 Pondy Bazaar, T. Nagar, Chennai',
        lat: 13.0418,
        lng: 80.2341,
        notes: 'Ask for Kitchen Manager Senthil at side loading bay.',
        status: 'available',
      },
      {
        donor_id: d2.insertId,
        batch_code: 'FS-4092',
        food_name: 'Whole-Wheat Bread & Rolls',
        description: '25 kg freshly baked sourdough loaves, dinner rolls, and multigrain buns packed cleanly.',
        category: 'bakery',
        ai_cat: 'bakery',
        ai_conf: 94.1,
        ai_label: 'Bakery & Bread',
        dietary: 'veg',
        qty: 25,
        unit: 'kg',
        meals: 75,
        allocated: 75,
        image: '/images/image_3.png',
        prep: pastDate(2),
        exp: futureDate(3.25),
        area: 'Adyar',
        address: '12 Sardar Patel Rd, Adyar, Chennai',
        lat: 13.0067,
        lng: 80.2571,
        notes: 'Wooden crates must be returned next morning.',
        status: 'approved',
      },
      {
        donor_id: d3.insertId,
        batch_code: 'FS-4115',
        food_name: 'Organic Vegetables & Fruit',
        description: '60 kg sorted produce crates including tomatoes, greens, mangoes, and seasonal vegetables.',
        category: 'fresh_produce',
        ai_cat: 'fresh_produce',
        ai_conf: 95.8,
        ai_label: 'Fresh Produce',
        dietary: 'vegan',
        qty: 60,
        unit: 'kg',
        meals: 180,
        allocated: 0,
        image: '/images/image_4.png',
        prep: pastDate(3),
        exp: futureDate(10),
        area: 'Koyambedu',
        address: 'Gate 3 Wholesale Complex, Koyambedu, Chennai',
        lat: 13.0694,
        lng: 80.1948,
        notes: 'Vehicle access open near Platform B.',
        status: 'available',
      },
      {
        donor_id: d1.insertId,
        batch_code: 'FS-4120',
        food_name: 'South Indian Thali Meals',
        description: '50 hot vegetarian thali packs with sambar, rasam, poriyal, curd rice, and appalam.',
        category: 'cooked_meals',
        ai_cat: 'cooked_meals',
        ai_conf: 93.2,
        ai_label: 'Cooked Veg Meal',
        dietary: 'veg',
        qty: 50,
        unit: 'meals',
        meals: 50,
        allocated: 0,
        image: '/images/image_1.png',
        prep: pastDate(0.8),
        exp: futureDate(4.5),
        area: 'Guindy',
        address: '18 Anna Salai, Guindy, Chennai',
        lat: 13.0098,
        lng: 80.2206,
        notes: 'Keep thermal boxes upright during transit.',
        status: 'available',
      },
      {
        donor_id: d2.insertId,
        batch_code: 'FS-4088',
        food_name: 'Packed Multigrain Snacks',
        description: '40 sealed packets of baked savory rolls and wheat cookies.',
        category: 'packaged_food',
        ai_cat: 'packaged_food',
        ai_conf: 91.5,
        ai_label: 'Packaged Food',
        dietary: 'veg',
        qty: 40,
        unit: 'packets',
        meals: 80,
        allocated: 80,
        image: '/images/image_3.png',
        prep: pastDate(5),
        exp: futureDate(22),
        area: 'Velachery',
        address: '41 Velachery Main Rd, Velachery, Chennai',
        lat: 12.9815,
        lng: 80.2180,
        notes: 'Delivered safely to Anbu Karangal Trust.',
        status: 'delivered',
      },
      {
        donor_id: d1.insertId,
        batch_code: 'FS-4075',
        food_name: 'Morning Idli & Sambar Batch',
        description: 'Morning breakfast surplus — automatically marked expired for safety.',
        category: 'cooked_meals',
        ai_cat: 'cooked_meals',
        ai_conf: 92.0,
        ai_label: 'Cooked Veg Meal',
        dietary: 'veg',
        qty: 30,
        unit: 'meals',
        meals: 30,
        allocated: 0,
        image: '/images/image_2.png',
        prep: pastDate(8),
        exp: pastDate(2),
        area: 'T. Nagar',
        address: '24 Pondy Bazaar, T. Nagar, Chennai',
        lat: 13.0418,
        lng: 80.2341,
        notes: 'Expired automatically; distribution blocked.',
        status: 'expired',
      },
      {
        donor_id: d3.insertId,
        batch_code: 'FS-4124',
        food_name: 'Fresh Curd & Buttermilk Packs',
        description: '25 liters of sealed pasteurized curd and spiced buttermilk pouches.',
        category: 'dairy',
        ai_cat: 'dairy',
        ai_conf: 89.7,
        ai_label: 'Dairy Products',
        dietary: 'veg',
        qty: 25,
        unit: 'liters',
        meals: 100,
        allocated: 0,
        image: '/images/image_4.png',
        prep: pastDate(1.5),
        exp: futureDate(6),
        area: 'Anna Nagar',
        address: '92 Second Avenue, Anna Nagar, Chennai',
        lat: 13.0850,
        lng: 80.2101,
        notes: 'Store chilled until handover.',
        status: 'available',
      },
      {
        donor_id: d1.insertId,
        batch_code: 'FS-4101',
        food_name: 'Evening Chapati & Kurma Boxes',
        description: '35 boxes of soft wheat chapatis with vegetable kurma packed for hostel relief.',
        category: 'cooked_meals',
        ai_cat: 'cooked_meals',
        ai_conf: 95.0,
        ai_label: 'Cooked Veg Meal',
        dietary: 'veg',
        qty: 35,
        unit: 'boxes',
        meals: 35,
        allocated: 35,
        image: '/images/image_1.png',
        prep: pastDate(1.5),
        exp: futureDate(3),
        area: 'T. Nagar',
        address: '24 Pondy Bazaar, T. Nagar, Chennai',
        lat: 13.0418,
        lng: 80.2341,
        notes: 'Currently en route with volunteer Karthik.',
        status: 'in_transit',
      },
    ];

    const donationIds = {};
    const qrHashes = {};
    for (const d of donationsData) {
      const [res] = await rootConn.execute(
        `INSERT INTO Food_Donations
          (donor_id, batch_code, food_name, description, category,
           ai_predicted_category, ai_confidence, ai_predicted_label, ai_confirmed,
           dietary_type, quantity, quantity_unit, estimated_meals, allocated_meals, image_url,
           preparation_time, available_from, expiry_time, pickup_area, pickup_address, pickup_city,
           pickup_latitude, pickup_longitude, pickup_notes, status, expiry_alert_expired_sent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Chennai', ?, ?, ?, ?, ?)`,
        [
          d.donor_id,
          d.batch_code,
          d.food_name,
          d.description,
          d.category,
          d.ai_cat,
          d.ai_conf,
          d.ai_label,
          d.dietary,
          d.qty,
          d.unit,
          d.meals,
          d.allocated,
          d.image,
          d.prep,
          d.prep,
          d.exp,
          d.area,
          d.address,
          d.lat,
          d.lng,
          d.notes,
          d.status,
          d.status === 'expired' ? 1 : 0,
        ]
      );
      donationIds[d.batch_code] = res.insertId;

      if (['approved', 'in_transit', 'delivered'].includes(d.status)) {
        const { qrCodeValue, tokenHash, signature } = generateQrPayload(res.insertId, d.batch_code, d.exp);
        qrHashes[d.batch_code] = { qrCodeValue, tokenHash };
        await rootConn.execute(
          `UPDATE Food_Donations
           SET qr_code_value = ?, qr_token_hash = ?, qr_signature = ?, qr_expires_at = ?, qr_revoked = ?
           WHERE donation_id = ?`,
          [qrCodeValue, tokenHash, signature, d.exp, d.status === 'delivered' ? 1 : 0, res.insertId]
        );
      }

      const actorId =
        d.donor_id === d1.insertId
          ? userIds['donor@foodshare.org']
          : d.donor_id === d2.insertId
          ? userIds['bakery@foodshare.org']
          : userIds['mart@foodshare.org'];
      await rootConn.execute(
        `INSERT INTO Delivery_Tracking (donation_id, updated_by_user_id, status, location_label, latitude, longitude, remarks)
         VALUES (?, ?, 'donation_listed', ?, ?, ?, 'Surplus food listed by donor')`,
        [res.insertId, actorId, d.area, d.lat, d.lng]
      );
    }

    // 8. Seed Requests & QR Verifications
    const [rApproved] = await rootConn.execute(
      `INSERT INTO Donation_Requests (donation_id, ngo_id, assigned_volunteer_id, requested_meals, message, status, decided_by_user_id, approved_at)
       VALUES (?, ?, ?, 75, 'Can distribute at Adyar community shelter by evening.', 'approved', ?, NOW())`,
      [donationIds['FS-4092'], n1.insertId, v1.insertId, userIds['bakery@foodshare.org']]
    );
    await rootConn.execute(
      `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
       VALUES (?, ?, ?, ?, 'approved', 'Approved by Green Oven Bakery. Signed QR generated & volunteer assigned.')`,
      [donationIds['FS-4092'], rApproved.insertId, v1.insertId, userIds['bakery@foodshare.org']]
    );

    const [rTransit] = await rootConn.execute(
      `INSERT INTO Donation_Requests (donation_id, ngo_id, assigned_volunteer_id, requested_meals, message, status, decided_by_user_id, approved_at)
       VALUES (?, ?, ?, 35, 'Urgent dinner requirement for 35 students.', 'approved', ?, NOW())`,
      [donationIds['FS-4101'], n1.insertId, v1.insertId, userIds['donor@foodshare.org']]
    );
    await rootConn.execute(
      `INSERT INTO QR_Verifications (donation_id, request_id, volunteer_id, qr_code_value, token_hash, verification_stage, scan_latitude, scan_longitude, notes)
       VALUES (?, ?, ?, ?, ?, 'pickup', 13.0418, 80.2341, 'Sealed thermal boxes inspected & collected.')`,
      [
        donationIds['FS-4101'],
        rTransit.insertId,
        v1.insertId,
        qrHashes['FS-4101'].qrCodeValue,
        qrHashes['FS-4101'].tokenHash,
      ]
    );
    await rootConn.execute(
      `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
       VALUES (?, ?, ?, ?, 'picked_up', 'Pickup verified via QR scan by Karthik Subramanian')`,
      [donationIds['FS-4101'], rTransit.insertId, v1.insertId, userIds['volunteer@foodshare.org']]
    );

    const [rDel] = await rootConn.execute(
      `INSERT INTO Donation_Requests (donation_id, ngo_id, assigned_volunteer_id, requested_meals, message, status, decided_by_user_id, approved_at, completed_at)
       VALUES (?, ?, ?, 80, 'Evening snacks for elders home.', 'completed', ?, DATE_SUB(NOW(), INTERVAL 3 HOUR), DATE_SUB(NOW(), INTERVAL 1 HOUR))`,
      [donationIds['FS-4088'], n2.insertId, v2.insertId, userIds['bakery@foodshare.org']]
    );
    await rootConn.execute(
      `INSERT INTO QR_Verifications (donation_id, request_id, volunteer_id, qr_code_value, token_hash, verification_stage, notes)
       VALUES (?, ?, ?, ?, ?, 'pickup', 'Picked up intact'), (?, ?, ?, ?, ?, 'delivery', 'Received & verified by NGO coordinator')`,
      [
        donationIds['FS-4088'], rDel.insertId, v2.insertId, qrHashes['FS-4088'].qrCodeValue, qrHashes['FS-4088'].tokenHash,
        donationIds['FS-4088'], rDel.insertId, v2.insertId, qrHashes['FS-4088'].qrCodeValue, qrHashes['FS-4088'].tokenHash,
      ]
    );
    await rootConn.execute(
      `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
       VALUES (?, ?, ?, ?, 'delivered', 'Completed handover verified with QR code')`,
      [donationIds['FS-4088'], rDel.insertId, v2.insertId, userIds['priya@foodshare.org']]
    );

    // 9. Seed Notifications (with deep links per FR-NOT-03)
    const sampleNotifications = [
      [
        userIds['ngo@foodshare.org'],
        donationIds['FS-4108'],
        'expiry_warning',
        'Food Expiry Alert',
        'உணவு காலாவதி எச்சரிக்கை',
        '45 Veg Biryani boxes (FS-4108) expire in ~1h 45m at T. Nagar.',
        '45 சைவ பிரியாணி பெட்டிகள் (FS-4108) டி. நகரில் இன்னும் 1ம 45நிமி-இல் காலாவதியாகும்.',
        '/nearby',
        'warning',
      ],
      [
        userIds['ngo@foodshare.org'],
        donationIds['FS-4092'],
        'request_approved',
        'Request Approved! QR Ready (FS-4092)',
        'கோரிக்கை ஏற்கப்பட்டது! QR தயார் (FS-4092)',
        'Green Oven Bakery approved 25 kg bread & rolls. Volunteer Karthik assigned.',
        'கிரீன் ஓவன் பேக்கரி 25 கிலோ ரொட்டியை ஒப்புக்கொண்டது. கார்த்திக் நியமிக்கப்பட்டுள்ளார்.',
        '/ngo',
        'success',
      ],
      [
        userIds['donor@foodshare.org'],
        donationIds['FS-4101'],
        'pickup_verified',
        'QR Pickup Verified (FS-4101)',
        'QR சேகரிப்பு சரிபார்க்கப்பட்டது (FS-4101)',
        'Volunteer Karthik picked up Evening Chapati & Kurma Boxes via QR scan.',
        'தன்னார்வலர் கார்த்திக் சப்பாத்தி மற்றும் குருமா பெட்டிகளை QR மூலம் சரிபார்த்து பெற்றார்.',
        '/donor',
        'success',
      ],
      [
        userIds['volunteer@foodshare.org'],
        donationIds['FS-4092'],
        'volunteer_assigned',
        'New Pickup Assigned: FS-4092',
        'புதிய சேகரிப்பு பணி: FS-4092',
        'Pick up Whole-Wheat Bread & Rolls from Green Oven Bakery (Adyar) and deliver to Udhavum Ullangal NGO.',
        'கிரீன் ஓவன் பேக்கரியில் (அடையாறு) ரொட்டிகளைப் பெற்று உதவும் உள்ளங்கள் NGO-விடம் வழங்கவும்.',
        '/volunteer',
        'info',
      ],
      [
        userIds['admin@foodshare.org'],
        donationIds['FS-4075'],
        'donation_expired',
        'Auto-Blocked Expired Food (FS-4075)',
        'காலாவதியான உணவு தடுக்கப்பட்டது (FS-4075)',
        'Morning Idli & Sambar Batch expired and was marked unavailable automatically.',
        'காலை இட்லி & சாம்பார் காலாவதியானதால் தானியங்கியாக நிறுத்தப்பட்டது.',
        '/admin',
        'error',
      ],
    ];
    for (const n of sampleNotifications) {
      await rootConn.execute(
        `INSERT INTO Notifications (user_id, donation_id, type, title_en, title_ta, message_en, message_ta, link_path, severity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        n
      );
    }

    // 10. Seed Initial Audit Log Entries
    await rootConn.execute(
      `INSERT INTO Audit_Logs (actor_id, actor_role, action, entity_type, entity_id, reason) VALUES
       (?, 'admin', 'ngo_verified', 'NGOs', 'Udhavum Ullangal NGO', 'Verified TN registration TN-SOC-4821/2018'),
       (?, 'donor', 'request_approved_qr_issued', 'Food_Donations', 'FS-4092', 'Allocated 75 meals with signed QR token'),
       (NULL, 'system', 'donation_auto_expired', 'Food_Donations', 'FS-4075', 'Passed declared expiry deadline')`,
      [userIds['admin@foodshare.org'], userIds['bakery@foodshare.org']]
    );

    console.log('✅ Seeded all 15 SRS v1.0 tables with realistic sample data.');
    console.log('\n📋 Demo Login Accounts (Password for all: Password@123):');
    console.log('   Donor     : donor@foodshare.org');
    console.log('   NGO       : ngo@foodshare.org');
    console.log('   Volunteer : volunteer@foodshare.org');
    console.log('   Admin     : admin@foodshare.org\n');
  } finally {
    if (isSqlite) {
      await pool.end();
    } else {
      await rootConn.end();
    }
  }
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
