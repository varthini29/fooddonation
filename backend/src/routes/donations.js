const express = require('express');
const { body } = require('express-validator');
const { pool, withTransaction } = require('../config/db');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');
const { handleValidation } = require('../middleware/validate');
const { storeFoodImage } = require('../services/storageService');
const { notifyRole, createNotification } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');
const { haversineKm, estimateMeals, generateBatchCode, toMySQLDateTime, formatExpiryInfo } = require('../utils/geo');

const router = express.Router();

const VALID_CATEGORIES = [
  'cooked_meals',
  'bakery',
  'fresh_produce',
  'packaged_food',
  'dairy',
  'beverages',
  'grains_dry',
  'desserts',
  'other',
];

function roundApproxCoord(coord) {
  return Math.round(Number(coord) * 100) / 100; // ~1.1 km privacy precision for unauthenticated viewers
}

function enrichDonation(row, user = null, userLat = null, userLng = null) {
  const expiry = formatExpiryInfo(row.expiry_time);
  const effectiveStatus =
    expiry.is_expired && ['available', 'requested', 'approved'].includes(row.status)
      ? 'expired'
      : row.status;

  let distance_km = null;
  if (userLat !== null && userLng !== null && !Number.isNaN(userLat) && !Number.isNaN(userLng)) {
    distance_km = haversineKm(userLat, userLng, Number(row.pickup_latitude), Number(row.pickup_longitude));
  }

  // SRS FR-REQ-04, FR-REQ-07, §12.3: Protect donor personal data from unauthorized public views
  const isPrivileged =
    user &&
    (user.role === 'admin' ||
      (user.role === 'donor' && user.donor?.donor_id === row.donor_id) ||
      (user.role === 'ngo' && row.is_approved_for_viewer) ||
      (user.role === 'volunteer' && row.is_assigned_to_viewer));

  const remainingMeals = Math.max(0, Number(row.estimated_meals) - Number(row.allocated_meals || 0));

  const out = {
    ...row,
    quantity: Number(row.quantity),
    estimated_meals: Number(row.estimated_meals),
    allocated_meals: Number(row.allocated_meals || 0),
    remaining_meals: remainingMeals,
    pickup_latitude: isPrivileged ? Number(row.pickup_latitude) : roundApproxCoord(row.pickup_latitude),
    pickup_longitude: isPrivileged ? Number(row.pickup_longitude) : roundApproxCoord(row.pickup_longitude),
    pickup_address: isPrivileged ? row.pickup_address : `${row.pickup_area || row.pickup_city}, ${row.pickup_city}`,
    donor_phone: isPrivileged ? row.donor_phone : undefined,
    pickup_notes: isPrivileged ? row.pickup_notes : undefined,
    address_masked: !isPrivileged,
    ai_confidence: row.ai_confidence !== null ? Number(row.ai_confidence) : null,
    ai_confirmed: Boolean(row.ai_confirmed),
    is_hidden: Boolean(row.is_hidden),
    status: effectiveStatus,
    expiry_info: expiry,
    distance_km,
  };

  delete out.qr_signature;
  delete out.qr_token_hash;
  if (!isPrivileged) {
    delete out.qr_code_value;
  }
  return out;
}

