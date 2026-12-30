import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';

export default function Footer() {
  const { lang, t } = useLanguage();
  const [showPrivacy, setShowPrivacy] = useState(false);

  return (
    <>
      <footer className="border-t border-light-outline-variant/60 bg-light-surface-container-lowest py-8">
        <div className="mx-auto flex max-w-[1280px] flex-col items-center justify-between gap-4 px-4 sm:flex-row md:px-6">
          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-light-primary text-light-on-primary">
              <span className="material-symbols-outlined text-[18px]">eco</span>
            </span>
            <span className="font-headline text-title-lg text-light-on-surface">{t('brand')}</span>
            <span className="font-body text-body-md text-light-on-surface-variant">
              · {t('tagline')}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setShowPrivacy(true)}
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              {lang === 'ta'
                ? 'தனியுரிமை & உணவுப் பாதுகாப்பு அறிவிப்பு'
                : 'Privacy & Food Responsibility Notice'}
            </button>
            <p className="font-label text-label-sm text-light-on-surface-variant">
              {t('footer_note')}
            </p>
          </div>
        </div>
      </footer>

      {showPrivacy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="animate-enter max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-light-outline-variant/60 pb-3">
              <h2 className="font-title text-title-lg text-light-on-surface">
                {lang === 'ta'
                  ? 'தனியுரிமை & உணவுப் பாதுகாப்பு அறிவிப்பு'
                  : 'Privacy & Food Responsibility Notice'}
              </h2>
              <button
                type="button"
                onClick={() => setShowPrivacy(false)}
                className="rounded-full p-1 text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="space-y-3 font-body text-body-md text-light-on-surface-variant">
              <p>
                <strong className="text-light-on-surface">Food Responsibility (SRS §14.5):</strong>{' '}
                FoodShare coordinates surplus-food information and pickup workflows. It does{' '}
                <strong>not</strong> manufacture, inspect, transport, or certify food safety. AI
                food recognition and expiry reminders are advisory coordination aids only; donors
                and NGOs remain responsible for safe handling and suitability decisions.
              </p>
              <p>
                <strong className="text-light-on-surface">Data Minimization & Privacy (SRS §16.5):</strong>{' '}
                We collect only account, organization, and donation details needed for redistribution.
                Exact street addresses and contact phone numbers are masked from public views and
                disclosed only to authorized approved NGOs, assigned volunteers, and admins.
              </p>
              <p>
                <strong className="text-light-on-surface">AI Image Handling (FR-AI-08):</strong>{' '}
                Uploaded food images are used solely to assist category selection and display on your
                listing—never to train external models without explicit consent.
              </p>
              <p>
                <strong className="text-light-on-surface">Location & Camera Consent:</strong>{' '}
                GPS location and camera QR access are requested only after your explicit action, with
                manual search and manual code-entry fallbacks always available.
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPrivacy(false)}
                className="foodshare-btn-primary"
              >
                {t('btn_close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
