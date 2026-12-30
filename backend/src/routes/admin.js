const express = require('express');
const { body } = require('express-validator');
const { pool } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { logAudit } = require('../services/auditService');

const router = express.Router();

router.use(authenticate, authorize('admin'));

function buildDateFilter(from, to, column = 'created_at') {
  const conds = [];
  const params = [];
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    conds.push(`${column} >= ?`);
    params.push(`${from} 00:00:00`);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    conds.push(`${column} <= ?`);
    params.push(`${to} 23:59:59`);
  }
  return { sql: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params };
}

// GET /api/admin/stats (with optional date range — FR-ADM-10)
router.get('/stats', async (req, res, next) => {
  try {
    const df = buildDateFilter(req.query.from, req.query.to, 'created_at');
    const [[totals]] = await pool.execute(
      `SELECT
        (SELECT COUNT(*) FROM Users) AS total_users,
        (SELECT COUNT(*) FROM Donors) AS total_donors,
        (SELECT COUNT(*) FROM NGOs) AS total_ngos,
        (SELECT COUNT(*) FROM NGOs WHERE verification_status = 'verified') AS verified_ngos,
        (SELECT COUNT(*) FROM NGOs WHERE verification_status = 'pending') AS pending_ngos,
        (SELECT COUNT(*) FROM Volunteers) AS total_volunteers,
        (SELECT COUNT(*) FROM Food_Donations ${df.sql}) AS total_donations,
        (SELECT COUNT(*) FROM Food_Donations WHERE status = 'available' AND is_hidden = 0 AND expiry_time > NOW()) AS active_donations,
        (SELECT COUNT(*) FROM Food_Donations WHERE status = 'delivered') AS delivered_donations,
        (SELECT COUNT(*) FROM Food_Donations WHERE status = 'expired') AS expired_donations,
        (SELECT COUNT(*) FROM Donation_Reports WHERE status = 'open') AS open_reports,
        (SELECT COALESCE(SUM(estimated_meals), 0) FROM Food_Donations WHERE status NOT IN ('cancelled','expired','draft')) AS meals_rescued,
        (SELECT COUNT(*) FROM QR_Verifications) AS total_qr_scans`,
      df.params
    );

    const [byCategory] = await pool.execute(
      `SELECT category, COUNT(*) AS count, COALESCE(SUM(estimated_meals), 0) AS meals
       FROM Food_Donations ${df.sql}
       GROUP BY category
       ORDER BY meals DESC`,
      df.params
    );

    const [byStatus] = await pool.execute(
      `SELECT status, COUNT(*) AS count FROM Food_Donations ${df.sql} GROUP BY status`,
      df.params
    );

    const [dailyTrend] = await pool.execute(
      `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day,
              COUNT(*) AS donations,
              COALESCE(SUM(estimated_meals), 0) AS meals
       FROM Food_Donations
       WHERE created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)
       GROUP BY day
       ORDER BY day ASC`
    );

    const [recentActivity] = await pool.execute(
      `SELECT dt.tracking_id, dt.status, dt.remarks, dt.created_at,
              fd.batch_code, fd.food_name,
              u.full_name AS actor_name, u.role AS actor_role
       FROM Delivery_Tracking dt
       JOIN Food_Donations fd ON fd.donation_id = dt.donation_id
       JOIN Users u ON u.user_id = dt.updated_by_user_id
       ORDER BY dt.created_at DESC
       LIMIT 25`
    );

    return res.json({
      totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Number(v) || 0])),
      by_category: byCategory.map((r) => ({ ...r, count: Number(r.count), meals: Number(r.meals) })),
      by_status: byStatus.map((r) => ({ ...r, count: Number(r.count) })),
      daily_trend: dailyTrend.map((r) => ({ ...r, donations: Number(r.donations), meals: Number(r.meals) })),
      recent_activity: recentActivity,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/reports (SRS §17.3 JSON report summary)
router.get('/reports', async (req, res, next) => {
  try {
    const df = buildDateFilter(req.query.from, req.query.to, 'fd.created_at');
    const [rows] = await pool.execute(
      `SELECT fd.batch_code, fd.food_name, fd.category, fd.quantity, fd.quantity_unit,
              fd.estimated_meals, fd.status, fd.pickup_city, fd.pickup_area,
              d.business_name AS donor_name,
              DATE_FORMAT(fd.created_at, '%Y-%m-%d %H:%i') AS created_at
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       ${df.sql}
       ORDER BY fd.created_at DESC`,
      df.params
    );
    return res.json({ count: rows.length, rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users
router.get('/users', async (req, res, next) => {
  try {
    const roleFilter = req.query.role;
    const params = [];
    let where = '';
    if (roleFilter && ['donor', 'ngo', 'volunteer', 'admin'].includes(roleFilter)) {
      where = 'WHERE u.role = ?';
      params.push(roleFilter);
    }

    const [rows] = await pool.execute(
      `SELECT u.user_id, u.full_name, u.email, u.phone, u.role, u.account_status, u.language_pref,
              u.is_active, u.is_verified, u.last_login_at, u.created_at,
              d.business_name, d.total_donations_count, d.total_meals_donated,
              n.ngo_id, n.organization_name, n.registration_number, n.verification_status, n.total_meals_received,
              v.vehicle_type, v.availability_status, v.total_deliveries_completed
       FROM Users u
       LEFT JOIN Donors d ON d.user_id = u.user_id
       LEFT JOIN NGOs n ON n.user_id = u.user_id
       LEFT JOIN Volunteers v ON v.user_id = u.user_id
       ${where}
       ORDER BY u.created_at DESC`,
      params
    );

    return res.json({
      users: rows.map((u) => ({
        ...u,
        is_active: Boolean(u.is_active),
        is_verified: Boolean(u.is_verified),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/users/:id/status (FR-ADM-02/03: mandatory reason for suspend/reject + audit log)
router.patch('/users/:id/status', async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    if (userId === req.user.user_id) {
      return res.status(400).json({ error: 'You cannot suspend your own admin account.' });
    }
    const { is_active, is_verified, ngo_verification_status, reason } = req.body;

    if ((is_active === false || ngo_verification_status === 'rejected') && !String(reason || '').trim()) {
      return res.status(400).json({ error: 'A recorded reason is required to suspend or reject an account.' });
    }

    if (is_active !== undefined) {
      const nextStatus = is_active ? 'active' : 'suspended';
      await pool.execute(
        `UPDATE Users
         SET is_active = ?, account_status = ?, token_version = IF(? = 0, token_version + 1, token_version)
         WHERE user_id = ?`,
        [is_active ? 1 : 0, nextStatus, is_active ? 1 : 0, userId]
      );
    }
    if (is_verified !== undefined) {
      await pool.execute('UPDATE Users SET is_verified = ? WHERE user_id = ?', [is_verified ? 1 : 0, userId]);
    }
    if (ngo_verification_status && ['pending', 'verified', 'rejected'].includes(ngo_verification_status)) {
      await pool.execute('UPDATE NGOs SET verification_status = ? WHERE user_id = ?', [
        ngo_verification_status,
        userId,
      ]);
      if (ngo_verification_status === 'verified') {
        await pool.execute("UPDATE Users SET is_verified = 1, account_status = 'active' WHERE user_id = ?", [userId]);
      } else if (ngo_verification_status === 'rejected') {
        await pool.execute("UPDATE Users SET account_status = 'rejected' WHERE user_id = ?", [userId]);
      }
    }

    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: ngo_verification_status ? `ngo_${ngo_verification_status}` : is_active === false ? 'user_suspended' : 'user_updated',
      entityType: 'Users',
      entityId: userId,
      reason: String(reason || '').trim() || 'Admin status update',
      correlationId: req.correlationId,
    });

    return res.json({ message: 'User status updated and recorded in audit log.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/donations
router.get('/donations', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT fd.*, d.business_name AS donor_name,
              (SELECT n.organization_name FROM Donation_Requests dr JOIN NGOs n ON n.ngo_id = dr.ngo_id WHERE dr.donation_id = fd.donation_id AND dr.status IN ('approved','completed') LIMIT 1) AS ngo_name,
              (SELECT COUNT(*) FROM QR_Verifications qv WHERE qv.donation_id = fd.donation_id) AS qr_scans_count
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       ORDER BY fd.created_at DESC`
    );
    return res.json({
      donations: rows.map((r) => ({
        ...r,
        quantity: Number(r.quantity),
        estimated_meals: Number(r.estimated_meals),
        is_hidden: Boolean(r.is_hidden),
        qr_scans_count: Number(r.qr_scans_count),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/donations/:id/moderate (Hide/unhide listing with reason — FR-ADM-05/06)
router.patch(
  '/donations/:id/moderate',
  [body('is_hidden').isBoolean(), body('reason').trim().isLength({ min: 3, max: 300 }).withMessage('Reason required.'), handleValidation],
  async (req, res, next) => {
    try {
      const donationId = Number(req.params.id);
      const { is_hidden, reason } = req.body;
      const [[don]] = await pool.execute('SELECT batch_code FROM Food_Donations WHERE donation_id = ?', [donationId]);
      if (!don) return res.status(404).json({ error: 'Donation not found.' });

      await pool.execute(
        'UPDATE Food_Donations SET is_hidden = ?, moderation_reason = ? WHERE donation_id = ?',
        [is_hidden ? 1 : 0, reason, donationId]
      );
      await pool.execute(
        `INSERT INTO Delivery_Tracking (donation_id, updated_by_user_id, status, remarks)
         VALUES (?, ?, 'hidden_by_admin', ?)`,
        [donationId, req.user.user_id, `${is_hidden ? 'Hidden' : 'Restored'} by admin: ${reason}`]
      );
      await logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: is_hidden ? 'donation_hidden' : 'donation_restored',
        entityType: 'Food_Donations',
        entityId: don.batch_code,
        reason,
        correlationId: req.correlationId,
      });
      return res.json({ message: 'Moderation decision recorded.' });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/admin/donation-reports (FR-ADM-04 queue)
router.get('/donation-reports', async (req, res, next) => {
  try {
    const [reports] = await pool.execute(
      `SELECT dr.*, fd.batch_code, fd.food_name, fd.status AS donation_status, fd.is_hidden,
              u.full_name AS reporter_name, u.role AS reporter_role
       FROM Donation_Reports dr
       JOIN Food_Donations fd ON fd.donation_id = dr.donation_id
       JOIN Users u ON u.user_id = dr.reporter_user_id
       ORDER BY FIELD(dr.status, 'open', 'action_taken', 'dismissed'), dr.created_at DESC`
    );
    return res.json({ reports });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/donation-reports/:id
router.patch('/donation-reports/:id', async (req, res, next) => {
  try {
    const reportId = Number(req.params.id);
    const { action, resolution_note = '' } = req.body; // action: 'hide_listing' | 'dismiss'
    const [[rep]] = await pool.execute('SELECT * FROM Donation_Reports WHERE report_id = ?', [reportId]);
    if (!rep) return res.status(404).json({ error: 'Report not found.' });

    if (action === 'hide_listing') {
      await pool.execute(
        'UPDATE Food_Donations SET is_hidden = 1, moderation_reason = ? WHERE donation_id = ?',
        [resolution_note || rep.reason, rep.donation_id]
      );
      await pool.execute(
        `UPDATE Donation_Reports SET status = 'action_taken', resolution_note = ?, resolved_by_user_id = ?, resolved_at = NOW() WHERE report_id = ?`,
        [resolution_note || 'Listing hidden by admin', req.user.user_id, reportId]
      );
    } else {
      await pool.execute(
        `UPDATE Donation_Reports SET status = 'dismissed', resolution_note = ?, resolved_by_user_id = ?, resolved_at = NOW() WHERE report_id = ?`,
        [resolution_note || 'Reviewed and dismissed', req.user.user_id, reportId]
      );
    }

    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: action === 'hide_listing' ? 'report_action_taken' : 'report_dismissed',
      entityType: 'Donation_Reports',
      entityId: reportId,
      reason: resolution_note || rep.reason,
      correlationId: req.correlationId,
    });
    return res.json({ message: 'Report resolved.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/audit-logs (Immutable audit viewer — §11 & §13)
router.get('/audit-logs', async (req, res, next) => {
  try {
    const [logs] = await pool.execute(
      `SELECT al.*, u.full_name AS actor_name
       FROM Audit_Logs al
       LEFT JOIN Users u ON u.user_id = al.actor_id
       ORDER BY al.created_at DESC
       LIMIT 100`
    );
    return res.json({ logs });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/categories & PUT/POST (FR-ADM-07)
router.get('/categories', async (req, res, next) => {
  try {
    const [categories] = await pool.execute('SELECT * FROM Food_Categories ORDER BY category_name_en ASC');
    return res.json({ categories: categories.map((c) => ({ ...c, active: Boolean(c.active) })) });
  } catch (err) {
    next(err);
  }
});

router.patch('/categories/:id', async (req, res, next) => {
  try {
    const { active, default_shelf_life_hours } = req.body;
    await pool.execute(
      `UPDATE Food_Categories
       SET active = COALESCE(?, active),
           default_shelf_life_hours = COALESCE(?, default_shelf_life_hours)
       WHERE category_id = ?`,
      [active !== undefined ? (active ? 1 : 0) : null, default_shelf_life_hours || null, Number(req.params.id)]
    );
    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: 'category_updated',
      entityType: 'Food_Categories',
      entityId: req.params.id,
      reason: `active=${active}`,
      correlationId: req.correlationId,
    });
    return res.json({ message: 'Category updated.' });
  } catch (err) {
    next(err);
  }
});

// GET / PUT /api/admin/settings (Expiry reminder intervals — FR-EXP-05, FR-ADM-07/08)
router.get('/settings', async (req, res, next) => {
  try {
    const [settings] = await pool.execute('SELECT * FROM System_Settings ORDER BY setting_key ASC');
    return res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.put('/settings', async (req, res, next) => {
  try {
    const { expiry_warning_minutes, expiry_urgent_minutes } = req.body;
    if (expiry_warning_minutes !== undefined) {
      const val = Math.max(15, Math.min(720, Number(expiry_warning_minutes) || 120));
      await pool.execute(
        `UPDATE System_Settings SET setting_value = ?, updated_by_user_id = ? WHERE setting_key = 'expiry_warning_minutes'`,
        [String(val), req.user.user_id]
      );
    }
    if (expiry_urgent_minutes !== undefined) {
      const val = Math.max(5, Math.min(180, Number(expiry_urgent_minutes) || 30));
      await pool.execute(
        `UPDATE System_Settings SET setting_value = ?, updated_by_user_id = ? WHERE setting_key = 'expiry_urgent_minutes'`,
        [String(val), req.user.user_id]
      );
    }
    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: 'system_settings_updated',
      entityType: 'System_Settings',
      entityId: 'expiry_intervals',
      reason: `warning=${expiry_warning_minutes}, urgent=${expiry_urgent_minutes}`,
      correlationId: req.correlationId,
    });
    return res.json({ message: 'Settings saved and logged.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/reports/export (Date-filtered CSV + audit log — FR-ADM-13, UC-06)
router.get('/reports/export', async (req, res, next) => {
  try {
    const df = buildDateFilter(req.query.from, req.query.to, 'fd.created_at');
    const [rows] = await pool.execute(
      `SELECT fd.batch_code, fd.food_name, fd.category, fd.dietary_type,
              fd.quantity, fd.quantity_unit, fd.estimated_meals, fd.status,
              fd.pickup_area, fd.pickup_city,
              DATE_FORMAT(fd.preparation_time, '%Y-%m-%d %H:%i') AS preparation_time,
              DATE_FORMAT(fd.expiry_time, '%Y-%m-%d %H:%i') AS expiry_time,
              d.business_name AS donor_name,
              COALESCE((SELECT n.organization_name FROM Donation_Requests dr JOIN NGOs n ON n.ngo_id = dr.ngo_id WHERE dr.donation_id = fd.donation_id AND dr.status IN ('approved','completed') LIMIT 1), 'Unassigned') AS ngo_name,
              fd.ai_predicted_category, fd.ai_confidence
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       ${df.sql}
       ORDER BY fd.created_at DESC`,
      df.params
    );

    await logAudit({
      actorId: req.user.user_id,
      actorRole: req.user.role,
      action: 'csv_report_exported',
      entityType: 'Reports',
      reason: `rows=${rows.length}, from=${req.query.from || 'all'}, to=${req.query.to || 'all'}`,
      correlationId: req.correlationId,
    });

    // Data minimization: omits donor phone/exact private street addresses (FR-ADM-12, FR-ADM-14)
    const headers = [
      'Batch Code',
      'Food Name',
      'Category',
      'Dietary',
      'Quantity',
      'Unit',
      'Estimated Meals',
      'Status',
      'Area',
      'City',
      'Prepared At (UTC)',
      'Expires At (UTC)',
      'Donor Organization',
      'NGO Organization',
      'AI Category',
      'AI Confidence %',
    ];

    const escapeCsv = (val) => {
      let s = val === null || val === undefined ? '' : String(val);
      // Prevent CSV / spreadsheet formula injection (OWASP recommendation)
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const csvLines = [
      headers.map(escapeCsv).join(','),
      ...rows.map((r) =>
        [
          r.batch_code,
          r.food_name,
          r.category,
          r.dietary_type,
          r.quantity,
          r.quantity_unit,
          r.estimated_meals,
          r.status,
          r.pickup_area,
          r.pickup_city,
          r.preparation_time,
          r.expiry_time,
          r.donor_name,
          r.ngo_name,
          r.ai_predicted_category,
          r.ai_confidence,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="foodshare-report-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    return res.send('\uFEFF' + csvLines.join('\n'));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
