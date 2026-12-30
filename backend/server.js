const express = require('express');
const crypto = require('crypto');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const env = require('./src/config/env');
const { testConnection } = require('./src/config/db');
const { startExpiryMonitor } = require('./src/services/expiryMonitor');
const { uploadDir } = require('./src/middleware/upload');

const authRoutes = require('./src/routes/auth');
const aiRoutes = require('./src/routes/ai');
const donationRoutes = require('./src/routes/donations');
const requestRoutes = require('./src/routes/requests');
const qrRoutes = require('./src/routes/qr');
const notificationRoutes = require('./src/routes/notifications');
const adminRoutes = require('./src/routes/admin');
const statsRoutes = require('./src/routes/stats');

const app = express();

// Correlation / Request ID for support diagnostics (SRS §19.6)
app.use((req, res, next) => {
  req.correlationId = req.headers['x-request-id'] || crypto.randomBytes(8).toString('hex');
  res.setHeader('X-Request-Id', req.correlationId);
  next();
});

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin: [env.clientUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'],
    credentials: true,
  })
);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// General API rate limit
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again shortly.' },
});
app.use('/api/', apiLimiter);

// Strict rate limit for authentication endpoints (NFR-SEC-03)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again in a few minutes.' },
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// Serve uploaded food images
app.use('/uploads', express.static(uploadDir));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await testConnection();
    res.json({
      status: 'ok',
      database: 'connected',
      engine: env.dbClient,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      engine: env.dbClient,
      error: err.message,
    });
  }
});

// Mount API routes
app.use('/api/auth', authRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/donations', donationRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/stats', statsRoutes);

// 404 handler
app.use('/api/*', (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    request_id: req.correlationId,
  });
});

// Centralized error handler with correlation ID (SRS §19.6)
app.use((err, req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded image must be smaller than 8 MB.', request_id: req.correlationId });
  }
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ error: 'Duplicate record detected. Action prevented.', request_id: req.correlationId });
  }
  const status = err.status || 500;
  if (status >= 500) {
    console.error(`[ServerError ${req.correlationId}]`, err.message);
  }
  const safeMessage =
    status >= 500 && env.nodeEnv === 'production'
      ? 'An unexpected server error occurred. Reference the request ID when contacting support.'
      : err.message || 'An unexpected server error occurred.';
  res.status(status).json({
    error: safeMessage,
    request_id: req.correlationId,
  });
});

// Boot server
app.listen(env.port, async () => {
  console.log(`\n🌱 FoodShare API server running at http://localhost:${env.port}`);
  try {
    await testConnection();
    if (env.dbClient === 'mysql') {
      console.log(`✅ MySQL connected (${env.db.database}@${env.db.host}:${env.db.port})`);
    } else {
      console.log(`✅ SQLite connected (${env.sqlitePath})`);
    }
    startExpiryMonitor();
  } catch (err) {
    console.warn(`⚠️  Database connection pending (${env.dbClient}): ${err.message}`);
    console.warn('   Run "npm.cmd run seed" inside backend/ to initialize the schema and demo data.');
  }
});

module.exports = app;