// GET /api/donations (Public nearby finder with pagination & minimal disclosure)
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const {
      category,
      status,
      search,
      dietary_type,
      include_expired = 'false',
      lat,
      lng,
      radius_km,
      limit = '50',
      page = '1',
    } = req.query;

    const conditions = ['fd.is_hidden = 0', "fd.status != 'draft'"];
    const params = [];

    if (category && category !== 'all' && VALID_CATEGORIES.includes(category)) {
      conditions.push('fd.category = ?');
      params.push(category);
    }

    if (dietary_type && ['veg', 'non_veg', 'vegan'].includes(dietary_type)) {
      conditions.push('fd.dietary_type = ?');
      params.push(dietary_type);
    }

    if (status && status !== 'all') {
      conditions.push('fd.status = ?');
      params.push(status);
    } else if (include_expired !== 'true') {
      conditions.push("fd.status IN ('available', 'requested', 'approved')");
      conditions.push('fd.expiry_time > NOW()');
    }

    if (search && String(search).trim()) {
      const q = `%${String(search).trim()}%`;
      conditions.push(
        '(fd.food_name LIKE ? OR fd.description LIKE ? OR fd.pickup_area LIKE ? OR fd.pickup_city LIKE ? OR d.business_name LIKE ?)'
      );
      params.push(q, q, q, q, q);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    const ngoId = req.user?.ngo?.ngo_id || 0;
    const volId = req.user?.volunteer?.volunteer_id || 0;

    const [rows] = await pool.execute(
      `SELECT fd.donation_id, fd.donor_id, fd.batch_code, fd.food_name, fd.description,
              fd.category, fd.ai_predicted_category, fd.ai_confidence, fd.ai_predicted_label, fd.ai_confirmed,
              fd.dietary_type, fd.quantity, fd.quantity_unit, fd.estimated_meals, fd.allocated_meals, fd.image_url,
              fd.preparation_time, fd.available_from, fd.expiry_time, fd.pickup_area, fd.pickup_address,
              fd.pickup_city, fd.pickup_latitude, fd.pickup_longitude, fd.pickup_notes, fd.status,
              fd.is_hidden, fd.qr_code_value, fd.created_at, fd.updated_at,
              d.business_name AS donor_name, d.donor_type, u.phone AS donor_phone, u.user_id AS donor_user_id,
              (SELECT COUNT(*) FROM Donation_Requests dr WHERE dr.donation_id = fd.donation_id AND dr.ngo_id = ? AND dr.status IN ('approved','completed')) AS is_approved_for_viewer,
              (SELECT COUNT(*) FROM Donation_Requests dr WHERE dr.donation_id = fd.donation_id AND dr.assigned_volunteer_id = ? AND dr.status IN ('approved','completed')) AS is_assigned_to_viewer
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       JOIN Users u ON u.user_id = d.user_id
       ${whereClause}
       ORDER BY fd.expiry_time ASC, fd.created_at DESC
       LIMIT ${safeLimit} OFFSET ${offset}`,
      [ngoId, volId, ...params]
    );

    const userLat = lat !== undefined && lat !== '' ? Number(lat) : null;
    const userLng = lng !== undefined && lng !== '' ? Number(lng) : null;
    const radius = radius_km !== undefined && radius_km !== '' ? Number(radius_km) : null;

    let donations = rows.map((r) => enrichDonation(r, req.user, userLat, userLng));

    if (radius !== null && !Number.isNaN(radius) && radius > 0 && userLat !== null && userLng !== null) {
      donations = donations.filter((d) => d.distance_km !== null && d.distance_km <= radius);
    }

    if (userLat !== null && userLng !== null) {
      donations.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
    }

    return res.json({ donations, page: safePage, limit: safeLimit });
  } catch (err) {
    next(err);
  }
});

// GET /api/donations/mine
router.get('/mine', authenticate, authorize('donor'), async (req, res, next) => {
  try {
    const donorId = req.user.donor?.donor_id;
    if (!donorId) return res.status(400).json({ error: 'Donor profile not found.' });

    const [rows] = await pool.execute(
      `SELECT fd.*,
              (SELECT COUNT(*) FROM Donation_Requests dr WHERE dr.donation_id = fd.donation_id AND dr.status = 'pending') AS pending_requests_count,
              (SELECT n.organization_name FROM Donation_Requests dr JOIN NGOs n ON n.ngo_id = dr.ngo_id WHERE dr.donation_id = fd.donation_id AND dr.status IN ('approved','completed') ORDER BY dr.updated_at DESC LIMIT 1) AS approved_ngo_name,
              (SELECT u.full_name FROM Donation_Requests dr JOIN Volunteers v ON v.volunteer_id = dr.assigned_volunteer_id JOIN Users u ON u.user_id = v.user_id WHERE dr.donation_id = fd.donation_id AND dr.status IN ('approved','completed') ORDER BY dr.updated_at DESC LIMIT 1) AS assigned_volunteer_name
       FROM Food_Donations fd
       WHERE fd.donor_id = ?
       ORDER BY fd.created_at DESC`,
      [donorId]
    );

    return res.json({ donations: rows.map((r) => enrichDonation(r, req.user)) });
  } catch (err) {
    next(err);
  }
});

