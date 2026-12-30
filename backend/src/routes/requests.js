const express = require('express');
const { body } = require('express-validator');
const { pool, withTransaction } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { generateQrPayload } = require('../services/qrService');
const { createNotification } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');
const { toMySQLDateTime } = require('../utils/geo');

const router = express.Router();

// POST /api/requests (NGO requests an available donation — FR-REQ-01, BR-07, BR-08)
router.post(
  '/',
  authenticate,
  authorize('ngo'),
  [
    body('donation_id').isInt({ gt: 0 }).withMessage('Valid donation ID is required.'),
    body('requested_meals').optional().isInt({ gt: 0 }).withMessage('Requested quantity must be positive.'),
    body('message').optional().trim().isLength({ max: 400 }),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const ngo = req.user.ngo;
      if (!ngo) return res.status(400).json({ error: 'NGO profile not found.' });

      // SRS BR-07: Only approved/verified NGO accounts may request donations
      if (ngo.verification_status !== 'verified') {
        return res.status(403).json({
          error: 'Your NGO account is awaiting administrator verification before claiming donations.',
        });
      }

      const donationId = Number(req.body.donation_id);
      const message = (req.body.message || '').trim() || null;

      const created = await withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT fd.*, d.user_id AS donor_user_id, d.business_name
           FROM Food_Donations fd
           JOIN Donors d ON d.donor_id = fd.donor_id
           WHERE fd.donation_id = ? FOR UPDATE`,
          [donationId]
        );
        if (rows.length === 0) {
          const e = new Error('Donation not found.');
          e.status = 404;
          throw e;
        }
        const donation = rows[0];

        if (donation.is_hidden) {
          const e = new Error('This donation is currently unavailable.');
          e.status = 404;
          throw e;
        }

        if (new Date(donation.expiry_time) <= new Date() || donation.status === 'expired') {
          await conn.execute("UPDATE Food_Donations SET status = 'expired', qr_revoked = 1 WHERE donation_id = ?", [
            donationId,
          ]);
          const e = new Error('This food donation has expired and cannot be requested.');
          e.status = 400;
          throw e;
        }

        if (!['available', 'requested'].includes(donation.status)) {
          const e = new Error(`This donation is no longer available (current status: ${donation.status}).`);
          e.status = 409;
          throw e;
        }

        const remainingMeals = Math.max(0, Number(donation.estimated_meals) - Number(donation.allocated_meals || 0));
        const requestedMeals = Number(req.body.requested_meals) || remainingMeals;
        if (requestedMeals <= 0 || requestedMeals > remainingMeals) {
          const e = new Error(
            `Requested quantity (${requestedMeals}) exceeds remaining available meals (${remainingMeals}).`
          );
          e.status = 400;
          throw e;
        }

        const [dup] = await conn.execute(
          `SELECT request_id FROM Donation_Requests
           WHERE donation_id = ? AND ngo_id = ? AND status IN ('pending', 'approved')`,
          [donationId, ngo.ngo_id]
        );
        if (dup.length > 0) {
          const e = new Error('You have already submitted an active request for this donation.');
          e.status = 409;
          throw e;
        }

        const [reqResult] = await conn.execute(
          `INSERT INTO Donation_Requests (donation_id, ngo_id, requested_meals, message, status)
           VALUES (?, ?, ?, ?, 'pending')`,
          [donationId, ngo.ngo_id, requestedMeals, message]
        );

        await conn.execute("UPDATE Food_Donations SET status = 'requested' WHERE donation_id = ?", [donationId]);

        await conn.execute(
          `INSERT INTO Delivery_Tracking (donation_id, request_id, updated_by_user_id, status, remarks)
           VALUES (?, ?, ?, 'requested', ?)`,
          [donationId, reqResult.insertId, req.user.user_id, `Requested by ${ngo.organization_name} (${requestedMeals} meals)`]
        );

        await createNotification({
          userId: donation.donor_user_id,
          donationId,
          type: 'request_created',
          titleEn: `New Pickup Request: ${donation.batch_code}`,
          titleTa: `புதிய சேகரிப்பு கோரிக்கை: ${donation.batch_code}`,
          messageEn: `${ngo.organization_name} requested "${donation.food_name}" (${requestedMeals} meals). Review and approve to generate QR.`,
          messageTa: `${ngo.organization_name} "${donation.food_name}" உணவைக் கோரியுள்ளது. QR உருவாக்க அங்கீகரிக்கவும்.`,
          linkPath: '/donor',
          severity: 'info',
          conn,
        });

        return { request_id: reqResult.insertId, donation_id: donationId, requested_meals: requestedMeals, status: 'pending' };
      });

      return res.status(201).json({
        message: 'Donation request submitted successfully.',
        request: created,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/requests (Role-scoped list)
router.get('/', authenticate, async (req, res, next) => {
  try {
    let where = '';
    const params = [];

    if (req.user.role === 'donor') {
      where = 'WHERE fd.donor_id = ?';
      params.push(req.user.donor.donor_id);
    } else if (req.user.role === 'ngo') {
      where = 'WHERE dr.ngo_id = ?';
      params.push(req.user.ngo.ngo_id);
    } else if (req.user.role === 'volunteer') {
      where = 'WHERE dr.assigned_volunteer_id = ?';
      params.push(req.user.volunteer.volunteer_id);
    }

    const [rows] = await pool.execute(
      `SELECT dr.*,
              fd.batch_code, fd.food_name, fd.category, fd.dietary_type,
              fd.quantity, fd.quantity_unit, fd.estimated_meals, fd.allocated_meals, fd.image_url,
              fd.expiry_time, fd.pickup_address, fd.pickup_area, fd.pickup_city,
              fd.pickup_latitude, fd.pickup_longitude, fd.pickup_notes,
              fd.status AS donation_status, fd.qr_code_value, fd.qr_expires_at,
              d.business_name AS donor_name, du.phone AS donor_phone,
              n.organization_name AS ngo_name, n.address AS ngo_address,
              n.latitude AS ngo_latitude, n.longitude AS ngo_longitude, nu.phone AS ngo_phone,
              vu.full_name AS volunteer_name, vu.phone AS volunteer_phone, v.vehicle_type,
              (SELECT COUNT(*) FROM QR_Verifications qv WHERE qv.donation_id = fd.donation_id AND qv.verification_stage = 'pickup') AS pickup_verified,
              (SELECT COUNT(*) FROM QR_Verifications qv WHERE qv.donation_id = fd.donation_id AND qv.verification_stage = 'delivery') AS delivery_verified
       FROM Donation_Requests dr
       JOIN Food_Donations fd ON fd.donation_id = dr.donation_id
       JOIN Donors d ON d.donor_id = fd.donor_id
       JOIN Users du ON du.user_id = d.user_id
       JOIN NGOs n ON n.ngo_id = dr.ngo_id
       JOIN Users nu ON nu.user_id = n.user_id
       LEFT JOIN Volunteers v ON v.volunteer_id = dr.assigned_volunteer_id
       LEFT JOIN Users vu ON vu.user_id = v.user_id
       ${where}
       ORDER BY dr.created_at DESC`,
      params
    );

    const requests = rows.map((r) => {
      // SRS FR-REQ-07: Only disclose exact pickup contact & street address to NGO once approved/completed
      const canSeePickupDetails =
        req.user.role !== 'ngo' || ['approved', 'completed'].includes(r.status);
      const roundCoord = (c) => Math.round(Number(c) * 100) / 100;
      return {
        ...r,
        quantity: Number(r.quantity),
        estimated_meals: Number(r.estimated_meals),
        allocated_meals: Number(r.allocated_meals || 0),
        pickup_address: canSeePickupDetails
          ? r.pickup_address
          : `${r.pickup_area || r.pickup_city}, ${r.pickup_city}`,
        donor_phone: canSeePickupDetails ? r.donor_phone : undefined,
        pickup_notes: canSeePickupDetails ? r.pickup_notes : undefined,
        pickup_latitude: canSeePickupDetails ? Number(r.pickup_latitude) : roundCoord(r.pickup_latitude),
        pickup_longitude: canSeePickupDetails ? Number(r.pickup_longitude) : roundCoord(r.pickup_longitude),
        ngo_latitude: Number(r.ngo_latitude),
        ngo_longitude: Number(r.ngo_longitude),
        pickup_verified: Boolean(r.pickup_verified),
        delivery_verified: Boolean(r.delivery_verified),
      };
    });

    return res.json({ requests });
  } catch (err) {
    next(err);
  }
});

// Shared decision handler for PATCH /:id/respond and PATCH /:id/decision (SRS §17.3)
async function decideRequestHandler(req, res, next) {
  try {
    const requestId = Number(req.params.id);
    const { action, volunteer_id, rejection_reason } = req.body;

    const updated = await withTransaction(async (conn) => {
      const [rows] = await conn.execute(
        `SELECT dr.*, fd.batch_code, fd.food_name, fd.donor_id, fd.expiry_time,
                fd.status AS donation_status, fd.qr_code_value, fd.estimated_meals, fd.allocated_meals,
                d.user_id AS donor_user_id, d.business_name,
                n.user_id AS ngo_user_id, n.organization_name
         FROM Donation_Requests dr
         JOIN Food_Donations fd ON fd.donation_id = dr.donation_id
         JOIN Donors d ON d.donor_id = fd.donor_id
         JOIN NGOs n ON n.ngo_id = dr.ngo_id
         WHERE dr.request_id = ? FOR UPDATE`,
        [requestId]
      );
      if (rows.length === 0) {
        const e = new Error('Request not found.');
        e.status = 404;
        throw e;
      }
      const record = rows[0];

      if (action === 'cancel') {
        if (
          req.user.role !== 'admin' &&
          req.user.ngo?.ngo_id !== record.ngo_id &&
          req.user.donor?.donor_id !== record.donor_id
        ) {
          const e = new Error('Not authorized to cancel this request.');
          e.status = 403;
          throw e;
        }
        if (record.status === 'approved' && !String(rejection_reason || '').trim()) {
          const e = new Error('A reason is required when cancelling an accepted request.');
          e.status = 400;
          throw e;
        }
        await conn.execute(
          "UPDATE Donation_Requests SET status = 'cancelled', rejection_reason = ?, decided_by_user_id = ? WHERE request_id = ?",
          [rejection_reason || 'Withdrawn by requester', req.user.user_id, requestId]
        );
        // FR-REQ-18: Restore availability only if donation remains valid
        if (record.status === 'approved' && new Date(record.expiry_time) > new Date()) {
          const nextAlloc = Math.max(0, Number(record.allocated_meals || 0) - Number(record.requested_meals || 0));
          await conn.execute(
            "UPDATE Food_Donations SET status = 'available', allocated_meals = ?, qr_revoked = 1 WHERE donation_id = ?",
            [nextAlloc, record.donation_id]
          );
        } else if (record.donation_status === 'requested' && new Date(record.expiry_time) > new Date()) {
          await conn.execute("UPDATE Food_Donations SET status = 'available' WHERE donation_id = ?", [
            record.donation_id,
          ]);
        }
        await logAudit({
          actorId: req.user.user_id,
          actorRole: req.user.role,
          action: 'request_cancelled',
          entityType: 'Donation_Requests',
          entityId: requestId,
          reason: rejection_reason || 'Withdrawn before pickup',
          correlationId: req.correlationId,
          conn,
        });
        return { request_id: requestId, status: 'cancelled' };
      }

      if (action === 'assign_volunteer') {
        if (
          req.user.role !== 'admin' &&
          req.user.donor?.donor_id !== record.donor_id &&
          req.user.ngo?.ngo_id !== record.ngo_id
        ) {
          const e = new Error('Not authorized to assign a volunteer.');
          e.status = 403;
          throw e;
        }
        if (record.status !== 'approved') {
          const e = new Error('Volunteers can only be assigned to approved requests.');
          e.status = 400;
          throw e;
        }
        if (!volunteer_id) {
          const e = new Error('volunteer_id is required.');
          e.status = 400;
          throw e;
        }
        const [[vol]] = await conn.execute(
          `SELECT v.volunteer_id, v.user_id, u.full_name FROM Volunteers v JOIN Users u ON u.user_id = v.user_id WHERE v.volunteer_id = ? AND u.is_active = 1`,
          [volunteer_id]
        );
        if (!vol) {
          const e = new Error('Active volunteer not found.');
          e.status = 404;
          throw e;
        }

        await conn.execute('UPDATE Donation_Requests SET assigned_volunteer_id = ? WHERE request_id = ?', [
          volunteer_id,
          requestId,
        ]);
        await conn.execute(
          `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
           VALUES (?, ?, ?, ?, 'volunteer_assigned', ?)`,
          [record.donation_id, requestId, volunteer_id, req.user.user_id, `Assigned volunteer ${vol.full_name}`]
        );
        await createNotification({
          userId: vol.user_id,
          donationId: record.donation_id,
          type: 'volunteer_assigned',
          titleEn: `New Pickup Assigned: ${record.batch_code}`,
          titleTa: `புதிய சேகரிப்பு பணி: ${record.batch_code}`,
          messageEn: `Pick up "${record.food_name}" from ${record.business_name} and deliver to ${record.organization_name}.`,
          messageTa: `${record.business_name}-இல் "${record.food_name}" உணவைப் பெற்று ${record.organization_name}-இடம் வழங்கவும்.`,
          linkPath: '/volunteer',
          severity: 'info',
          conn,
        });
        return { request_id: requestId, status: 'approved', assigned_volunteer_id: volunteer_id };
      }

      if (req.user.role !== 'admin' && req.user.donor?.donor_id !== record.donor_id) {
        const e = new Error('Only the donor or admin can approve or reject requests.');
        e.status = 403;
        throw e;
      }

      if (record.status !== 'pending') {
        const e = new Error(`Cannot ${action} a request that is already ${record.status}.`);
        e.status = 409;
        throw e;
      }

      if (action === 'reject') {
        await conn.execute(
          "UPDATE Donation_Requests SET status = 'rejected', rejection_reason = ?, decided_by_user_id = ? WHERE request_id = ?",
          [rejection_reason || 'Declined by donor', req.user.user_id, requestId]
        );
        const [[remaining]] = await conn.execute(
          `SELECT COUNT(*) AS cnt FROM Donation_Requests WHERE donation_id = ? AND status IN ('pending','approved')`,
          [record.donation_id]
        );
        if (Number(remaining.cnt) === 0 && new Date(record.expiry_time) > new Date()) {
          await conn.execute("UPDATE Food_Donations SET status = 'available' WHERE donation_id = ?", [
            record.donation_id,
          ]);
        }
        await createNotification({
          userId: record.ngo_user_id,
          donationId: record.donation_id,
          type: 'request_rejected',
          titleEn: `Request Declined: ${record.batch_code}`,
          titleTa: `கோரிக்கை நிராகரிக்கப்பட்டது: ${record.batch_code}`,
          messageEn: `${record.business_name} declined your request for "${record.food_name}".`,
          messageTa: `${record.business_name} "${record.food_name}" கோரிக்கையை நிராகரித்தது.`,
          linkPath: '/ngo',
          severity: 'warning',
          conn,
        });
        await logAudit({
          actorId: req.user.user_id,
          actorRole: req.user.role,
          action: 'request_rejected',
          entityType: 'Donation_Requests',
          entityId: requestId,
          reason: rejection_reason || 'Declined by donor',
          correlationId: req.correlationId,
          conn,
        });
        return { request_id: requestId, status: 'rejected' };
      }

      // APPROVE: Re-check expiry & quantity atomically (BR-09, FR-REQ-14/15)
      if (new Date(record.expiry_time) <= new Date() || record.donation_status === 'expired') {
        await conn.execute("UPDATE Food_Donations SET status = 'expired', qr_revoked = 1 WHERE donation_id = ?", [
          record.donation_id,
        ]);
        const e = new Error('Cannot approve: this food donation has expired.');
        e.status = 400;
        throw e;
      }

      const remainingMeals = Math.max(0, Number(record.estimated_meals) - Number(record.allocated_meals || 0));
      const approveMeals = Math.min(Number(record.requested_meals || remainingMeals), Number(record.estimated_meals));
      if (remainingMeals <= 0 || approveMeals > remainingMeals) {
        const e = new Error('Insufficient remaining quantity to approve this request.');
        e.status = 409;
        throw e;
      }

      let assignedVolunteerId = volunteer_id ? Number(volunteer_id) : null;
      let assignedVolunteerUser = null;
      if (assignedVolunteerId) {
        const [[vol]] = await conn.execute(
          `SELECT v.volunteer_id, v.user_id, u.full_name FROM Volunteers v JOIN Users u ON u.user_id = v.user_id WHERE v.volunteer_id = ?`,
          [assignedVolunteerId]
        );
        if (vol) assignedVolunteerUser = vol;
        else assignedVolunteerId = null;
      }

      const { qrCodeValue, tokenHash, signature, qrExpiresAt } = generateQrPayload(
        record.donation_id,
        record.batch_code,
        record.expiry_time
      );

      await conn.execute(
        `UPDATE Donation_Requests
         SET status = 'approved', approved_at = NOW(), assigned_volunteer_id = ?, decided_by_user_id = ?
         WHERE request_id = ?`,
        [assignedVolunteerId, req.user.user_id, requestId]
      );

      const nextAllocated = Number(record.allocated_meals || 0) + approveMeals;
      const isFullyAllocated = nextAllocated >= Number(record.estimated_meals);

      if (isFullyAllocated) {
        const [competing] = await conn.execute(
          `SELECT dr.request_id, n.user_id AS ngo_user_id FROM Donation_Requests dr JOIN NGOs n ON n.ngo_id = dr.ngo_id WHERE dr.donation_id = ? AND dr.request_id != ? AND dr.status = 'pending'`,
          [record.donation_id, requestId]
        );
        if (competing.length > 0) {
          await conn.execute(
            `UPDATE Donation_Requests SET status = 'rejected', rejection_reason = 'Fully allocated to another NGO.', decided_by_user_id = ? WHERE donation_id = ? AND request_id != ? AND status = 'pending'`,
            [req.user.user_id, record.donation_id, requestId]
          );
          for (const c of competing) {
            await createNotification({
              userId: c.ngo_user_id,
              donationId: record.donation_id,
              type: 'request_rejected',
              titleEn: `Donation Assigned: ${record.batch_code}`,
              titleTa: `உணவு ஒதுக்கப்பட்டது: ${record.batch_code}`,
              messageEn: `${record.food_name} was approved for another NGO.`,
              messageTa: `${record.food_name} மற்றொரு NGO-விற்கு ஒதுக்கப்பட்டுள்ளது.`,
              linkPath: '/ngo',
              severity: 'info',
              conn,
            });
          }
        }
      }

      await conn.execute(
        `UPDATE Food_Donations
         SET status = 'approved',
             allocated_meals = allocated_meals + ?,
             qr_code_value = ?,
             qr_token_hash = ?,
             qr_signature = ?,
             qr_expires_at = ?,
             qr_revoked = 0
         WHERE donation_id = ?`,
        [approveMeals, qrCodeValue, tokenHash, signature, toMySQLDateTime(qrExpiresAt), record.donation_id]
      );

      await conn.execute(
        `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
         VALUES (?, ?, ?, ?, 'approved', ?)`,
        [
          record.donation_id,
          requestId,
          assignedVolunteerId,
          req.user.user_id,
          `Approved for ${record.organization_name}. Signed QR generated (expires with batch).`,
        ]
      );

      await logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: 'request_approved_qr_issued',
        entityType: 'Food_Donations',
        entityId: record.batch_code,
        reason: `Allocated ${approveMeals} meals to ${record.organization_name}`,
        correlationId: req.correlationId,
        conn,
      });

      await createNotification({
        userId: record.ngo_user_id,
        donationId: record.donation_id,
        type: 'request_approved',
        titleEn: `Request Approved! QR Ready (${record.batch_code})`,
        titleTa: `கோரிக்கை ஏற்கப்பட்டது! QR தயார் (${record.batch_code})`,
        messageEn: `${record.business_name} approved "${record.food_name}". QR verification code is ready.`,
        messageTa: `${record.business_name} "${record.food_name}" கோரிக்கையை ஏற்றுக்கொண்டது. QR குறியீடு தயாராக உள்ளது.`,
        linkPath: '/ngo',
        severity: 'success',
        conn,
      });

      if (assignedVolunteerUser) {
        await createNotification({
          userId: assignedVolunteerUser.user_id,
          donationId: record.donation_id,
          type: 'volunteer_assigned',
          titleEn: `Pickup Assigned: ${record.batch_code}`,
          titleTa: `சேகரிப்பு பணி ஒதுக்கப்பட்டது: ${record.batch_code}`,
          messageEn: `Pick up "${record.food_name}" from ${record.business_name} and deliver to ${record.organization_name}.`,
          messageTa: `${record.business_name}-இல் "${record.food_name}" உணவைப் பெற்று ${record.organization_name}-இடம் சேர்க்கவும்.`,
          linkPath: '/volunteer',
          severity: 'info',
          conn,
        });
      }

      return {
        request_id: requestId,
        status: 'approved',
        qr_code_value: qrCodeValue,
        assigned_volunteer_id: assignedVolunteerId,
      };
    });

    return res.json({ message: 'Request updated successfully.', request: updated });
  } catch (err) {
    next(err);
  }
}

const decideValidators = [
  body('action').isIn(['approve', 'reject', 'cancel', 'assign_volunteer']).withMessage('Invalid action.'),
  body('volunteer_id').optional({ nullable: true }).isInt({ gt: 0 }),
  body('rejection_reason').optional().trim().isLength({ max: 300 }),
  handleValidation,
];

router.patch('/:id/respond', authenticate, authorize('donor', 'admin', 'ngo'), decideValidators, decideRequestHandler);
router.patch('/:id/decision', authenticate, authorize('donor', 'admin', 'ngo'), decideValidators, decideRequestHandler);

module.exports = router;
