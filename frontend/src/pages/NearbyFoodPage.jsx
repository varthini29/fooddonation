import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import { formatCategory } from '../utils/format';
import FoodMap from '../components/FoodMap';
import DonationCard from '../components/DonationCard';

const CATEGORIES = [
  'all',
  'cooked_meals',
  'bakery',
  'fresh_produce',
  'packaged_food',
  'dairy',
  'beverages',
  'grains_dry',
  'desserts',
];

export default function NearbyFoodPage() {
  const { user, getDashboardPath } = useAuth();
  const { lang, t } = useLanguage();
  const { pushToast } = useNotifications();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [donations, setDonations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [includeExpired, setIncludeExpired] = useState(false);
  const [radiusKm, setRadiusKm] = useState(25);
  const [userLocation, setUserLocation] = useState({ lat: 13.0524, lng: 80.2508 });
  const [mapCenter, setMapCenter] = useState([13.0524, 80.2508]);

  // Claim Modal state
  const [claimTarget, setClaimTarget] = useState(null);
  const [claimMessage, setClaimMessage] = useState('');
  const [claimMeals, setClaimMeals] = useState(1);
  const [claiming, setClaiming] = useState(false);

  const fetchNearby = async (loc = userLocation) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        include_expired: String(includeExpired),
        lat: String(loc.lat),
        lng: String(loc.lng),
        radius_km: String(radiusKm),
      });
      if (category !== 'all') qs.set('category', category);
      if (search.trim()) qs.set('search', search.trim());
      const { data } = await api.get(`/api/donations?${qs.toString()}`);
      setDonations(data.donations || []);
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNearby();
  }, [category, includeExpired, radiusKm]);

  useEffect(() => {
    const claimId = Number(params.get('claim'));
    if (claimId && donations.length > 0) {
      const match = donations.find((d) => d.donation_id === claimId);
      if (match) setClaimTarget(match);
    }
  }, [params, donations]);

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      pushToast({ title: 'Geolocation unavailable', message: 'Browser does not support GPS.', severity: 'warning' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLocation(next);
        setMapCenter([next.lat, next.lng]);
        fetchNearby(next);
      },
      () => {
        pushToast({
          title: 'Location permission denied',
          message: 'Using default Chennai center.',
          severity: 'warning',
        });
      }
    );
  };

  const openClaim = (donation) => {
    if (!user) {
      navigate('/auth?mode=login&role=ngo');
      return;
    }
    if (user.role !== 'ngo') {
      pushToast({
        title: 'NGO Role Required',
        message: 'Only verified NGO accounts can claim food donations.',
        severity: 'warning',
      });
      return;
    }
    setClaimTarget(donation);
    setClaimMeals(Number(donation.remaining_meals || donation.estimated_meals || 1));
    setClaimMessage('');
  };

  const submitClaim = async (e) => {
    e.preventDefault();
    if (!claimTarget) return;
    setClaiming(true);
    try {
      await api.post('/api/requests', {
        donation_id: claimTarget.donation_id,
        requested_meals: Math.max(1, Number(claimMeals) || claimTarget.estimated_meals),
        message: claimMessage.trim(),
      });
      pushToast({
        title: lang === 'ta' ? 'கோரிக்கை அனுப்பப்பட்டது!' : 'Pickup Request Sent!',
        message: `${claimTarget.food_name} requested from ${claimTarget.donor_name}.`,
        severity: 'success',
      });
      setClaimTarget(null);
      fetchNearby();
    } catch (err) {
      pushToast({ title: 'Request Failed', message: err.userMessage, severity: 'error' });
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-6 md:py-10">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
            {t('map_title')}
          </h1>
          <p className="mt-1 font-body text-body-lg text-light-on-surface-variant">
            {t('map_sub')}
          </p>
        </div>
        <button type="button" onClick={handleUseLocation} className="foodshare-btn-outline self-start">
          <span className="material-symbols-outlined text-[18px]">my_location</span>
          <span>{t('map_use_location')}</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="mt-6 grid grid-cols-1 gap-3 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-4 shadow-sm md:grid-cols-12 md:items-center">
        <div className="relative md:col-span-4">
          <span className="material-symbols-outlined pointer-events-none absolute left-3 top-2.5 text-[20px] text-light-outline">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchNearby()}
            placeholder={t('map_search_placeholder')}
            className="foodshare-input !pl-10"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="foodshare-input"
          >
            <option value="all">{t('map_all_categories')}</option>
            {CATEGORIES.filter((c) => c !== 'all').map((c) => (
              <option key={c} value={c}>
                {formatCategory(c, lang)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 md:col-span-3">
          <span className="whitespace-nowrap font-label text-label-sm text-light-on-surface-variant">
            {t('map_radius')}: <strong className="tabular-nums text-light-primary">{radiusKm} km</strong>
          </span>
          <input
            type="range"
            min="2"
            max="50"
            value={radiusKm}
            onChange={(e) => setRadiusKm(Number(e.target.value))}
            className="w-full accent-[#006030]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
          <label className="inline-flex cursor-pointer items-center gap-2 font-label text-label-sm text-light-on-surface-variant">
            <input
              type="checkbox"
              checked={includeExpired}
              onChange={(e) => setIncludeExpired(e.target.checked)}
              className="rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
            />
            <span>{t('map_show_expired')}</span>
          </label>
          <button
            type="button"
            onClick={() => fetchNearby()}
            className="rounded-full bg-light-primary px-3.5 py-2 font-label text-label-sm text-white"
          >
            Go
          </button>
        </div>
      </div>

      {/* Map */}
      <div className="mt-6">
        <FoodMap
          donations={donations}
          center={mapCenter}
          userLocation={userLocation}
          height="420px"
          onSelectDonation={openClaim}
        />
        <div className="mt-2.5 flex flex-wrap gap-4 font-label text-label-sm text-light-on-surface-variant">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#006030]" /> Fresh (&gt;3h)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#EA6B19]" /> Expiring soon (1–3h)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#B45309]" /> Urgent (&lt;1h)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#BA1A1A]" /> Expired (Unavailable)
          </span>
        </div>
      </div>

      {/* Listing Grid */}
      <div className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-title text-title-lg text-light-on-surface">
            {donations.length} {lang === 'ta' ? 'உணவு தானங்கள் கண்டறியப்பட்டன' : 'Donations Found'}
          </h2>
          {user && (
            <button
              type="button"
              onClick={() => navigate(getDashboardPath(user.role))}
              className="font-label text-label-sm text-light-primary hover:underline"
            >
              {t('nav_dashboard')} →
            </button>
          )}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-xl bg-light-surface-container-low" />
            ))}
          </div>
        ) : donations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center">
            <p className="font-body text-body-lg text-light-on-surface-variant">
              {t('map_no_results')}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {donations.map((d) => (
              <DonationCard
                key={d.donation_id}
                donation={d}
                showStatusBadge
                onAction={openClaim}
                actionLabel={d.status === 'approved' ? t('status_approved') : t('btn_claim')}
                actionDisabled={d.status === 'approved' || d.status === 'in_transit' || d.status === 'delivered'}
                secondaryAction={
                  user ? (
                    <button
                      type="button"
                      title="Report listing"
                      onClick={async () => {
                        const reason = window.prompt(`Report issue with "${d.food_name}":`);
                        if (!reason || reason.trim().length < 5) return;
                        try {
                          await api.post(`/api/donations/${d.donation_id}/report`, { reason: reason.trim() });
                          pushToast({ title: 'Report submitted for admin review', severity: 'info' });
                        } catch (err) {
                          pushToast({ title: 'Report failed', message: err.userMessage, severity: 'error' });
                        }
                      }}
                      className="rounded-full border border-light-outline-variant p-1.5 text-light-outline hover:border-light-error hover:text-light-error"
                    >
                      <span className="material-symbols-outlined text-[15px]">flag</span>
                    </button>
                  ) : null
                }
              />
            ))}
          </div>
        )}
      </div>

      {/* NGO Claim Request Modal */}
      {claimTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={submitClaim}
            className="animate-enter w-full max-w-md space-y-4 rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-6 shadow-xl"
          >
            <h3 className="font-title text-title-lg text-light-on-surface">
              {lang === 'ta' ? 'உணவு சேகரிப்பு கோரிக்கை' : 'Request Food Pickup'}
            </h3>
            <div className="rounded-lg bg-light-surface-container-low p-3">
              <p className="font-label text-label-lg text-light-on-surface">
                {claimTarget.food_name}
              </p>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {claimTarget.donor_name} · {claimTarget.quantity} {claimTarget.quantity_unit} (~
                {claimTarget.estimated_meals} meals)
              </p>
            </div>
            <div>
              <label className="foodshare-label" htmlFor="claim-meals">
                {lang === 'ta' ? 'தேவையான உணவு எண்ணிக்கை' : 'Requested Meals'} (max{' '}
                {claimTarget.remaining_meals || claimTarget.estimated_meals})
              </label>
              <input
                id="claim-meals"
                type="number"
                required
                min="1"
                max={claimTarget.remaining_meals || claimTarget.estimated_meals}
                value={claimMeals}
                onChange={(e) => setClaimMeals(e.target.value)}
                className="foodshare-input tabular-nums"
              />
            </div>
            <div>
              <label className="foodshare-label" htmlFor="claim-msg">
                {lang === 'ta'
                  ? 'தானம் செய்பவருக்கு செய்தி'
                  : 'Distribution Plan / Message to Donor'}
              </label>
              <textarea
                id="claim-msg"
                rows={3}
                value={claimMessage}
                onChange={(e) => setClaimMessage(e.target.value)}
                placeholder="We can pick up within 30 minutes and distribute at our community shelter."
                className="foodshare-input"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClaimTarget(null)}
                className="foodshare-btn-outline"
              >
                {t('btn_cancel')}
              </button>
              <button type="submit" disabled={claiming} className="foodshare-btn-primary">
                {claiming ? 'Sending...' : t('btn_claim')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