// GET /api/donations/:id
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const donationId = Number(req.params.id);
    if (!donationId) return res.status(400).json({ error: 'Invalid donation ID.' });

    const ngoId = req.user?.ngo?.ngo_id || 0;
    const volId = req.user?.volunteer?.volunteer_id || 0;

    const [rows] = await pool.execute(
      `SELECT fd.*, d.business_name AS donor_name, d.donor_type, u.phone AS donor_phone, u.user_id AS donor_user_id,
              (SELECT COUNT(*) FROM Donation_Requests dr WHERE dr.donation_id = fd.donation_id AND dr.ngo_id = ? AND dr.status IN ('approved','completed')) AS is_approved_for_viewer,
              (SELECT COUNT(*) FROM Donation_Requests dr WHERE dr.donation_id = fd.donation_id AND dr.assigned_volunteer_id = ? AND dr.status IN ('approved','completed')) AS is_assigned_to_viewer
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       JOIN Users u ON u.user_id = d.user_id
       WHERE fd.donation_id = ?`,
      [ngoId, volId, donationId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Donation not found.' });
    }

    const donation = enrichDonation(rows[0], req.user);

    if (
      donation.is_hidden &&
      req.user?.role !== 'admin' &&
      req.user?.donor?.donor_id !== donation.donor_id
    ) {
      return res.status(404).json({ error: 'Donation not found.' });
    }

    const [tracking] = await pool.execute(
      `SELECT dt.tracking_id, dt.status, dt.location_label, dt.remarks, dt.created_at,
              u.full_name AS updated_by_name, u.role AS updated_by_role
       FROM Delivery_Tracking dt
       JOIN Users u ON u.user_id = dt.updated_by_user_id
       WHERE dt.donation_id = ?
       ORDER BY dt.created_at ASC`,
      [donationId]
    );

    const [verifications] = await pool.execute(
      `SELECT qv.verification_id, qv.verification_stage, qv.is_manual_override, qv.verified_at, qv.notes,
              u.full_name AS volunteer_name
       FROM QR_Verifications qv
       JOIN Volunteers v ON v.volunteer_id = qv.volunteer_id
       JOIN Users u ON u.user_id = v.user_id
       WHERE qv.donation_id = ?
       ORDER BY qv.verified_at ASC`,
      [donationId]
    );

    return res.json({ donation, tracking, verifications });
  } catch (err) {
    next(err);
  }
});

