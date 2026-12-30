export const API_BASE = import.meta.env.VITE_API_URL || '';

export function formatCategory(cat, lang = 'en') {
  const map = {
    cooked_meals: { en: 'Cooked Meals', ta: 'சமைத்த உணவு' },
    bakery: { en: 'Bakery & Bread', ta: 'பேக்கரி & ரொட்டி' },
    fresh_produce: { en: 'Fresh Produce', ta: 'புதிய காய்கறி & பழங்கள்' },
    packaged_food: { en: 'Packaged Food', ta: 'பொட்டல உணவு' },
    dairy: { en: 'Dairy Products', ta: 'பால் பொருட்கள்' },
    beverages: { en: 'Beverages', ta: 'பானங்கள்' },
    grains_dry: { en: 'Grains & Dry Ration', ta: 'தானியங்கள்' },
    desserts: { en: 'Sweets & Desserts', ta: 'இனிப்புகள்' },
    other: { en: 'Other Surplus', ta: 'பிற உணவு' },
  };
  return map[cat]?.[lang] || map[cat]?.en || cat;
}

export function formatCountdown(expiryTime, lang = 'en') {
  const diffMs = new Date(expiryTime).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { text: lang === 'ta' ? 'காலாவதியானது' : 'Expired', urgency: 'expired', minutes: 0 };
  }
  const totalMins = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMins / 1440);
  const hrs = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;

  let text;
  if (days > 0) {
    text = lang === 'ta' ? `${days}நா ${hrs}ம` : `${days}d ${hrs}h`;
  } else if (hrs > 0) {
    text = lang === 'ta' ? `${hrs}ம ${mins}நி` : `${hrs}h ${String(mins).padStart(2, '0')}m`;
  } else {
    text = lang === 'ta' ? `${mins} நிமிடம்` : `${mins}m`;
  }

  let urgency = 'fresh';
  if (totalMins <= 60) urgency = 'critical';
  else if (totalMins <= 180) urgency = 'soon';

  return {
    text: lang === 'ta' ? `காலாவதி: ${text}` : `Expires in ${text}`,
    urgency,
    minutes: totalMins,
  };
}

export function toLocalInputDateTime(dateObj) {
  const d = new Date(dateObj.getTime() - dateObj.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export function resolveImageUrl(url) {
  if (!url || typeof url !== 'string') return '/images/image_1.png';
  const trimmed = url.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/images/')) {
    return trimmed;
  }
  if (trimmed.startsWith('/uploads/')) {
    return `${API_BASE}${trimmed}`;
  }
  return '/images/image_1.png';
}
