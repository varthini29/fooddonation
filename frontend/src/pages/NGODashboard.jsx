import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import DashboardLayout from '../components/DashboardLayout';
import DonationCard from '../components/DonationCard';
import QRDisplayModal from '../components/QRDisplayModal';
import StatusBadge from '../components/StatusBadge';
import ExpiryBadge from '../components/ExpiryBadge';

export default function NGODashboard() {
  const { lang, t } = useLanguage();
  const { pushToast } = useNotifications();

  const [tab, setTab] = useState('available');
  const [available, setAvailable] = useState([]);
  const [requests, setRequests] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [qrDonationId, setQrDonationId] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [avRes, reqRes, volRes] = await Promise.all([
        api.get('/api/donations?include_expired=false'),
        api.get('/api/requests'),
        api.get('/api/auth/volunteers'),
      ]);
      setAvailable(avRes.data.donations || []);
      setRequests(reqRes.data.requests || []);
      setVolunteers(volRes.data.volunteers || []);
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const activeRequests = requests.filter((r) => ['pending', 'approved'].includes(r.status));
  const completedRequests = requests.filter((r) =>
    ['completed', 'rejected', 'cancelled'].includes(r.status)
  );

  const handleClaim = async (donation) => {
    try {
      await api.post('/api/requests', {
        donation_id: donation.donation_id,
        requested_meals: donation.estimated_meals,
        message: 'Ready for immediate pickup and safe community distribution.',
      });
      pushToast({
        title: lang === 'ta' ? 'கோரிக்கை அனுப்பப்பட்டது!' : 'Donation Requested!',
        message: `${donation.food_name} request sent to ${donation.donor_name}.`,
        severity: 'success',
      });
      loadAll();
      setTab('requests');
    } catch (err) {
      pushToast({ title: 'Could not claim', message: err.userMessage, severity: 'error' });
    }
  };

  const handleCancelRequest = async (reqId, isApproved = false) => {
    let reason = 'Withdrawn by NGO';
    if (isApproved) {
      const entered = window.prompt('Please provide a reason for cancelling this approved request:');
      if (!entered || !entered.trim()) return;
      reason = entered.trim();
    }
    try {
      await api.patch(`/api/requests/${reqId}/respond`, {
        action: 'cancel',
        rejection_reason: reason,
      });
      pushToast({ title: 'Request cancelled', severity: 'info' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleAssignVolunteer = async (reqId, volunteerId) => {
    if (!volunteerId) return;
    try {
      await api.patch(`/api/requests/${reqId}/respond`, {
        action: 'assign_volunteer',
        volunteer_id: Number(volunteerId),
      });
      pushToast({ title: 'Volunteer assigned & notified!', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const mealsReceived = completedRequests
    .filter((r) => r.status === 'completed')
    .reduce((sum, r) => sum + Number(r.estimated_meals || 0), 0);

  return (
    <DashboardLayout
      title={t('ngo_title')}
      subtitle={t('ngo_sub')}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: 'available', label: t('ngo_tab_available'), icon: 'restaurant', count: available.length },
        { id: 'requests', label: t('ngo_tab_requests'), icon: 'local_shipping', count: activeRequests.length },
        { id: 'history', label: t('ngo_tab_history'), icon: 'history', count: completedRequests.length },
      ]}
      headerActions={
        <Link to="/nearby" className="foodshare-btn-outline">
          <span className="material-symbols-outlined text-[18px]">map</span>
          <span>{t('nav_map')}</span>
        </Link>
      }
    >
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Available Now', value: available.length, color: 'text-light-primary' },
          { label: 'Active Claims', value: activeRequests.length, color: 'text-light-secondary' },
          { label: 'Completed Pickups', value: completedRequests.filter((r) => r.status === 'completed').length, color: 'text-success' },
          { label: 'Meals Received', value: mealsReceived, color: 'text-light-primary' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-5 shadow-sm"
          >
            <p className="font-label text-label-sm text-light-on-surface-variant">{kpi.label}</p>
            <p className={`mt-1 font-headline text-headline-md tabular-nums ${kpi.color}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="py-12 text-center font-body text-body-lg text-light-on-surface-variant">
          Loading NGO workspace...
        </div>
      ) : tab === 'available' ? (
        available.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center">
            No surplus food currently available.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {available.map((d) => (
              <DonationCard
                key={d.donation_id}
                donation={d}
                showStatusBadge
                onAction={handleClaim}
                actionDisabled={d.status === 'approved'}
                actionLabel={d.status === 'approved' ? 'Already Approved' : t('btn_claim')}
              />
            ))}
          </div>
        )
      ) : tab === 'requests' ? (
        activeRequests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center">
            No active requests. Claim food from the Available Food tab or Nearby Map.
          </div>
        ) : (
          <div className="space-y-4">
            {activeRequests.map((r) => (
              <div
                key={r.request_id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-5 shadow-sm lg:flex-row lg:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-mono-md text-light-primary">#{r.batch_code}</span>
                    <StatusBadge status={r.donation_status} />
                    <ExpiryBadge expiryTime={r.expiry_time} status={r.donation_status} />
                  </div>
                  <h3 className="font-title text-title-lg text-light-on-surface">{r.food_name}</h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    {r.donor_name} · {r.quantity} {r.quantity_unit} · {r.pickup_address}
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1 font-label text-label-sm">
                    <span className={r.pickup_verified ? 'text-success' : 'text-light-outline'}>
                      {r.pickup_verified ? '✓ Pickup QR Verified' : '○ Awaiting Pickup Scan'}
                    </span>
                    <span className={r.delivery_verified ? 'text-success' : 'text-light-outline'}>
                      {r.delivery_verified ? '✓ Delivery QR Verified' : '○ Awaiting Delivery Scan'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {r.status === 'approved' && (
                    <>
                      <select
                        value={r.assigned_volunteer_id || ''}
                        onChange={(e) => handleAssignVolunteer(r.request_id, e.target.value)}
                        className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-label text-label-sm"
                      >
                        <option value="">Assign Volunteer...</option>
                        {volunteers.map((v) => (
                          <option key={v.volunteer_id} value={v.volunteer_id}>
                            {v.full_name} ({v.availability_status})
                          </option>
                        ))}
                      </select>
                      {r.qr_code_value && (
                        <button
                          type="button"
                          onClick={() => setQrDonationId(r.donation_id)}
                          className="foodshare-btn-primary"
                        >
                          <span className="material-symbols-outlined text-[18px]">qr_code_2</span>
                          <span>{t('btn_view_qr')}</span>
                        </button>
                      )}
                    </>
                  )}
                  {(r.status === 'pending' || (r.status === 'approved' && !r.pickup_verified)) && (
                    <button
                      type="button"
                      onClick={() => handleCancelRequest(r.request_id, r.status === 'approved')}
                      className="rounded-full border border-light-error/40 px-4 py-2 font-label text-label-sm text-light-error hover:bg-light-error-container"
                    >
                      {t('btn_cancel')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="overflow-x-auto rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest shadow-sm">
          <table className="w-full text-left text-body-md">
            <thead className="border-b border-light-outline-variant/60 bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Food</th>
                <th className="px-4 py-3">Donor</th>
                <th className="px-4 py-3">Meals</th>
                <th className="px-4 py-3">Volunteer</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/40">
              {completedRequests.map((r) => (
                <tr key={r.request_id}>
                  <td className="px-4 py-3 font-mono text-mono-md text-light-primary">
                    #{r.batch_code}
                  </td>
                  <td className="px-4 py-3 font-medium">{r.food_name}</td>
                  <td className="px-4 py-3">{r.donor_name}</td>
                  <td className="px-4 py-3 tabular-nums">{r.estimated_meals}</td>
                  <td className="px-4 py-3">{r.volunteer_name || '—'}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-4 py-3 tabular-nums text-light-on-surface-variant">
                    {new Date(r.updated_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
              {completedRequests.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-light-outline">
                    No past records yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {qrDonationId && (
        <QRDisplayModal donationId={qrDonationId} onClose={() => setQrDonationId(null)} />
      )}
    </DashboardLayout>
  );
}