// POST /api/donations
router.post(
  '/',
  authenticate,
  authorize('donor'),
  uploadImage.single('image'),
  [
    body('food_name').trim().isLength({ min: 2, max: 160 }).withMessage('Food name is required.'),
    body('category').trim().isIn(VALID_CATEGORIES).withMessage('Valid food category is required.'),
    body('quantity').isFloat({ gt: 0 }).withMessage('Quantity must be greater than 0.'),
    body('quantity_unit').isIn(['meals', 'kg', 'boxes', 'liters', 'packets']).withMessage('Valid unit is required.'),
    body('preparation_time').notEmpty().withMessage('Preparation time is required.'),
    body('expiry_time').notEmpty().withMessage('Expiry time is required.'),
    body('pickup_address').trim().isLength({ min: 4, max: 255 }).withMessage('Pickup address is required.'),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const donorId = req.user.donor?.donor_id;
      if (!donorId) return res.status(400).json({ error: 'Donor profile missing.' });

      const prepDate = new Date(req.body.preparation_time);
      const expDate = new Date(req.body.expiry_time);
      const availDate = req.body.available_from ? new Date(req.body.available_from) : new Date();
      if (Number.isNaN(prepDate.getTime()) || Number.isNaN(expDate.getTime())) {
        return res.status(400).json({ error: 'Invalid preparation or expiry timestamp.' });
      }
      if (expDate <= prepDate) {
        return res.status(400).json({ error: 'Expiry time must be after preparation time.' });
      }
      const isDraft = req.body.status === 'draft';
      if (!isDraft && expDate <= new Date()) {
        return res.status(400).json({ error: 'Expiry time must be in the future. Expired food cannot be donated.' });
      }

      let imageUrl = null;
      if (req.file) {
        const stored = await storeFoodImage(req.file);
        imageUrl = stored?.url || null;
      } else if (req.body.existing_image_url) {
        const rawUrl = String(req.body.existing_image_url).trim();
        const isSafeUrl =
          rawUrl.startsWith('/uploads/') ||
          rawUrl.startsWith('/images/') ||
          /^https?:\/\//i.test(rawUrl);
        if (!isSafeUrl) {
          return res.status(400).json({ error: 'Invalid image URL. Only HTTP(S) or local upload paths are allowed.' });
        }
        imageUrl = rawUrl.slice(0, 500);
      }

      const quantity = Number(req.body.quantity);
      const unit = req.body.quantity_unit;
      const estimatedMeals = estimateMeals(quantity, unit);
      const lat = Number(req.body.pickup_latitude) || req.user.donor.latitude || 13.0827;
      const lng = Number(req.body.pickup_longitude) || req.user.donor.longitude || 80.2707;
      const dietaryType = ['veg', 'non_veg', 'vegan'].includes(req.body.dietary_type)
        ? req.body.dietary_type
        : 'veg';
      const pickupArea = (req.body.pickup_area || req.body.pickup_address.split(',').slice(-2, -1)[0] || req.user.donor.area_label || 'Chennai').trim().slice(0, 100);
      const initialStatus = isDraft ? 'draft' : 'available';

      const created = await withTransaction(async (conn) => {
        const tempCode = `FS-T${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
        const [result] = await conn.execute(
          `INSERT INTO Food_Donations
            (donor_id, batch_code, food_name, description, category,
             ai_predicted_category, ai_confidence, ai_predicted_label, ai_confirmed,
             dietary_type, quantity, quantity_unit, estimated_meals, allocated_meals, image_url,
             preparation_time, available_from, expiry_time, pickup_area, pickup_address, pickup_city,
             pickup_latitude, pickup_longitude, pickup_notes, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            donorId,
            tempCode,
            req.body.food_name.trim(),
            req.body.description ? req.body.description.trim().slice(0, 1000) : null,
            req.body.category,
            req.body.ai_predicted_category || null,
            req.body.ai_confidence ? Number(req.body.ai_confidence) : null,
            req.body.ai_predicted_label || null,
            req.body.ai_confirmed === 'true' || req.body.ai_confirmed === true || req.body.ai_confirmed === '1' ? 1 : 0,
            dietaryType,
            quantity,
            unit,
            estimatedMeals,
            imageUrl,
            toMySQLDateTime(prepDate),
            toMySQLDateTime(availDate),
            toMySQLDateTime(expDate),
            pickupArea,
            req.body.pickup_address.trim(),
            (req.body.pickup_city || req.user.donor.city || 'Chennai').trim(),
            lat,
            lng,
            req.body.pickup_notes ? req.body.pickup_notes.trim().slice(0, 300) : null,
            initialStatus,
          ]
        );

        const donationId = result.insertId;
        const batchCode = generateBatchCode(donationId);
        await conn.execute('UPDATE Food_Donations SET batch_code = ? WHERE donation_id = ?', [
          batchCode,
          donationId,
        ]);

        if (!isDraft) {
          await conn.execute(
            `UPDATE Donors
             SET total_donations_count = total_donations_count + 1,
                 total_meals_donated = total_meals_donated + ?
             WHERE donor_id = ?`,
            [estimatedMeals, donorId]
          );

          await conn.execute(
            `INSERT INTO Delivery_Tracking
              (donation_id, updated_by_user_id, status, location_label, latitude, longitude, remarks)
             VALUES (?, ?, 'donation_listed', ?, ?, ?, 'Surplus food listed by donor')`,
            [donationId, req.user.user_id, pickupArea, lat, lng]
          );

          await notifyRole(
            'ngo',
            {
              donationId,
              type: 'new_donation',
              titleEn: `New Donation: ${req.body.food_name.trim()}`,
              titleTa: `புதிய உணவு தானம்: ${req.body.food_name.trim()}`,
              messageEn: `${req.user.donor.business_name} listed ${quantity} ${unit} (~${estimatedMeals} meals) in ${pickupArea}.`,
              messageTa: `${req.user.donor.business_name} ${quantity} ${unit} (~${estimatedMeals} உணவுகள்) ${pickupArea}-இல் பதிவு செய்துள்ளது.`,
              linkPath: '/nearby',
              severity: 'info',
            },
            conn
          );
        }

        await logAudit({
          actorId: req.user.user_id,
          actorRole: req.user.role,
          action: isDraft ? 'donation_draft_saved' : 'donation_published',
          entityType: 'Food_Donations',
          entityId: batchCode,
          reason: `${quantity} ${unit}`,
          correlationId: req.correlationId,
          conn,
        });

        const [[row]] = await conn.execute('SELECT * FROM Food_Donations WHERE donation_id = ?', [donationId]);
        return row;
      });

      return res.status(201).json({
        message: isDraft ? 'Draft saved successfully.' : 'Food donation published successfully.',
        donation: enrichDonation(created, req.user),
      });
    } catch (err) {
      next(err);
    }
  }
);

