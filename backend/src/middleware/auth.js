const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { pool } = require('../config/db');
const { logAudit } = require('../services/auditService');

function signToken(payload) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

async function loadUserWithRole(userId) {
  const [rows] = await pool.execute(
    `SELECT u.user_id, u.full_name, u.email, u.phone, u.role, u.account_status, u.language_pref,
            u.avatar_url, u.is_active, u.is_verified, u.token_version, u.created_at,
            d.donor_id, d.business_name, d.donor_type, d.address AS donor_address, d.area_label AS donor_area,
            d.city AS donor_city, d.latitude AS donor_lat, d.longitude AS donor_lng,
            d.fssai_license, d.total_donations_count, d.total_meals_donated,
            n.ngo_id, n.organization_name, n.registration_number, n.service_area AS ngo_service_area,
            n.address AS ngo_address, n.city AS ngo_city, n.latitude AS ngo_lat, n.longitude AS ngo_lng,
            n.beneficiaries_capacity, n.verification_status AS ngo_verification_status, n.total_meals_received,
            v.volunteer_id, v.vehicle_type, v.vehicle_number, v.service_area AS volunteer_service_area,
            v.latitude AS volunteer_lat, v.longitude AS volunteer_lng, v.availability_status,
            v.total_deliveries_completed
     FROM Users u
     LEFT JOIN Donors d ON d.user_id = u.user_id
     LEFT JOIN NGOs n ON n.user_id = u.user_id
     LEFT JOIN Volunteers v ON v.user_id = u.user_id
     WHERE u.user_id = ?`,
    [userId]
  );

  if (!rows.length) return null;
  const r = rows[0];
  const user = {
    user_id: r.user_id,
    full_name: r.full_name,
    email: r.email,
    phone: r.phone,
    role: r.role,
    account_status: r.account_status || (r.is_active ? 'active' : 'suspended'),
    language_pref: r.language_pref,
    avatar_url: r.avatar_url,
    is_active: Boolean(r.is_active),
    is_verified: Boolean(r.is_verified),
    token_version: Number(r.token_version) || 1,
    created_at: r.created_at,
  };

  if (r.role === 'donor' && r.donor_id) {
    user.donor = {
      donor_id: r.donor_id,
      business_name: r.business_name,
      donor_type: r.donor_type,
      address: r.donor_address,
      area_label: r.donor_area || r.donor_city,
      city: r.donor_city,
      latitude: Number(r.donor_lat),
      longitude: Number(r.donor_lng),
      fssai_license: r.fssai_license,
      total_donations_count: r.total_donations_count,
      total_meals_donated: r.total_meals_donated,
    };
  } else if (r.role === 'ngo' && r.ngo_id) {
    user.ngo = {
      ngo_id: r.ngo_id,
      organization_name: r.organization_name,
      registration_number: r.registration_number,
      service_area: r.ngo_service_area,
      address: r.ngo_address,
      city: r.ngo_city,
      latitude: Number(r.ngo_lat),
      longitude: Number(r.ngo_lng),
      beneficiaries_capacity: r.beneficiaries_capacity,
      verification_status: r.ngo_verification_status,
      total_meals_received: r.total_meals_received,
    };
  } else if (r.role === 'volunteer' && r.volunteer_id) {
    user.volunteer = {
      volunteer_id: r.volunteer_id,
      vehicle_type: r.vehicle_type,
      vehicle_number: r.vehicle_number,
      service_area: r.volunteer_service_area,
      latitude: Number(r.volunteer_lat),
      longitude: Number(r.volunteer_lng),
      availability_status: r.availability_status,
      total_deliveries_completed: r.total_deliveries_completed,
    };
  }

  return user;
}

function extractToken(req, allowQuery = false) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  // Only allow query token for EventSource SSE stream (SRS §12.2: avoid tokens in normal API URLs)
  if (allowQuery && req.query && req.query.token) {
    return String(req.query.token).trim();
  }
  return null;
}

function createAuthenticator(allowQuery = false) {
  return async (req, res, next) => {
    try {
      const token = extractToken(req, allowQuery);
      if (!token) {
        return res.status(401).json({ error: 'Authentication required. Please sign in.' });
      }
      const decoded = jwt.verify(token, env.jwtSecret);
      const user = await loadUserWithRole(decoded.user_id);
      if (!user) {
        return res.status(401).json({ error: 'Account not found.' });
      }
      // Token revocation check (NFR-SEC-02: logout / password reset / suspension invalidates old JWTs)
      if (decoded.tv !== undefined && Number(decoded.tv) !== user.token_version) {
        return res.status(401).json({ error: 'Session revoked. Please sign in again.' });
      }
      if (!user.is_active || user.account_status === 'suspended') {
        return res.status(403).json({
          error: 'Account has been suspended. Please contact an administrator.',
        });
      }
      req.user = user;
      next();
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
      return res.status(401).json({ error: 'Invalid authentication token.' });
    }
  };
}

const authenticate = createAuthenticator(false);
const authenticateStream = createAuthenticator(true);

async function optionalAuth(req, res, next) {
  try {
    const token = extractToken(req, false);
    if (!token) return next();
    const decoded = jwt.verify(token, env.jwtSecret);
    const user = await loadUserWithRole(decoded.user_id);
    if (
      user &&
      user.is_active &&
      (decoded.tv === undefined || Number(decoded.tv) === user.token_version)
    ) {
      req.user = user;
    }
  } catch (_) {
    // Ignore invalid tokens for public endpoints
  }
  next();
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!roles.includes(req.user.role)) {
      // SRS §5.5: Log unauthorized role access attempts
      logAudit({
        actorId: req.user.user_id,
        actorRole: req.user.role,
        action: 'unauthorized_role_access',
        entityType: 'endpoint',
        entityId: `${req.method} ${req.originalUrl}`.slice(0, 60),
        reason: `Required role: ${roles.join(' or ')}`,
        correlationId: req.correlationId,
      });
      return res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}.`,
      });
    }
    next();
  };
}

module.exports = {
  signToken,
  loadUserWithRole,
  authenticate,
  authenticateStream,
  optionalAuth,
  authorize,
};
