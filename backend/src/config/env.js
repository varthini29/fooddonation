const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const dbClient = (process.env.DB_CLIENT || 'sqlite').toLowerCase();
const rawSqlitePath = process.env.SQLITE_PATH || './data/foodshare.sqlite';
const sqlitePath = path.isAbsolute(rawSqlitePath)
  ? rawSqlitePath
  : path.resolve(__dirname, '../..', rawSqlitePath);

module.exports = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  dbClient,
  sqlitePath,
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'foodshare_db',
  },
  jwtSecret: process.env.JWT_SECRET || 'foodshare_dev_jwt_secret_2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  qrSecret: process.env.QR_HMAC_SECRET || 'foodshare_dev_qr_hmac_secret_2026',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  ai: {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    clarifaiApiKey: process.env.CLARIFAI_API_KEY || '',
  },
};
