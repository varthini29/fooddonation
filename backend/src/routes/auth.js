const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { body } = require('express-validator');
const { pool, withTransaction } = require('../config/db');
const { authenticate, authorize, signToken, loadUserWithRole } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { createNotification, notifyRole } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');

const router = express.Router();

// POST /api/auth/register
router.post(
  '/register',
  [
    body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Full name must be 2-120 characters.'),
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required.'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long.'),
    body('phone').trim().isLength({ min: 7, max: 24 }).withMessage('Valid phone number is required.'),
    body('role').isIn(['donor', 'ngo', 'volunteer']).withMessage('Role must be donor, ngo, or volunteer.'),
    body('language_pref').optional().isIn(['en', 'ta']),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const {
        full_name,
        email,
        password,
        phone,
        role,
        language_pref = 'en',
        business_name,
        donor_type = 'restaurant',
        address = 'Chennai, Tamil Nadu',
        area_label = 'Central Chennai',
        city = 'Chennai',
        latitude = 13.0827,
        longitude = 80.2707,
        fssai_license = null,
        organization_name,
        registration_number,
        service_area = 'Central Chennai',
        beneficiaries_capacity = 100,
        vehicle_type = 'two_wheeler',
        vehicle_number = null,
      } = req.body;

      // Reject duplicate email or phone (FR-AUTH-02)
      const [existing] = await pool.execute('SELECT user_id, email FROM Users WHERE email = ? OR phone = ?', [
        email,
        phone,
      ]);
      if (existing.length > 0) {
        return res.status(409).json({
          error:
            existing[0].email === email
              ? 'An account with this email already exists.'
              : 'An account with this phone number already exists.',
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);

      const newUserId = await withTransaction(async (conn) => {
        const isAutoVerified = role === 'donor' || role === 'volunteer' ? 1 : 0;
        const accountStatus = role === 'ngo' ? 'pending' : 'active';
        const [uResult] = await conn.execute(
          `INSERT INTO Users (full_name, email, password_hash, phone, role, account_status, language_pref, is_verified)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [full_name, email, passwordHash, phone, role, accountStatus, language_pref, isAutoVerified]
        );
        const userId = uResult.insertId;

        await conn.execute('INSERT INTO Notification_Preferences (user_id) VALUES (?)', [userId]);

        if (role === 'donor') {
          await conn.execute(
            `INSERT INTO Donors (user_id, business_name, donor_type, address, area_label, city, latitude, longitude, fssai_license)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              userId,
              (business_name || full_name).trim().slice(0, 160),
              ['restaurant', 'bakery', 'hotel', 'supermarket', 'caterer', 'household'].includes(donor_type)
                ? donor_type
                : 'restaurant',
              address.trim().slice(0, 255),
              (area_label || city).trim().slice(0, 100),
              city.trim().slice(0, 80),
              Number(latitude) || 13.0827,
              Number(longitude) || 80.2707,
              fssai_license ? String(fssai_license).trim().slice(0, 60) : null,
            ]
          );
        } else if (role === 'ngo') {
          await conn.execute(
            `INSERT INTO NGOs (user_id, organization_name, registration_number, service_area, address, city, latitude, longitude, beneficiaries_capacity, verification_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
            [
              userId,
              (organization_name || full_name).trim().slice(0, 180),
              (registration_number || `TN-NGO-${Date.now().toString().slice(-6)}`).trim().slice(0, 80),
              service_area.trim().slice(0, 160),
              address.trim().slice(0, 255),
              city.trim().slice(0, 80),
              Number(latitude) || 13.0604,
              Number(longitude) || 80.2496,
              Math.max(10, Number(beneficiaries_capacity) || 100),
            ]
          );
        } else if (role === 'volunteer') {
          await conn.execute(
            `INSERT INTO Volunteers (user_id, vehicle_type, vehicle_number, service_area, latitude, longitude, availability_status)
             VALUES (?, ?, ?, ?, ?, ?, 'available')`,
            [
              userId,
              ['bicycle', 'two_wheeler', 'car', 'van'].includes(vehicle_type) ? vehicle_type : 'two_wheeler',
              vehicle_number ? String(vehicle_number).trim().slice(0, 30) : null,
              service_area.trim().slice(0, 160),
              Number(latitude) || 13.0732,
              Number(longitude) || 80.2609,
            ]
          );
        }

        await logAudit({
          actorId: userId,
          actorRole: role,
          action: 'user_registered',
          entityType: 'Users',
          entityId: userId,
          reason: role === 'ngo' ? 'Pending admin NGO verification' : 'Self registration active',
          correlationId: req.correlationId,
          conn,
        });

        await createNotification({
          userId,
          type: 'system',
          titleEn: 'Welcome to FoodShare!',
          titleTa: 'FoodShare தளத்திற்கு வரவேற்கிறோம்!',
          messageEn:
            role === 'ngo'
              ? 'Your NGO account is registered and awaits admin verification before claiming donations.'
              : `Your ${role} account is active. Help reduce food waste and nourish our community.`,
          messageTa:
            role === 'ngo'
              ? 'உங்கள் NGO கணக்கு பதிவு செய்யப்பட்டது. உணவு கோருவதற்கு முன் நிர்வாகி சரிபார்ப்பு தேவை.'
              : `உங்கள் ${role} கணக்கு தயாராக உள்ளது. உணவு வீணாவதைத் தடுத்து சமூகத்திற்கு உதவுவோம்.`,
          linkPath: `/${role}`,
          severity: role === 'ngo' ? 'info' : 'success',
          conn,
        });

        if (role === 'ngo') {
          await notifyRole(
            'admin',
            {
              type: 'system',
              titleEn: 'New NGO Verification Pending',
              titleTa: 'புதிய NGO சரிபார்ப்பு நிலுவையில்',
              messageEn: `${organization_name || full_name} registered and awaits admin verification.`,
              messageTa: `${organization_name || full_name} பதிவு செய்து நிர்வாகி சரிபார்ப்பிற்காக காத்திருக்கிறது.`,
              linkPath: '/admin',
              severity: 'info',
            },
            conn
          );
        }

        return userId;
      });

      const user = await loadUserWithRole(newUserId);
      const token = signToken({ user_id: user.user_id, role: user.role, tv: user.token_version });

      return res.status(201).json({
        message: 'Account created successfully.',
        token,
        user,
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/login
router.post(
  '/login',
  [
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required.'),
    body('password').notEmpty().withMessage('Password is required.'),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const { email, password } = req.body;
      const [rows] = await pool.execute(
        'SELECT user_id, email, password_hash, role, account_status, is_active, token_version FROM Users WHERE email = ?',
        [email]
      );
      if (rows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      const record = rows[0];
      if (!record.is_active || record.account_status === 'suspended') {
        return res.status(403).json({ error: 'This account is suspended. Please contact support.' });
      }
      const match = await bcrypt.compare(password, record.password_hash);
      if (!match) {
        await logAudit({
          actorId: record.user_id,
          actorRole: record.role,
          action: 'login_failed',
          entityType: 'Users',
          entityId: record.user_id,
          reason: 'Invalid password',
          correlationId: req.correlationId,
        });
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      await pool.execute('UPDATE Users SET last_login_at = NOW() WHERE user_id = ?', [record.user_id]);
      const user = await loadUserWithRole(record.user_id);
      const token = signToken({ user_id: user.user_id, role: user.role, tv: user.token_version });

      return res.json({ message: 'Signed in successfully.', token, user });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/logout (Secure server-side token revocation — FR-AUTH-07, NFR-SEC-02)
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await pool.execute('UPDATE Users SET token_version = token_version + 1 WHERE user_id = ?', [
      req.user.user_id,
    ]);
    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: 'user_logout',
      entityType: 'Users',
      entityId: req.user.user_id,
      reason: 'Session token revoked on sign out',
      correlationId: req.correlationId,
    });
    return res.json({ message: 'Signed out and session revoked successfully.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password (Time-limited hashed reset token — FR-AUTH-08)
router.post(
  '/forgot-password',
  [body('email').trim().isEmail().normalizeEmail().withMessage('Valid email is required.'), handleValidation],
  async (req, res, next) => {
    try {
      const { email } = req.body;
      const [rows] = await pool.execute('SELECT user_id, role FROM Users WHERE email = ? AND is_active = 1', [
        email,
      ]);

      // Always respond identically to avoid account enumeration
      let devResetToken = null;
      if (rows.length > 0) {
        const rawToken = crypto.randomBytes(24).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        await pool.execute(
          `INSERT INTO Password_Resets (user_id, token_hash, expires_at)
           VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 30 MINUTE))`,
          [rows[0].user_id, tokenHash]
        );
        await logAudit({
          actorId: rows[0].user_id,
          actorRole: rows[0].role,
          action: 'password_reset_requested',
          entityType: 'Users',
          entityId: rows[0].user_id,
          reason: 'Time-limited reset token generated (30m expiry)',
          correlationId: req.correlationId,
        });
        if (process.env.NODE_ENV !== 'production') {
          devResetToken = rawToken;
        }
      }

      return res.json({
        message: 'If an account matches that email, a time-limited reset token has been generated (valid 30 minutes).',
        ...(devResetToken ? { demo_reset_token: devResetToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/auth/reset-password (FR-AUTH-08)
router.post(
  '/reset-password',
  [
    body('token').trim().notEmpty().withMessage('Reset token is required.'),
    body('new_password').isLength({ min: 8 }).withMessage('New password must be at least 8 characters.'),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const tokenHash = crypto.createHash('sha256').update(String(req.body.token).trim()).digest('hex');
      const [rows] = await pool.execute(
        `SELECT reset_id, user_id, expires_at, used_at FROM Password_Resets WHERE token_hash = ? LIMIT 1`,
        [tokenHash]
      );
      if (rows.length === 0) {
        return res.status(400).json({ error: 'Invalid password reset token.' });
      }
      const reset = rows[0];
      if (reset.used_at) {
        return res.status(400).json({ error: 'This reset token has already been used.' });
      }
      if (new Date(reset.expires_at) <= new Date()) {
        return res.status(400).json({ error: 'This reset token has expired. Request a new one.' });
      }

      const nextHash = await bcrypt.hash(req.body.new_password, 10);
      await withTransaction(async (conn) => {
        await conn.execute(
          'UPDATE Users SET password_hash = ?, token_version = token_version + 1 WHERE user_id = ?',
          [nextHash, reset.user_id]
        );
        await conn.execute('UPDATE Password_Resets SET used_at = NOW() WHERE reset_id = ?', [reset.reset_id]);
        await logAudit({
          actorId: reset.user_id,
          action: 'password_reset_completed',
          entityType: 'Users',
          entityId: reset.user_id,
          reason: 'Password updated and prior sessions revoked',
          correlationId: req.correlationId,
          conn,
        });
      });

      return res.json({ message: 'Password reset successfully. Please sign in with your new password.' });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

// PUT /api/auth/profile
router.put(
  '/profile',
  authenticate,
  [
    body('full_name').optional().trim().isLength({ min: 2, max: 120 }),
    body('phone').optional().trim().isLength({ min: 7, max: 24 }),
    body('language_pref').optional().isIn(['en', 'ta']),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const { full_name, phone, language_pref } = req.body;
      await withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE Users
           SET full_name = COALESCE(?, full_name),
               phone = COALESCE(?, phone),
               language_pref = COALESCE(?, language_pref)
           WHERE user_id = ?`,
          [full_name || null, phone || null, language_pref || null, req.user.user_id]
        );

        if (req.user.role === 'donor' && req.user.donor) {
          const { business_name, donor_type, address, area_label, city, latitude, longitude, fssai_license } = req.body;
          await conn.execute(
            `UPDATE Donors
             SET business_name = COALESCE(?, business_name),
                 donor_type = COALESCE(?, donor_type),
                 address = COALESCE(?, address),
                 area_label = COALESCE(?, area_label),
                 city = COALESCE(?, city),
                 latitude = COALESCE(?, latitude),
                 longitude = COALESCE(?, longitude),
                 fssai_license = COALESCE(?, fssai_license)
             WHERE user_id = ?`,
            [
              business_name || null,
              donor_type || null,
              address || null,
              area_label || null,
              city || null,
              latitude !== undefined ? Number(latitude) : null,
              longitude !== undefined ? Number(longitude) : null,
              fssai_license !== undefined ? fssai_license : null,
              req.user.user_id,
            ]
          );
        } else if (req.user.role === 'ngo' && req.user.ngo) {
          const { organization_name, service_area, address, city, latitude, longitude, beneficiaries_capacity } = req.body;
          await conn.execute(
            `UPDATE NGOs
             SET organization_name = COALESCE(?, organization_name),
                 service_area = COALESCE(?, service_area),
                 address = COALESCE(?, address),
                 city = COALESCE(?, city),
                 latitude = COALESCE(?, latitude),
                 longitude = COALESCE(?, longitude),
                 beneficiaries_capacity = COALESCE(?, beneficiaries_capacity)
             WHERE user_id = ?`,
            [
              organization_name || null,
              service_area || null,
              address || null,
              city || null,
              latitude !== undefined ? Number(latitude) : null,
              longitude !== undefined ? Number(longitude) : null,
              beneficiaries_capacity !== undefined ? Number(beneficiaries_capacity) : null,
              req.user.user_id,
            ]
          );
        } else if (req.user.role === 'volunteer' && req.user.volunteer) {
          const { vehicle_type, vehicle_number, service_area, availability_status, latitude, longitude } = req.body;
          await conn.execute(
            `UPDATE Volunteers
             SET vehicle_type = COALESCE(?, vehicle_type),
                 vehicle_number = COALESCE(?, vehicle_number),
                 service_area = COALESCE(?, service_area),
                 availability_status = COALESCE(?, availability_status),
                 latitude = COALESCE(?, latitude),
                 longitude = COALESCE(?, longitude)
             WHERE user_id = ?`,
            [
              vehicle_type || null,
              vehicle_number !== undefined ? vehicle_number : null,
              service_area || null,
              ['available', 'busy', 'offline'].includes(availability_status) ? availability_status : null,
              latitude !== undefined ? Number(latitude) : null,
              longitude !== undefined ? Number(longitude) : null,
              req.user.user_id,
            ]
          );
        }
      });

      const updatedUser = await loadUserWithRole(req.user.user_id);
      return res.json({ message: 'Profile updated successfully.', user: updatedUser });
    } catch (err) {
      next(err);
    }
  }
);

