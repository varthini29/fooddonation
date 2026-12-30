function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function estimateMeals(quantity, unit) {
  const q = Number(quantity) || 0;
  switch (unit) {
    case 'meals':
    case 'boxes':
      return Math.max(1, Math.round(q));
    case 'kg':
      return Math.max(1, Math.round(q * 3));
    case 'packets':
      return Math.max(1, Math.round(q * 2));
    case 'liters':
      return Math.max(1, Math.round(q * 4));
    default:
      return Math.max(1, Math.round(q));
  }
}

function generateBatchCode(donationId) {
  if (donationId) return `FS-${4000 + Number(donationId)}`;
  return `FS-${Math.floor(1000 + Math.random() * 8999)}`;
}

function toMySQLDateTime(input) {
  const d = input ? new Date(input) : new Date();
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function formatExpiryInfo(expiryTime, now = new Date()) {
  const exp = new Date(expiryTime);
  const diffMs = exp.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { is_expired: true, minutes_remaining: 0, urgency: 'expired' };
  }
  const minutes = Math.ceil(diffMs / 60000);
  let urgency = 'fresh';
  if (minutes <= 60) urgency = 'critical';
  else if (minutes <= 180) urgency = 'soon';
  return { is_expired: false, minutes_remaining: minutes, urgency };
}

module.exports = { haversineKm, estimateMeals, generateBatchCode, toMySQLDateTime, formatExpiryInfo };