// Shared update handler for PUT /:id and PATCH /:id (SRS §17.3)
async function updateDonationHandler(req, res, next) {
  try {
    const donationId = Number(req.params.id);
    const [rows] = await pool.execute('SELECT * FROM Food_Donations WHERE donation_id = ?', [donationId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Donation not found.' });

    const existing = rows[0];
    if (req.user.role === 'donor' && existing.donor_id !== req.user.donor?.donor_id) {
      return res.status(403).json({ error: 'You can only edit your own donations.' });
    }
    if (['picked_up', 'in_transit', 'delivered', 'cancelled'].includes(existing.status) && req.user.role !== 'admin') {
      return res.status(400).json({ error: `Cannot edit a donation that is already ${existing.status}.` });
    }

    const prepDate = req.body.preparation_time ? new Date(req.body.preparation_time) : new Date(existing.preparation_time);
    const expDate = req.body.expiry_time ? new Date(req.body.expiry_time) : new Date(existing.expiry_time);
    if (expDate <= prepDate) {
      return res.status(400).json({ error: 'Expiry time must be after preparation time.' });
    }

    let imageUrl = existing.image_url;
    if (req.file) {
      const stored = await storeFoodImage(req.file);
      if (stored?.url) imageUrl = stored.url;
    }

    const quantity = req.body.quantity !== undefined ? Number(req.body.quantity) : Number(existing.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return res.status(400).json({ error: 'Quantity must be a positive number greater than 0.' });
    }
    const validUnits = ['meals', 'kg', 'boxes', 'liters', 'packets'];
    const unit = req.body.quantity_unit || existing.quantity_unit;
    if (!validUnits.includes(unit)) {
      return res.status(400).json({ error: 'Valid quantity unit is required.' });
    }
    if (Number.isNaN(prepDate.getTime()) || Number.isNaN(expDate.getTime())) {
      return res.status(400).json({ error: 'Invalid preparation or expiry timestamp.' });
    }
    const estimatedMeals = estimateMeals(quantity, unit);
    if (req.body.category && !VALID_CATEGORIES.includes(req.body.category)) {
      return res.status(400).json({ error: 'Invalid food category.' });
    }
    if (estimatedMeals < Number(existing.allocated_meals || 0)) {
      return res.status(400).json({
        error: `Cannot reduce quantity below already allocated meals (${existing.allocated_meals}).`,
      });
    }

    const availDate = req.body.available_from ? new Date(req.body.available_from) : existing.available_from;
    const pickupArea = req.body.pickup_area
      ? String(req.body.pickup_area).trim().slice(0, 100)
      : existing.pickup_area;

    let nextStatus = existing.status;
    if (req.body.status === 'available' && existing.status === 'draft' && expDate > new Date()) {
      nextStatus = 'available';
    } else if (expDate > new Date() && existing.status === 'expired' && req.user.role === 'admin') {
      nextStatus = 'available';
    }

    await pool.execute(
      `UPDATE Food_Donations
       SET food_name = ?,
           description = ?,
           category = ?,
           dietary_type = ?,
           quantity = ?,
           quantity_unit = ?,
           estimated_meals = ?,
           image_url = ?,
           preparation_time = ?,
           available_from = ?,
           expiry_time = ?,
           pickup_area = ?,
           pickup_address = ?,
           pickup_city = ?,
           pickup_latitude = ?,
           pickup_longitude = ?,
           pickup_notes = ?,
           status = ?
       WHERE donation_id = ?`,
      [
        (req.body.food_name || existing.food_name).trim(),
        req.body.description !== undefined ? req.body.description.trim() : existing.description,
        req.body.category || existing.category,
        ['veg', 'non_veg', 'vegan'].includes(req.body.dietary_type) ? req.body.dietary_type : existing.dietary_type,
        quantity,
        unit,
        estimatedMeals,
        imageUrl,
        toMySQLDateTime(prepDate),
        availDate ? toMySQLDateTime(availDate) : null,
        toMySQLDateTime(expDate),
        pickupArea,
        (req.body.pickup_address || existing.pickup_address).trim(),
        (req.body.pickup_city || existing.pickup_city).trim(),
        req.body.pickup_latitude !== undefined ? Number(req.body.pickup_latitude) : existing.pickup_latitude,
        req.body.pickup_longitude !== undefined ? Number(req.body.pickup_longitude) : existing.pickup_longitude,
        req.body.pickup_notes !== undefined ? req.body.pickup_notes : existing.pickup_notes,
        nextStatus,
        donationId,
      ]
    );

    await pool.execute(
      `INSERT INTO Delivery_Tracking (donation_id, updated_by_user_id, status, remarks)
       VALUES (?, ?, 'donation_updated', 'Donation details updated')`,
      [donationId, req.user.user_id]
    );

    // Notify affected NGOs on material change after request (FR-DON-07)
    const [affectedReqs] = await pool.execute(
      `SELECT DISTINCT n.user_id AS ngo_user_id
       FROM Donation_Requests dr
       JOIN NGOs n ON n.ngo_id = dr.ngo_id
       WHERE dr.donation_id = ? AND dr.status IN ('pending', 'approved')`,
      [donationId]
    );
    for (const r of affectedReqs) {
      await createNotification({
        userId: r.ngo_user_id,
        donationId,
        type: 'system',
        titleEn: `Listing Updated: ${existing.batch_code}`,
        titleTa: `தான விவரம் மாற்றப்பட்டது: ${existing.batch_code}`,
        messageEn: `The donor updated details for "${req.body.food_name || existing.food_name}". Please re-check quantity and expiry.`,
        messageTa: `"${req.body.food_name || existing.food_name}" விவரங்களை தானம் செய்பவர் மாற்றியுள்ளார்.`,
        linkPath: '/ngo',
        severity: 'warning',
      });
    }

    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: 'donation_updated',
      entityType: 'Food_Donations',
      entityId: existing.batch_code,
      correlationId: req.correlationId,
    });

    const [[updated]] = await pool.execute('SELECT * FROM Food_Donations WHERE donation_id = ?', [donationId]);
    return res.json({ message: 'Donation updated successfully.', donation: enrichDonation(updated, req.user) });
  } catch (err) {
    next(err);
  }
}

