import React, { useEffect, useState } from 'react';
import { formatCountdown } from '../utils/format';
import { useLanguage } from '../context/LanguageContext';

export default function ExpiryBadge({ expiryTime, status }) {
  const { lang } = useLanguage();
  const [info, setInfo] = useState(() => formatCountdown(expiryTime, lang));

  useEffect(() => {
    setInfo(formatCountdown(expiryTime, lang));
    const timer = setInterval(() => {
      setInfo(formatCountdown(expiryTime, lang));
    }, 30000);
    return () => clearInterval(timer);
  }, [expiryTime, lang]);

  if (status === 'delivered') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 font-label text-label-sm text-success">
        <span className="material-symbols-outlined text-[14px]">check_circle</span>
        <span>{lang === 'ta' ? 'வழங்கப்பட்டது' : 'Delivered'}</span>
      </span>
    );
  }

  if (status === 'cancelled') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-light-surface-container px-3 py-1 font-label text-label-sm text-light-on-surface-variant">
        <span>{lang === 'ta' ? 'ரத்து' : 'Cancelled'}</span>
      </span>
    );
  }

  if (status === 'expired' || info.urgency === 'expired') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-light-error-container px-3 py-1 font-label text-label-sm text-light-on-error-container">
        <span className="material-symbols-outlined text-[14px]">block</span>
        <span>{lang === 'ta' ? 'காலாவதியானது' : 'Expired'}</span>
      </span>
    );
  }

  const palette =
    info.urgency === 'critical'
      ? 'bg-light-error-container text-light-on-error-container'
      : info.urgency === 'soon'
      ? 'bg-warning-soft text-warning'
      : 'bg-success-soft text-success';

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-label text-label-sm tabular-nums ${palette}`}>
      <span className="material-symbols-outlined text-[14px]">schedule</span>
      <span>{info.text}</span>
    </span>
  );
}
