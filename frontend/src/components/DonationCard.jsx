import React from 'react';
import ExpiryBadge from './ExpiryBadge';
import StatusBadge from './StatusBadge';
import { formatCategory, resolveImageUrl } from '../utils/format';
import { useLanguage } from '../context/LanguageContext';

export default function DonationCard({
  donation,
  onAction,
  actionLabel,
  actionDisabled = false,
  secondaryAction,
  showStatusBadge = false,
}) {
  const { lang, t } = useLanguage();
  const isExpired = donation.status === 'expired' || donation.expiry_info?.is_expired;

  return (
    <article
      className={`flex h-full flex-col justify-between overflow-hidden rounded-xl border bg-light-surface-container-lowest shadow-harvest transition-all ${
        isExpired
          ? 'border-light-error-container opacity-80'
          : 'border-light-outline-variant/60 hover:border-light-primary/60'
      }`}
    >
      <div>
        <div className="relative h-48 w-full overflow-hidden bg-light-surface-container-low">
          <img
            src={resolveImageUrl(donation.image_url)}
            alt={donation.food_name}
            className={`h-full w-full object-cover ${isExpired ? 'grayscale' : ''}`}
            onError={(e) => {
              e.currentTarget.src = '/images/image_1.png';
            }}
          />
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-light-surface-container-lowest/95 px-2.5 py-0.5 font-label text-label-sm text-light-on-surface shadow-sm">
              {formatCategory(donation.category, lang)}
            </span>
            {donation.dietary_type && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-label text-label-sm shadow-sm ${
                  donation.dietary_type === 'non_veg'
                    ? 'bg-light-error-container text-light-on-error-container'
                    : 'bg-success-soft text-success'
                }`}
              >
                {donation.dietary_type === 'veg'
                  ? 'Veg'
                  : donation.dietary_type === 'vegan'
                  ? 'Vegan'
                  : 'Non-Veg'}
              </span>
            )}
          </div>
          {showStatusBadge && (
            <div className="absolute right-3 top-3">
              <StatusBadge status={donation.status} />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <ExpiryBadge expiryTime={donation.expiry_time} status={donation.status} />
            {donation.distance_km !== null && donation.distance_km !== undefined && (
              <span className="font-label text-label-sm tabular-nums text-light-on-surface-variant">
                {Number(donation.distance_km).toFixed(1)} km
              </span>
            )}
          </div>

          <h3 className="font-title text-title-lg text-light-on-surface">{donation.food_name}</h3>

          <p className="line-clamp-2 font-body text-body-md text-light-on-surface-variant">
            {donation.donor_name ? `${donation.donor_name} · ` : ''}
            {donation.quantity} {donation.quantity_unit} (~{donation.estimated_meals}{' '}
            {lang === 'ta' ? 'உணவுகள்' : 'meals'}) · {donation.pickup_address}
          </p>

          {donation.ai_predicted_category && (
            <div className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-light-surface-container-low px-2.5 py-0.5 font-label text-label-sm text-light-primary">
              <span className="material-symbols-outlined text-[13px]">auto_awesome</span>
              <span>
                AI: {formatCategory(donation.ai_predicted_category, lang)}
                {donation.ai_confidence ? ` · ${Math.round(donation.ai_confidence)}%` : ''}
              </span>
            </div>
          )}
        </div>
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-light-outline-variant/40 px-5 pb-5 pt-3">
        <span className="font-mono text-mono-md text-light-primary">
          QR #{donation.batch_code}
        </span>
        <div className="flex items-center gap-2">
          {secondaryAction}
          {onAction && (
            <button
              type="button"
              disabled={actionDisabled || isExpired}
              onClick={() => onAction(donation)}
              className="rounded-full bg-light-primary px-4 py-2 font-label text-label-sm text-light-on-primary transition-colors hover:bg-light-primary-container disabled:cursor-not-allowed disabled:bg-light-surface-container-high disabled:text-light-outline"
            >
              {isExpired ? t('status_expired') : actionLabel || t('btn_claim')}
            </button>
          )}
        </div>
      </footer>
    </article>
  );
}
