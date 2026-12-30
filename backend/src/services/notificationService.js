const { pool } = require('../config/db');

// In-memory SSE clients keyed by user_id -> Set<res>
const clients = new Map();

function registerSseClient(userId, res) {
  const key = Number(userId);
  if (!clients.has(key)) clients.set(key, new Set());
  clients.get(key).add(res);

  res.on('close', () => {
    const set = clients.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) clients.delete(key);
    }
  });
}

function pushEventToUser(userId, eventName, data) {
  const set = clients.get(Number(userId));
  if (!set || set.size === 0) return;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch (_) {
      set.delete(res);
    }
  }
}

function defaultLinkForType(type, role) {
  if (role === 'admin') return '/admin';
  if (role === 'volunteer') return '/volunteer';
  if (type === 'new_donation') return '/nearby';
  if (role === 'ngo') return '/ngo';
  return '/donor';
}

async function createNotification({
  userId,
  donationId = null,
  type = 'system',
  titleEn,
  titleTa,
  messageEn,
  messageTa,
  linkPath = null,
  severity = 'info',
  conn = null,
}) {
  const db = conn || pool;
  try {
    // Check user notification preferences for non-critical events (FR-NOT-09)
    const isCritical = ['request_approved', 'request_rejected', 'volunteer_assigned', 'donation_expired', 'moderation'].includes(type);
    if (!isCritical) {
      const [prefRows] = await db.execute(
        `SELECT new_donation_alerts, expiry_reminders, status_updates FROM Notification_Preferences WHERE user_id = ?`,
        [userId]
      );
      if (prefRows.length > 0) {
        const p = prefRows[0];
        if (type === 'new_donation' && !p.new_donation_alerts) return null;
        if ((type === 'expiry_warning' || type === 'expiry_urgent') && !p.expiry_reminders) return null;
        if ((type === 'pickup_verified' || type === 'delivery_status') && !p.status_updates) return null;
      }
    }

    const [result] = await db.execute(
      `INSERT INTO Notifications
        (user_id, donation_id, type, title_en, title_ta, message_en, message_ta, link_path, severity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, donationId, type, titleEn, titleTa, messageEn, messageTa, linkPath, severity]
    );

    const notification = {
      notification_id: result.insertId,
      user_id: Number(userId),
      donation_id: donationId,
      type,
      title_en: titleEn,
      title_ta: titleTa,
      message_en: messageEn,
      message_ta: messageTa,
      link_path: linkPath,
      severity,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    pushEventToUser(userId, 'notification', notification);
    return notification;
  } catch (err) {
    // FR-NOT-06: Failure of notification delivery must never roll back a core donation transaction
    console.warn('[Notification] Failed gracefully:', err.message);
    return null;
  }
}

async function notifyRole(role, payload, conn = null) {
  const db = conn || pool;
  try {
    const [users] = await db.execute(
      `SELECT user_id FROM Users WHERE role = ? AND is_active = 1`,
      [role]
    );
    const created = [];
    for (const u of users) {
      const n = await createNotification({
        ...payload,
        linkPath: payload.linkPath || defaultLinkForType(payload.type, role),
        userId: u.user_id,
        conn,
      });
      if (n) created.push(n);
    }
    return created;
  } catch (err) {
    console.warn('[Notification] notifyRole failed gracefully:', err.message);
    return [];
  }
}

async function notifyUsers(userIds, payload, conn = null) {
  const uniqueIds = [...new Set(userIds.filter(Boolean).map(Number))];
  const created = [];
  for (const uid of uniqueIds) {
    const n = await createNotification({ ...payload, userId: uid, conn });
    if (n) created.push(n);
  }
  return created;
}

module.exports = {
  registerSseClient,
  pushEventToUser,
  createNotification,
  notifyRole,
  notifyUsers,
};
