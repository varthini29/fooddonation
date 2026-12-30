const { pool } = require('../config/db');

/**
 * Records an immutable audit trail event without storing raw secrets/tokens.
 * Failures are swallowed gracefully so audit logging never breaks core flows.
 */
async function logAudit({
  actorId = null,
  actorRole = null,
  action,
  entityType,
  entityId = null,
  reason = null,
  correlationId = null,
  conn = null,
}) {
  try {
    const db = conn || pool;
    await db.execute(
      `INSERT INTO Audit_Logs (actor_id, actor_role, action, entity_type, entity_id, reason, correlation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        actorId,
        actorRole,
        String(action).slice(0, 100),
        String(entityType).slice(0, 60),
        entityId !== null && entityId !== undefined ? String(entityId).slice(0, 60) : null,
        reason ? String(reason).slice(0, 400) : null,
        correlationId ? String(correlationId).slice(0, 64) : null,
      ]
    );
  } catch (err) {
    console.warn('[AuditLog] Failed to record event:', err.message);
  }
}

module.exports = { logAudit };
