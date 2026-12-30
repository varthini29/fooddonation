import React from 'react';
import { useLanguage } from '../context/LanguageContext';

const STYLE_MAP = {
  draft: 'bg-light-surface-container-high text-light-on-surface-variant border border-light-outline-variant',
  available: 'bg-success-soft text-success',
  requested: 'bg-accent-soft text-light-secondary',
  approved: 'bg-success-soft text-light-primary border border-light-primary/25',
  picked_up: 'bg-warning-soft text-warning',
  in_transit: 'bg-accent-soft text-light-secondary',
  delivered: 'bg-success-soft text-success',
  completed: 'bg-success-soft text-success',
  expired: 'bg-light-error-container text-light-on-error-container',
  cancelled: 'bg-light-surface-container text-light-on-surface-variant',
  rejected: 'bg-light-error-container text-light-on-error-container',
  pending: 'bg-warning-soft text-warning',
};

export default function StatusBadge({ status }) {
  const { t } = useLanguage();
  const cls = STYLE_MAP[status] || 'bg-light-surface-container text-light-on-surface-variant';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-label text-label-sm whitespace-nowrap ${cls}`}>
      {t(`status_${status}`, status)}
    </span>
  );
}
