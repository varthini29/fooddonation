const express = require('express');
const { body } = require('express-validator');
const { pool, withTransaction } = require('../config/db');
const { authenticate, authorize } = require('../middleware/auth');
const { handleValidation } = require('../middleware/validate');
const { renderQrDataUrl, verifyQrSignature, hashQrToken } = require('../services/qrService');
const { createNotification } = require('../services/notificationService');
const { logAudit } = require('../services/auditService');

const router = express.Router();

// GET /api/qr/:donationId
router.get('/:donationId', authenticate, async (req, res, next) => {
  try {
    const donationId = Number(req.params.donationId);
    const [rows] = await pool.execute(
      `SELECT fd.donation_id, fd.batch_code, fd.food_name, fd.status, fd.expiry_time,
              fd.qr_code_value, fd.qr_expires_at, fd.qr_revoked, fd.donor_id, fd.pickup_address,
              fd.quantity, fd.quantity_unit,
              d.business_name AS donor_name,
              dr.request_id, dr.ngo_id, dr.assigned_volunteer_id,
              n.organization_name AS ngo_name
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       LEFT JOIN Donation_Requests dr ON dr.donation_id = fd.donation_id AND dr.status IN ('approved', 'completed')
       LEFT JOIN NGOs n ON n.ngo_id = dr.ngo_id
       WHERE fd.donation_id = ?
       LIMIT 1`,
      [donationId]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Donation not found.' });
    const row = rows[0];

    const isAdmin = req.user.role === 'admin';
    const isDonorOwner = req.user.role === 'donor' && req.user.donor?.donor_id === row.donor_id;
    const isNgoOwner = req.user.role === 'ngo' && req.user.ngo?.ngo_id === row.ngo_id;
    const isAssignedVol = req.user.role === 'volunteer' && req.user.volunteer?.volunteer_id === row.assigned_volunteer_id;

    if (!isAdmin && !isDonorOwner && !isNgoOwner && !isAssignedVol) {
      await logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: 'qr_unauthorized_view',
        entityType: 'Food_Donations',
        entityId: donationId,
        reason: 'User not authorized to view QR token',
        correlationId: req.correlationId,
      });
      return res.status(403).json({ error: 'You are not authorized to view this QR code.' });
    }

    if (!row.qr_code_value) {
      return res.status(404).json({ error: 'QR code is not yet generated. Approve an NGO request first.' });
    }

    const qrImage = await renderQrDataUrl(row.qr_code_value);
    const [verifications] = await pool.execute(
      `SELECT qv.verification_id, qv.verification_stage, qv.is_manual_override, qv.manual_reason,
              qv.verified_at, qv.notes, u.full_name AS volunteer_name
       FROM QR_Verifications qv
       JOIN Volunteers v ON v.volunteer_id = qv.volunteer_id
       JOIN Users u ON u.user_id = v.user_id
       WHERE qv.donation_id = ?
       ORDER BY qv.verified_at ASC`,
      [donationId]
    );

    return res.json({
      donation: row,
      qr_image_data_url: qrImage,
      verifications,
      is_expired: new Date(row.expiry_time) <= new Date() || (row.qr_expires_at && new Date(row.qr_expires_at) <= new Date()),
      is_revoked: Boolean(row.qr_revoked),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/qr/verify (Volunteer or Admin scans QR; validates token, assignment, expiry, prevents reuse)
router.post(
  '/verify',
  authenticate,
  authorize('volunteer', 'admin'),
  [
    body('qr_code').trim().notEmpty().withMessage('QR code value is required.'),
    body('stage').optional().isIn(['pickup', 'delivery']).withMessage('Stage must be pickup or delivery.'),
    body('is_manual_override').optional().isBoolean(),
    body('manual_reason').optional().trim().isLength({ max: 300 }),
    body('notes').optional().trim().isLength({ max: 300 }),
    handleValidation,
  ],
  async (req, res, next) => {
    const scanned = String(req.body.qr_code || '').trim();
    const isManual = Boolean(req.body.is_manual_override);
    const manualReason = (req.body.manual_reason || '').trim();

    try {
      const { stage, latitude, longitude, notes } = req.body;

      // Require audit reason for manual non-camera verification (FR-QR-12, BR-14)
      if (isManual && !manualReason) {
        return res.status(400).json({
          outcome: 'INVALID',
          error: 'An audit reason is required for manual QR verification.',
        });
      }

      const result = await withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT fd.*, d.user_id AS donor_user_id, d.business_name AS donor_name,
                  dr.request_id, dr.ngo_id, dr.assigned_volunteer_id,
                  n.user_id AS ngo_user_id, n.organization_name AS ngo_name
           FROM Food_Donations fd
           JOIN Donors d ON d.donor_id = fd.donor_id
           LEFT JOIN Donation_Requests dr ON dr.donation_id = fd.donation_id AND dr.status IN ('approved', 'completed')
           LEFT JOIN NGOs n ON n.ngo_id = dr.ngo_id
           WHERE fd.qr_code_value = ? OR fd.batch_code = ?
           LIMIT 1
           FOR UPDATE`,
          [scanned, scanned.replace(/^#/, '').toUpperCase()]
        );

        if (rows.length === 0) {
          await logAudit({
            actorId: req.user.user_id,
            actorRole: req.user.role,
            action: 'qr_scan_invalid',
            entityType: 'QR_Verifications',
            reason: 'Unrecognized QR token or batch code',
            correlationId: req.correlationId,
          });
          const e = new Error('INVALID: No matching approved donation found for this QR code.');
          e.status = 404;
          e.outcome = 'INVALID';
          throw e;
        }

        const donation = rows[0];

        // Check assignment binding (FR-QR-05, BR-12)
        if (
          req.user.role === 'volunteer' &&
          donation.assigned_volunteer_id &&
          req.user.volunteer?.volunteer_id !== donation.assigned_volunteer_id
        ) {
          await logAudit({
            actorId: req.user.user_id,
            actorRole: req.user.role,
            action: 'qr_scan_mismatched_volunteer',
            entityType: 'Food_Donations',
            entityId: donation.batch_code,
            reason: 'Attempted scan by unassigned volunteer',
            correlationId: req.correlationId,
          });
          const e = new Error('MISMATCHED: This donation is assigned to a different volunteer.');
          e.status = 403;
          e.outcome = 'MISMATCHED';
          throw e;
        }

        // Check revoked status (FR-QR-13)
        if (donation.qr_revoked) {
          const e = new Error('REVOKED: This QR token has been revoked and cannot be verified.');
          e.status = 400;
          e.outcome = 'REVOKED';
          throw e;
        }

        // Verify HMAC signature if full QR token scanned
        if (scanned.startsWith('FOODSHARE:') && donation.qr_signature) {
          if (!verifyQrSignature(scanned, donation.qr_signature)) {
            await logAudit({
              actorId: req.user.user_id,
              actorRole: req.user.role,
              action: 'qr_scan_tampered',
              entityType: 'Food_Donations',
              entityId: donation.batch_code,
              reason: 'HMAC signature mismatch',
              correlationId: req.correlationId,
            });
            const e = new Error('INVALID: QR signature check failed. This code may be tampered.');
            e.status = 400;
            e.outcome = 'INVALID';
            throw e;
          }
        }

        // Check expiry (FR-QR-03, FR-QR-13)
        if (
          new Date(donation.expiry_time) <= new Date() ||
          (donation.qr_expires_at && new Date(donation.qr_expires_at) <= new Date()) ||
          donation.status === 'expired'
        ) {
          await conn.execute("UPDATE Food_Donations SET status = 'expired', qr_revoked = 1 WHERE donation_id = ?", [
            donation.donation_id,
          ]);
          await logAudit({
            actorId: req.user.user_id,
            actorRole: req.user.role,
            action: 'qr_scan_expired',
            entityType: 'Food_Donations',
            entityId: donation.batch_code,
            reason: 'Verification blocked: food expired',
            correlationId: req.correlationId,
          });
          const e = new Error('EXPIRED: Verification blocked because this donation has passed its expiry time.');
          e.status = 400;
          e.outcome = 'EXPIRED';
          throw e;
        }

        if (donation.status === 'cancelled') {
          const e = new Error('REVOKED: This donation was cancelled and cannot be verified.');
          e.status = 400;
          e.outcome = 'REVOKED';
          throw e;
        }

        // Prevent verifying unapproved, draft, or available donations via batch code
        if (!['approved', 'picked_up', 'in_transit'].includes(donation.status)) {
          const e = new Error(`INVALID: Donation ${donation.batch_code} is not approved for pickup (status: ${donation.status}).`);
          e.status = 400;
          e.outcome = 'INVALID';
          throw e;
        }

        let volunteerId = req.user.volunteer?.volunteer_id || donation.assigned_volunteer_id;
        if (!volunteerId) {
          const [[anyVol]] = await conn.execute('SELECT volunteer_id FROM Volunteers LIMIT 1');
          volunteerId = anyVol?.volunteer_id;
        }

        const [existingScans] = await conn.execute(
          'SELECT verification_stage, verified_at FROM QR_Verifications WHERE donation_id = ?',
          [donation.donation_id]
        );
        const hasPickup = existingScans.some((s) => s.verification_stage === 'pickup');
        const hasDelivery = existingScans.some((s) => s.verification_stage === 'delivery');

        let targetStage = stage;
        if (!targetStage) {
          if (!hasPickup) targetStage = 'pickup';
          else if (!hasDelivery) targetStage = 'delivery';
          else {
            await logAudit({
              actorId: req.user.user_id,
              actorRole: req.user.role,
              action: 'qr_scan_already_used',
              entityType: 'Food_Donations',
              entityId: donation.batch_code,
              reason: 'Both stages already verified',
              correlationId: req.correlationId,
            });
            const e = new Error('ALREADY USED: Both pickup and delivery have already been verified.');
            e.status = 409;
            e.outcome = 'ALREADY_USED';
            throw e;
          }
        }

        if (targetStage === 'pickup' && hasPickup) {
          await logAudit({
            actorId: req.user.user_id,
            actorRole: req.user.role,
            action: 'qr_scan_duplicate_pickup',
            entityType: 'Food_Donations',
            entityId: donation.batch_code,
            reason: 'Pickup already verified',
            correlationId: req.correlationId,
          });
          const e = new Error(`ALREADY USED: Pickup for ${donation.batch_code} was already verified.`);
          e.status = 409;
          e.outcome = 'ALREADY_USED';
          throw e;
        }
        if (targetStage === 'delivery' && hasDelivery) {
          await logAudit({
            actorId: req.user.user_id,
            actorRole: req.user.role,
            action: 'qr_scan_duplicate_delivery',
            entityType: 'Food_Donations',
            entityId: donation.batch_code,
            reason: 'Delivery already verified',
            correlationId: req.correlationId,
          });
          const e = new Error(`ALREADY USED: Delivery for ${donation.batch_code} was already verified.`);
          e.status = 409;
          e.outcome = 'ALREADY_USED';
          throw e;
        }
        if (targetStage === 'delivery' && !hasPickup) {
          const e = new Error('INVALID: Pickup must be verified before marking delivery.');
          e.status = 400;
          e.outcome = 'INVALID';
          throw e;
        }

        const storedHash = donation.qr_token_hash || hashQrToken(donation.qr_code_value || scanned);
        await conn.execute(
          `INSERT INTO QR_Verifications
            (donation_id, request_id, volunteer_id, qr_code_value, token_hash,
             verification_stage, is_manual_override, manual_reason, scan_latitude, scan_longitude, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            donation.donation_id,
            donation.request_id || null,
            volunteerId,
            donation.qr_code_value || scanned,
            storedHash,
            targetStage,
            isManual ? 1 : 0,
            manualReason || null,
            latitude !== undefined ? Number(latitude) : null,
            longitude !== undefined ? Number(longitude) : null,
            notes || null,
          ]
        );

        const nextDonationStatus = targetStage === 'pickup' ? 'in_transit' : 'delivered';
        await conn.execute(
          `UPDATE Food_Donations
           SET status = ?, qr_revoked = ?
           WHERE donation_id = ?`,
          [nextDonationStatus, targetStage === 'delivery' ? 1 : 0, donation.donation_id]
        );

        if (targetStage === 'delivery') {
          if (donation.request_id) {
            await conn.execute(
              "UPDATE Donation_Requests SET status = 'completed', completed_at = NOW() WHERE request_id = ?",
              [donation.request_id]
            );
          }
          await conn.execute(
            'UPDATE Volunteers SET total_deliveries_completed = total_deliveries_completed + 1 WHERE volunteer_id = ?',
            [volunteerId]
          );
          if (donation.ngo_id) {
            await conn.execute(
              'UPDATE NGOs SET total_meals_received = total_meals_received + ? WHERE ngo_id = ?',
              [Number(donation.estimated_meals) || 0, donation.ngo_id]
            );
          }
        }

        await conn.execute(
          `INSERT INTO Delivery_Tracking
            (donation_id, request_id, volunteer_id, updated_by_user_id, status, location_label, latitude, longitude, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            donation.donation_id,
            donation.request_id || null,
            volunteerId,
            req.user.user_id,
            targetStage === 'pickup' ? 'picked_up' : 'delivered',
            targetStage === 'pickup' ? donation.pickup_address : donation.ngo_name || 'NGO Drop-off',
            latitude !== undefined ? Number(latitude) : null,
            longitude !== undefined ? Number(longitude) : null,
            notes ||
              (isManual
                ? `Manual ${targetStage} verification (${manualReason})`
                : `QR ${targetStage} verified`),
          ]
        );

        await logAudit({
          actorId: req.user.user_id,
          actorRole: req.user.role,
          action: isManual ? `qr_manual_${targetStage}_verified` : `qr_${targetStage}_verified`,
          entityType: 'Food_Donations',
          entityId: donation.batch_code,
          reason: manualReason || 'Standard camera QR scan verified',
          correlationId: req.correlationId,
          conn,
        });

        const notifPayload =
          targetStage === 'pickup'
            ? {
                donationId: donation.donation_id,
                type: 'pickup_verified',
                titleEn: `QR Pickup Verified: ${donation.batch_code}`,
                titleTa: `QR சேகரிப்பு சரிபார்க்கப்பட்டது: ${donation.batch_code}`,
                messageEn: `${req.user.full_name} picked up "${donation.food_name}" and is now in transit.`,
                messageTa: `${req.user.full_name} "${donation.food_name}" உணவைப் பெற்றுக்கொண்டு கொண்டு செல்கிறார்.`,
                severity: 'success',
              }
            : {
                donationId: donation.donation_id,
                type: 'delivery_status',
                titleEn: `Delivered Successfully: ${donation.batch_code}`,
                titleTa: `வெற்றிகரமாக வழங்கப்பட்டது: ${donation.batch_code}`,
                messageEn: `"${donation.food_name}" (~${donation.estimated_meals} meals) delivered to ${donation.ngo_name || 'NGO'}.`,
                messageTa: `"${donation.food_name}" (~${donation.estimated_meals} உணவுகள்) ${donation.ngo_name || 'NGO'}-விடம் வழங்கப்பட்டது.`,
                severity: 'success',
              };

        await createNotification({ ...notifPayload, userId: donation.donor_user_id, linkPath: '/donor', conn });
        if (donation.ngo_user_id) {
          await createNotification({ ...notifPayload, userId: donation.ngo_user_id, linkPath: '/ngo', conn });
        }

        return {
          outcome: 'VERIFIED',
          donation_id: donation.donation_id,
          batch_code: donation.batch_code,
          food_name: donation.food_name,
          quantity: Number(donation.quantity),
          quantity_unit: donation.quantity_unit,
          estimated_meals: Number(donation.estimated_meals),
          donor_name: donation.donor_name,
          ngo_name: donation.ngo_name,
          verification_stage: targetStage,
          new_status: nextDonationStatus,
          is_manual_override: isManual,
          verified_at: new Date().toISOString(),
        };
      });

      return res.json({
        outcome: 'VERIFIED',
        message:
          result.verification_stage === 'pickup'
            ? `VERIFIED: Pickup completed for ${result.batch_code}. Status is now In Transit.`
            : `VERIFIED: Delivery completed for ${result.batch_code}. Handover closed.`,
        verification: result,
      });
    } catch (err) {
      if (err.outcome) {
        return res.status(err.status || 400).json({ outcome: err.outcome, error: err.message });
      }
      next(err);
    }
  }
);

// PATCH /api/qr/status/:donationId
router.patch(
  '/status/:donationId',
  authenticate,
  authorize('volunteer', 'admin'),
  [
    body('status').isIn(['picked_up', 'in_transit', 'delivered', 'issue_reported']).withMessage('Invalid delivery status.'),
    body('remarks').optional().trim().isLength({ max: 300 }),
    handleValidation,
  ],
  async (req, res, next) => {
    try {
      const donationId = Number(req.params.donationId);
      const { status, remarks } = req.body;

      const [[donation]] = await pool.execute(
        `SELECT fd.*, d.user_id AS donor_user_id, dr.request_id, dr.ngo_id, dr.assigned_volunteer_id,
                n.user_id AS ngo_user_id
         FROM Food_Donations fd
         JOIN Donors d ON d.donor_id = fd.donor_id
         LEFT JOIN Donation_Requests dr ON dr.donation_id = fd.donation_id AND dr.status IN ('approved','completed')
         LEFT JOIN NGOs n ON n.ngo_id = dr.ngo_id
         WHERE fd.donation_id = ?`,
        [donationId]
      );
      if (!donation) return res.status(404).json({ error: 'Donation not found.' });

      // Enforce assignment ownership for volunteers (SRS NFR-SEC-06)
      if (req.user.role === 'volunteer') {
        if (!donation.assigned_volunteer_id || req.user.volunteer?.volunteer_id !== donation.assigned_volunteer_id) {
          return res.status(403).json({ error: 'You can only update status for your assigned pickups.' });
        }
        if (status === 'delivered') {
          return res.status(400).json({
            error: 'Use QR Verification Scanner to complete delivery handover safely.',
          });
        }
        if (status === 'picked_up' && donation.status === 'approved') {
          return res.status(400).json({
            error: 'Use QR Verification Scanner to verify pickup before marking picked up.',
          });
        }
      }

      if (status !== 'issue_reported') {
        await pool.execute(
          "UPDATE Food_Donations SET status = ?, qr_revoked = IF(? = 'delivered', 1, qr_revoked) WHERE donation_id = ?",
          [status, status, donationId]
        );
        if (status === 'delivered' && donation.request_id) {
          await pool.execute(
            "UPDATE Donation_Requests SET status = 'completed', completed_at = NOW() WHERE request_id = ?",
            [donation.request_id]
          );
        }
      }

      await pool.execute(
        `INSERT INTO Delivery_Tracking (donation_id, request_id, volunteer_id, updated_by_user_id, status, remarks)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          donationId,
          donation.request_id || null,
          req.user.volunteer?.volunteer_id || null,
          req.user.user_id,
          status,
          remarks || `Status updated to ${status}`,
        ]
      );

      const notif = {
        donationId,
        type: 'delivery_status',
        titleEn: status === 'issue_reported' ? `Issue Reported: ${donation.batch_code}` : `Delivery Update: ${donation.batch_code}`,
        titleTa: status === 'issue_reported' ? `சிக்கல் புகார்: ${donation.batch_code}` : `விநியோக நிலை: ${donation.batch_code}`,
        messageEn: remarks || `Donation ${donation.batch_code} status is now "${status.replace('_', ' ')}".`,
        messageTa: remarks || `${donation.batch_code} நிலை இப்போது "${status.replace('_', ' ')}" என மாற்றப்பட்டுள்ளது.`,
        severity: status === 'issue_reported' ? 'warning' : status === 'delivered' ? 'success' : 'info',
      };
      await createNotification({ ...notif, userId: donation.donor_user_id, linkPath: '/donor' });
      if (donation.ngo_user_id) await createNotification({ ...notif, userId: donation.ngo_user_id, linkPath: '/ngo' });

      return res.json({ message: 'Status updated.', status });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