router.put('/:id', authenticate, authorize('donor', 'admin'), uploadImage.single('image'), updateDonationHandler);
router.patch('/:id', authenticate, authorize('donor', 'admin'), uploadImage.single('image'), updateDonationHandler);

// PATCH /api/donations/:id/cancel
router.patch('/:id/cancel', authenticate, authorize('donor', 'admin'), async (req, res, next) => {
  try {
    const donationId = Number(req.params.id);
    const reason = (req.body?.reason || '').trim() || 'Cancelled by donor';

    await withTransaction(async (conn) => {
      const [rows] = await conn.execute('SELECT * FROM Food_Donations WHERE donation_id = ? FOR UPDATE', [donationId]);
      if (rows.length === 0) {
        const err = new Error('Donation not found.');
        err.status = 404;
        throw err;
      }
      const existing = rows[0];
      if (req.user.role === 'donor' && existing.donor_id !== req.user.donor?.donor_id) {
        const err = new Error('You can only cancel your own donations.');
        err.status = 403;
        throw err;
      }
      if (['picked_up', 'in_transit', 'delivered'].includes(existing.status) && req.user.role !== 'admin') {
        const err = new Error(`Cannot cancel a donation once it is ${existing.status}.`);
        err.status = 400;
        throw err;
      }

      await conn.execute("UPDATE Food_Donations SET status = 'cancelled', qr_revoked = 1 WHERE donation_id = ?", [
        donationId,
      ]);

      const [affected] = await conn.execute(
        `SELECT n.user_id AS ngo_user_id FROM Donation_Requests dr JOIN NGOs n ON n.ngo_id = dr.ngo_id
         WHERE dr.donation_id = ? AND dr.status IN ('pending', 'approved')`,
        [donationId]
      );
      await conn.execute(
        `UPDATE Donation_Requests SET status = 'cancelled', rejection_reason = ?
         WHERE donation_id = ? AND status IN ('pending', 'approved')`,
        [reason, donationId]
      );
      await conn.execute(
        `INSERT INTO Delivery_Tracking (donation_id, updated_by_user_id, status, remarks)
         VALUES (?, ?, 'cancelled', ?)`,
        [donationId, req.user.user_id, reason]
      );

      for (const a of affected) {
        await createNotification({
          userId: a.ngo_user_id,
          donationId,
          type: 'request_rejected',
          titleEn: `Donation Cancelled: ${existing.batch_code}`,
          titleTa: `தானம் ரத்து செய்யப்பட்டது: ${existing.batch_code}`,
          messageEn: `${existing.food_name} was cancelled. Reason: ${reason}`,
          messageTa: `${existing.food_name} ரத்து செய்யப்பட்டது. காரணம்: ${reason}`,
          linkPath: '/ngo',
          severity: 'warning',
          conn,
        });
      }

      await logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: 'donation_cancelled',
        entityType: 'Food_Donations',
        entityId: existing.batch_code,
        reason,
        correlationId: req.correlationId,
        conn,
      });
    });

    return res.json({ message: 'Donation cancelled successfully.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/donations/:id/report (Flag suspicious listing for admin moderation — FR-ADM-04)
router.post(
  '/:id/report',
  authenticate,
  [body('reason').trim().isLength({ min: 5, max: 400 }).withMessage('Please describe the issue (min 5 chars).'), handleValidation],
  async (req, res, next) => {
    try {
      const donationId = Number(req.params.id);
      const [[don]] = await pool.execute('SELECT donation_id, batch_code FROM Food_Donations WHERE donation_id = ?', [
        donationId,
      ]);
      if (!don) return res.status(404).json({ error: 'Donation not found.' });

      await pool.execute(
        `INSERT INTO Donation_Reports (donation_id, reporter_user_id, reason) VALUES (?, ?, ?)`,
        [donationId, req.user.user_id, req.body.reason.trim()]
      );

      await notifyRole('admin', {
        donationId,
        type: 'moderation',
        titleEn: `Listing Reported: ${don.batch_code}`,
        titleTa: `தானம் புகாரளிக்கப்பட்டது: ${don.batch_code}`,
        messageEn: `Reason: ${req.body.reason.trim()}`,
        messageTa: `காரணம்: ${req.body.reason.trim()}`,
        linkPath: '/admin',
        severity: 'warning',
      });

      await logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: 'donation_reported',
        entityType: 'Food_Donations',
        entityId: don.batch_code,
        reason: req.body.reason.trim(),
        correlationId: req.correlationId,
      });

      return res.status(201).json({ message: 'Report submitted for admin review. Thank you.' });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
