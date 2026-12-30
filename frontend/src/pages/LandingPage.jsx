import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import DonationCard from '../components/DonationCard';
import ExpiryBadge from '../components/ExpiryBadge';

export default function LandingPage() {
  const { t } = useLanguage();
  const { user, getDashboardPath } = useAuth();
  const navigate = useNavigate();

  const [stats, setStats] = useState({
    meals_rescued: 14820,
    verified_ngos: 124,
    active_volunteers: 340,
  });
  const [liveDonations, setLiveDonations] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [statsRes, donRes] = await Promise.all([
          api.get('/api/stats/public'),
          api.get('/api/donations?limit=3'),
        ]);
        if (!active) return;
        if (statsRes.data) {
          setStats({
            meals_rescued: statsRes.data.meals_rescued || 0,
            verified_ngos: statsRes.data.verified_ngos || 0,
            active_volunteers: statsRes.data.active_volunteers || 0,
          });
        }
        setLiveDonations(donRes.data.donations || []);
      } catch (_) {
        // Leave graceful empty state if API is offline
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const heroFeatured = liveDonations[0] || null;

  const handleClaim = (donation) => {
    if (!user) {
      navigate('/auth?mode=login&role=ngo');
    } else if (user.role === 'ngo') {
      navigate(`/nearby?claim=${donation.donation_id}`);
    } else {
      navigate(getDashboardPath(user.role));
    }
  };

  return (
    <div>
      {/* Hero Section */}
      <section className="mx-auto max-w-[1280px] px-4 py-10 md:px-6 md:py-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-6">
            <div className="inline-flex w-fit items-center gap-2 rounded-full bg-success-soft px-3.5 py-1.5 text-success">
              <span className="material-symbols-outlined text-[16px]">verified</span>
              <span className="font-label text-label-sm">{t('hero_pill')}</span>
            </div>

            <h1 className="text-balance font-headline text-display-lg-mobile text-light-on-surface md:text-display-lg">
              {t('hero_title')}
            </h1>

            <p className="max-w-prose text-pretty font-body text-body-lg text-light-on-surface-variant">
              {t('hero_sub')}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to={user?.role === 'donor' ? '/donor?new=1' : '/auth?mode=register&role=donor'}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary px-6 py-3.5 font-label text-label-lg text-light-on-primary transition-colors hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[20px]">volunteer_activism</span>
                <span>{t('cta_donate')}</span>
              </Link>
              <Link
                to="/nearby"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-secondary px-6 py-3.5 font-label text-label-lg text-light-on-secondary transition-opacity hover:opacity-95"
              >
                <span className="material-symbols-outlined text-[20px]">location_on</span>
                <span>{t('cta_find')}</span>
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-light-outline-variant/60 pt-5">
              <div className="flex flex-col">
                <span className="font-headline text-headline-md tabular-nums text-light-primary">
                  {stats.meals_rescued.toLocaleString()}+
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  {t('stat_meals')}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-headline-md tabular-nums text-light-primary">
                  {stats.verified_ngos}
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  {t('stat_ngos')}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-headline-md tabular-nums text-light-secondary">
                  {stats.active_volunteers}
                </span>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  {t('stat_volunteers')}
                </span>
              </div>
            </div>
          </div>

          {/* Hero Visual */}
          <div className="relative lg:col-span-6">
            <div className="overflow-hidden rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest shadow-harvest">
              <img
                src="/images/image_1.png"
                alt="Freshly packed surplus meals ready for community distribution"
                className="h-[340px] w-full object-cover md:h-[440px]"
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-light-outline-variant/80 bg-light-surface-container-lowest/95 p-4 shadow-md sm:absolute sm:bottom-6 sm:left-6 sm:right-6 sm:mt-0">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-light-secondary">
                  <span className="material-symbols-outlined text-[20px]">schedule</span>
                </span>
                <div>
                  <p className="font-title text-title-md text-light-on-surface">
                    {heroFeatured
                      ? `${heroFeatured.donor_name} · ${heroFeatured.estimated_meals} Meals`
                      : 'Annapoorna Kitchen · 45 Meals'}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span className="font-body text-body-md text-light-on-surface-variant">
                      {heroFeatured ? heroFeatured.pickup_city : 'T. Nagar, Chennai'}
                    </span>
                    {heroFeatured && (
                      <ExpiryBadge expiryTime={heroFeatured.expiry_time} status={heroFeatured.status} />
                    )}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 font-mono text-label-sm text-success">
                <span className="material-symbols-outlined text-[14px]">qr_code_2</span>
                <span>QR #{heroFeatured?.batch_code || 'FS-4108'}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Live Surplus Food Near You */}
      <section
        id="live-donations"
        className="border-y border-light-outline-variant/50 bg-light-surface-container-low/70 py-12 md:py-16"
      >
        <div className="mx-auto flex max-w-[1280px] flex-col gap-8 px-4 md:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
                {t('live_heading')}
              </h2>
              <p className="font-body text-body-lg text-light-on-surface-variant">
                {t('live_sub')}
              </p>
            </div>
            <Link
              to="/nearby"
              className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-primary hover:underline"
            >
              <span>{t('live_map_link')}</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </Link>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-80 animate-pulse rounded-xl border border-light-outline-variant/40 bg-light-surface-container-lowest"
                />
              ))}
            </div>
          ) : liveDonations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center">
              <p className="font-body text-body-lg text-light-on-surface-variant">
                {t('live_empty')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {liveDonations.map((d) => (
                <DonationCard key={d.donation_id} donation={d} onAction={handleClaim} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Smart Capabilities */}
      <section
        id="smart-features"
        className="mx-auto flex max-w-[1280px] flex-col gap-8 px-4 py-12 md:px-6 md:py-16"
      >
        <div className="flex max-w-2xl flex-col gap-1.5">
          <h2 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
            {t('smart_heading')}
          </h2>
          <p className="font-body text-body-lg text-light-on-surface-variant">
            {t('smart_sub')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="flex flex-col justify-between gap-6 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-8 shadow-harvest">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-success-soft text-success">
                <span className="material-symbols-outlined text-[26px]">photo_camera</span>
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-title text-title-lg text-light-on-surface">
                  {t('ai_card_title')}
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {t('ai_card_desc')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-light-outline-variant/50 bg-light-surface-container-low p-4">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-success">
                  check_circle
                </span>
                <span className="font-body text-body-md text-light-on-surface">
                  {t('ai_card_badge')}
                </span>
              </div>
              <span className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1 font-mono text-mono-md text-light-primary">
                Shelf life ~4h
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-6 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-8 shadow-harvest">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-light-secondary">
                <span className="material-symbols-outlined text-[26px]">qr_code_scanner</span>
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-title text-title-lg text-light-on-surface">
                  {t('qr_card_title')}
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {t('qr_card_desc')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-light-outline-variant/50 bg-light-surface-container-low p-4">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-light-secondary">
                  local_shipping
                </span>
                <span className="font-body text-body-md text-light-on-surface">
                  {t('qr_card_badge')}
                </span>
              </div>
              <span className="rounded-full bg-success-soft px-3 py-1 font-label text-label-sm text-success">
                HMAC Signed
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Role Portals */}
      <section
        id="roles"
        className="border-t border-light-outline-variant/50 bg-light-surface-container-low/70 py-12 md:py-16"
      >
        <div className="mx-auto flex max-w-[1280px] flex-col gap-8 px-4 md:px-6">
          <div className="flex max-w-2xl flex-col gap-1.5">
            <h2 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
              {t('roles_heading')}
            </h2>
            <p className="font-body text-body-lg text-light-on-surface-variant">
              {t('roles_sub')}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                role: 'donor',
                icon: 'storefront',
                iconBg: 'bg-success-soft text-success',
                title: t('role_donor_title'),
                desc: t('role_donor_desc'),
                cta: t('role_donor_cta'),
                accent: 'text-light-primary hover:border-light-primary',
              },
              {
                role: 'ngo',
                icon: 'diversity_1',
                iconBg: 'bg-success-soft text-success',
                title: t('role_ngo_title'),
                desc: t('role_ngo_desc'),
                cta: t('role_ngo_cta'),
                accent: 'text-light-primary hover:border-light-primary',
              },
              {
                role: 'volunteer',
                icon: 'local_shipping',
                iconBg: 'bg-accent-soft text-light-secondary',
                title: t('role_vol_title'),
                desc: t('role_vol_desc'),
                cta: t('role_vol_cta'),
                accent: 'text-light-secondary hover:border-light-secondary',
              },
              {
                role: 'admin',
                icon: 'monitoring',
                iconBg: 'bg-light-surface-container text-light-on-surface',
                title: t('role_admin_title'),
                desc: t('role_admin_desc'),
                cta: t('role_admin_cta'),
                accent: 'text-light-primary hover:border-light-primary',
              },
            ].map((item) => (
              <Link
                key={item.role}
                to={
                  user?.role === item.role
                    ? getDashboardPath(item.role)
                    : `/auth?mode=login&role=${item.role}`
                }
                className={`flex h-full flex-col justify-between gap-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 transition-colors ${item.accent}`}
              >
                <div className="flex flex-col gap-2.5">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-lg ${item.iconBg}`}>
                    <span className="material-symbols-outlined text-[24px]">{item.icon}</span>
                  </span>
                  <h3 className="font-title text-title-lg text-light-on-surface">{item.title}</h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    {item.desc}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-label text-label-lg">
                  <span>{item.cta}</span>
                  <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
