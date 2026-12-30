const express = require('express');
const { pool } = require('../config/db');
const { authenticate, authenticateStream } = require('../middleware/auth');
const { registerSseClient } = require('../services/notificationService');

const router = express.Router();

// GET /api/notifications/stream (Server-Sent Events for instant alerts)
router.get('/stream', authenticateStream, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, user_id: req.user.user_id })}\n\n`);
  registerSseClient(req.user.user_id, res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch (_) {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
  });
});

// GET /api/notifications/preferences (FR-NOT-09)
router.get('/preferences', authenticate, async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT new_donation_alerts, expiry_reminders, status_updates, email_alerts
       FROM Notification_Preferences WHERE user_id = ?`,
      [req.user.user_id]
    );
    if (rows.length === 0) {
      return res.json({
        preferences: {
          new_donation_alerts: true,
          expiry_reminders: true,
          status_updates: true,
          email_alerts: false,
        },
      });
    }
    const r = rows[0];
    return res.json({
      preferences: {
        new_donation_alerts: Boolean(r.new_donation_alerts),
        expiry_reminders: Boolean(r.expiry_reminders),
        status_updates: Boolean(r.status_updates),
        email_alerts: Boolean(r.email_alerts),
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/notifications/preferences (FR-NOT-09)
router.put('/preferences', authenticate, async (req, res, next) => {
  try {
    const {
      new_donation_alerts = true,
      expiry_reminders = true,
      status_updates = true,
      email_alerts = false,
    } = req.body;
    await pool.execute(
      `INSERT INTO Notification_Preferences (user_id, new_donation_alerts, expiry_reminders, status_updates, email_alerts)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         new_donation_alerts = VALUES(new_donation_alerts),
         expiry_reminders = VALUES(expiry_reminders),
         status_updates = VALUES(status_updates),
         email_alerts = VALUES(email_alerts)`,
      [
        req.user.user_id,
        new_donation_alerts ? 1 : 0,
        expiry_reminders ? 1 : 0,
        status_updates ? 1 : 0,
        email_alerts ? 1 : 0,
      ]
    );
    return res.json({ message: 'Notification preferences saved.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/notifications
router.get('/', authenticate, async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const [notifications] = await pool.execute(
      `SELECT notification_id, user_id, donation_id, type,
              title_en, title_ta, message_en, message_ta, link_path,
              severity, is_read, read_at, created_at
       FROM Notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ${limit}`,
      [req.user.user_id]
    );
    const [[unreadRow]] = await pool.execute(
      `SELECT COUNT(*) AS unread_count FROM Notifications WHERE user_id = ? AND is_read = 0`,
      [req.user.user_id]
    );

    return res.json({
      notifications: notifications.map((n) => ({ ...n, is_read: Boolean(n.is_read) })),
      unread_count: Number(unreadRow.unread_count) || 0,
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', authenticate, async (req, res, next) => {
  try {
    await pool.execute(
      `UPDATE Notifications SET is_read = 1, read_at = COALESCE(read_at, NOW())
       WHERE notification_id = ? AND user_id = ?`,
      [Number(req.params.id), req.user.user_id]
    );
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/read-all
router.patch('/read-all', authenticate, async (req, res, next) => {
  try {
    await pool.execute(
      `UPDATE Notifications SET is_read = 1, read_at = COALESCE(read_at, NOW())
       WHERE user_id = ? AND is_read = 0`,
      [req.user.user_id]
    );
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