// PUT /api/auth/password
router.put(
  '/password',
  authenticate,
  [
    body('current_password').notEmpty().withMessage('Current password is required.'),
    body('new_password').isLength({ min: 8 }).withMessage('New password must be at least 8 characters.'),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const { current_password, new_password } = req.body;
      const [rows] = await pool.execute('SELECT password_hash FROM Users WHERE user_id = ?', [
        req.user.user_id,
      ]);
      const match = await bcrypt.compare(current_password, rows[0].password_hash);
      if (!match) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      const nextHash = await bcrypt.hash(new_password, 10);
      await pool.execute(
        'UPDATE Users SET password_hash = ?, token_version = token_version + 1 WHERE user_id = ?',
        [nextHash, req.user.user_id]
      );
      const updatedUser = await loadUserWithRole(req.user.user_id);
      const freshToken = signToken({
        user_id: updatedUser.user_id,
        role: updatedUser.role,
        tv: updatedUser.token_version,
      });
      return res.json({ message: 'Password updated successfully.', token: freshToken });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/auth/volunteers
router.get('/volunteers', authenticate, authorize('donor', 'ngo', 'admin'), async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT v.volunteer_id, u.user_id, u.full_name, u.phone, v.vehicle_type,
              v.vehicle_number, v.service_area, v.availability_status,
              v.total_deliveries_completed, v.latitude, v.longitude
       FROM Volunteers v
       JOIN Users u ON u.user_id = v.user_id
       WHERE u.is_active = 1
       ORDER BY FIELD(v.availability_status, 'available', 'busy', 'offline'), v.total_deliveries_completed DESC`
    );
    return res.json({ volunteers: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
