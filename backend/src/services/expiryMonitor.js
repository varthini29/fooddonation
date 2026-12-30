const cron = require('node-cron');
const { pool } = require('../config/db');
const { createNotification, notifyRole } = require('./notificationService');
const { logAudit } = require('./auditService');

async function getThresholdMinutes() {
  try {
    const [rows] = await pool.execute(
      `SELECT setting_key, setting_value FROM System_Settings
       WHERE setting_key IN ('expiry_warning_minutes', 'expiry_urgent_minutes')`
    );
    const map = Object.fromEntries(rows.map((r) => [r.setting_key, Number(r.setting_value)]));
    return {
      warningMins: Number.isFinite(map.expiry_warning_minutes) && map.expiry_warning_minutes > 0 ? map.expiry_warning_minutes : 120,
      urgentMins: Number.isFinite(map.expiry_urgent_minutes) && map.expiry_urgent_minutes > 0 ? map.expiry_urgent_minutes : 30,
    };
  } catch (_) {
    return { warningMins: 120, urgentMins: 30 };
  }
}

async function runExpirySweep() {
  try {
    const { warningMins, urgentMins } = await getThresholdMinutes();

    // 1. Mark expired donations as unavailable & revoke unused QR tokens (FR-EXP-03, FR-EXP-04 idempotent)
    const [expiredRows] = await pool.execute(
      `SELECT fd.donation_id, fd.batch_code, fd.food_name, fd.donor_id,
              d.user_id AS donor_user_id, fd.expiry_alert_expired_sent
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       WHERE fd.expiry_time <= NOW()
         AND fd.status IN ('available', 'requested', 'approved')`
    );

    for (const row of expiredRows) {
      const [updateRes] = await pool.execute(
        `UPDATE Food_Donations
         SET status = 'expired', qr_revoked = 1, expiry_alert_expired_sent = 1
         WHERE donation_id = ? AND status IN ('available', 'requested', 'approved')`,
        [row.donation_id]
      );
      if (updateRes.affectedRows === 0) continue; // Idempotent guard

      const [reqs] = await pool.execute(
        `SELECT dr.request_id, dr.ngo_id, n.user_id AS ngo_user_id,
                dr.assigned_volunteer_id, v.user_id AS volunteer_user_id
         FROM Donation_Requests dr
         JOIN NGOs n ON n.ngo_id = dr.ngo_id
         LEFT JOIN Volunteers v ON v.volunteer_id = dr.assigned_volunteer_id
         WHERE dr.donation_id = ? AND dr.status IN ('pending', 'approved')`,
        [row.donation_id]
      );

      await pool.execute(
        `UPDATE Donation_Requests
         SET status = 'cancelled', rejection_reason = 'Automatically cancelled: food expired.'
         WHERE donation_id = ? AND status IN ('pending', 'approved')`,
        [row.donation_id]
      );

      await pool.execute(
        `INSERT INTO Delivery_Tracking (donation_id, updated_by_user_id, status, remarks)
         VALUES (?, ?, 'expired', 'Automatically marked expired by FoodShare Expiry Monitor')`,
        [row.donation_id, row.donor_user_id]
      );

      await logAudit({
        actorRole: 'system',
        action: 'donation_auto_expired',
        entityType: 'Food_Donations',
        entityId: row.batch_code,
        reason: 'Passed declared expiry deadline',
      });

      const alert = {
        donationId: row.donation_id,
        type: 'donation_expired',
        titleEn: `Expired: ${row.food_name} (${row.batch_code})`,
        titleTa: `காலாவதியானது: ${row.food_name} (${row.batch_code})`,
        messageEn: `Donation ${row.batch_code} has passed its expiry deadline and is hidden from available listings. Note: expiry reminders are coordination aids, not safety certification.`,
        messageTa: `உணவுப் பாதுகாப்பை உறுதிசெய்ய ${row.batch_code} காலாவதியானதாகக் குறிக்கப்பட்டு நிறுத்தப்பட்டுள்ளது.`,
        severity: 'error',
      };

      await createNotification({ ...alert, userId: row.donor_user_id, linkPath: '/donor' });
      for (const req of reqs) {
        if (req.ngo_user_id) {
          await createNotification({ ...alert, userId: req.ngo_user_id, linkPath: '/ngo' });
        }
        if (req.volunteer_user_id) {
          await createNotification({ ...alert, userId: req.volunteer_user_id, linkPath: '/volunteer' });
        }
      }
    }

    // 2. Urgent expiry alerts (configurable, default 30 min)
    const [urgentRows] = await pool.execute(
      `SELECT fd.donation_id, fd.batch_code, fd.food_name,
              TIMESTAMPDIFF(MINUTE, NOW(), fd.expiry_time) AS mins_left,
              d.user_id AS donor_user_id
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       WHERE fd.expiry_time > NOW()
         AND fd.expiry_time <= DATE_ADD(NOW(), INTERVAL ? MINUTE)
         AND fd.status IN ('available', 'requested', 'approved')
         AND fd.expiry_alert_30m_sent = 0`,
      [urgentMins]
    );

    for (const row of urgentRows) {
      await pool.execute(
        `UPDATE Food_Donations SET expiry_alert_30m_sent = 1, expiry_alert_2h_sent = 1 WHERE donation_id = ?`,
        [row.donation_id]
      );

      const payload = {
        donationId: row.donation_id,
        type: 'expiry_urgent',
        titleEn: `Urgent Expiry: ${row.food_name}`,
        titleTa: `அவசர காலாவதி எச்சரிக்கை: ${row.food_name}`,
        messageEn: `${row.batch_code} expires in ${Math.max(1, row.mins_left)} minutes! Prioritize immediate pickup.`,
        messageTa: `${row.batch_code} இன்னும் ${Math.max(1, row.mins_left)} நிமிடங்களில் காலாவதியாகும்! உடனே சேகரிக்கவும்.`,
        severity: 'warning',
      };

      await createNotification({ ...payload, userId: row.donor_user_id, linkPath: '/donor' });
      await notifyRole('ngo', { ...payload, linkPath: '/nearby' });
    }

    // 3. Configurable advance expiry warning (default 120 min)
    const [warningRows] = await pool.execute(
      `SELECT fd.donation_id, fd.batch_code, fd.food_name,
              TIMESTAMPDIFF(MINUTE, NOW(), fd.expiry_time) AS mins_left,
              d.user_id AS donor_user_id
       FROM Food_Donations fd
       JOIN Donors d ON d.donor_id = fd.donor_id
       WHERE fd.expiry_time > DATE_ADD(NOW(), INTERVAL ? MINUTE)
         AND fd.expiry_time <= DATE_ADD(NOW(), INTERVAL ? MINUTE)
         AND fd.status IN ('available', 'requested')
         AND fd.expiry_alert_2h_sent = 0`,
      [urgentMins, warningMins]
    );

    for (const row of warningRows) {
      await pool.execute(
        `UPDATE Food_Donations SET expiry_alert_2h_sent = 1 WHERE donation_id = ?`,
        [row.donation_id]
      );

      const hrs = Math.floor(row.mins_left / 60);
      const mins = row.mins_left % 60;
      const timeText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

      const payload = {
        donationId: row.donation_id,
        type: 'expiry_warning',
        titleEn: `Food Expiry Alert (${timeText})`,
        titleTa: `உணவு காலாவதி எச்சரிக்கை (${timeText})`,
        messageEn: `${row.food_name} (${row.batch_code}) expires in ${timeText}.`,
        messageTa: `${row.food_name} (${row.batch_code}) இன்னும் ${timeText}-ல் காலாவதியாகும்.`,
        severity: 'warning',
      };

      await createNotification({ ...payload, userId: row.donor_user_id, linkPath: '/donor' });
      await notifyRole('ngo', { ...payload, linkPath: '/nearby' });
    }
  } catch (err) {
    console.error('[ExpiryMonitor] Sweep error:', err.message);
  }
}

let scheduledTask = null;

function startExpiryMonitor() {
  if (scheduledTask) return;
  setTimeout(runExpirySweep, 5000);
  scheduledTask = cron.schedule('* * * * *', runExpirySweep);
  console.log('[ExpiryMonitor] Active — checking configurable expiry thresholds every minute.');
}

module.exports = { startExpiryMonitor, runExpirySweep, getThresholdMinutes };
