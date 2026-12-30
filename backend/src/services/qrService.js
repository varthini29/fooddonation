const crypto = require('crypto');
const QRCode = require('qrcode');
const env = require('../config/env');

function hashQrToken(qrCodeValue) {
  return crypto.createHash('sha256').update(String(qrCodeValue)).digest('hex');
}

function generateQrPayload(donationId, batchCode, expiryTime = null) {
  const nonce = crypto.randomBytes(6).toString('hex').toUpperCase();
  const qrCodeValue = `FOODSHARE:${batchCode}:${donationId}:${nonce}`;
  const signature = crypto
    .createHmac('sha256', env.qrSecret)
    .update(qrCodeValue)
    .digest('hex')
    .slice(0, 32);
  const tokenHash = hashQrToken(qrCodeValue);
  // QR code expires at the donation expiry time (or +6 hours fallback)
  const qrExpiresAt = expiryTime ? new Date(expiryTime) : new Date(Date.now() + 6 * 3600 * 1000);
  return { qrCodeValue, tokenHash, signature, qrExpiresAt };
}

function verifyQrSignature(qrCodeValue, storedSignature) {
  if (!qrCodeValue || !storedSignature) return false;
  const expected = crypto
    .createHmac('sha256', env.qrSecret)
    .update(qrCodeValue)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(storedSignature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function renderQrDataUrl(qrCodeValue) {
  return QRCode.toDataURL(qrCodeValue, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 320,
    color: {
      dark: '#006030',
      light: '#FFFFFF',
    },
  });
}

module.exports = { generateQrPayload, hashQrToken, verifyQrSignature, renderQrDataUrl };
