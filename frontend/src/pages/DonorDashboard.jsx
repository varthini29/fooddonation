import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import { formatCategory } from '../utils/format';
import DashboardLayout from '../components/DashboardLayout';
import DonationCard from '../components/DonationCard';
import DonationFormModal from '../components/DonationFormModal';
import QRDisplayModal from '../components/QRDisplayModal';
import StatusBadge from '../components/StatusBadge';
import ExpiryBadge from '../components/ExpiryBadge';

export default function DonorDashboard() {
  const { lang, t } = useLanguage();
  const { pushToast } = useNotifications();
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState('listings');
  const [donations, setDonations] = useState([]);
  const [requests, setRequests] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(params.get('new') === '1');
  const [editDonation, setEditDonation] = useState(null);
  const [qrDonationId, setQrDonationId] = useState(null);
  const [selectedVolByReq, setSelectedVolByReq] = useState({});

  const loadAll = async () => {
    setLoading(true);
    try {
      const [donRes, reqRes, volRes] = await Promise.all([
        api.get('/api/donations/mine'),
        api.get('/api/requests'),
        api.get('/api/auth/volunteers'),
      ]);
      setDonations(donRes.data.donations || []);
      setRequests(reqRes.data.requests || []);
      setVolunteers(volRes.data.volunteers || []);
    } catch (err) {
      pushToast({ title: 'Load error', message: err.userMessage, severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    if (params.get('new') === '1') {
      setShowForm(true);
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, []);

  const activeListings = donations.filter((d) =>
    ['draft', 'available', 'requested', 'approved', 'picked_up', 'in_transit'].includes(d.status)
  );
  const historyListings = donations.filter((d) =>
    ['delivered', 'expired', 'cancelled'].includes(d.status)
  );
  const pendingRequests = requests.filter((r) => r.status === 'pending');

  const handlePublishDraft = async (donation) => {
    try {
      await api.patch(`/api/donations/${donation.donation_id}`, { status: 'available' });
      pushToast({
        title: 'Donation published!',
        message: `${donation.food_name} is now visible to nearby NGOs.`,
        severity: 'success',
      });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Could not publish', message: err.userMessage, severity: 'error' });
    }
  };

  const handleCancel = async (donation) => {
    if (!window.confirm(`Cancel donation "${donation.food_name}"?`)) return;
    try {
      await api.patch(`/api/donations/${donation.donation_id}/cancel`, {
        reason: 'Cancelled by donor from dashboard',
      });
      pushToast({ title: 'Donation cancelled', message: donation.batch_code, severity: 'info' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleRespond = async (reqId, action) => {
    try {
      const volunteerId =
        action === 'approve'
          ? selectedVolByReq[reqId] || volunteers[0]?.volunteer_id || null
          : null;
      await api.patch(`/api/requests/${reqId}/respond`, {
        action,
        volunteer_id: volunteerId ? Number(volunteerId) : null,
      });
      pushToast({
        title: action === 'approve' ? 'Request Approved! QR Ready' : 'Request Rejected',
        message:
          action === 'approve'
            ? 'Unique QR code generated and NGO/Volunteer notified.'
            : 'The NGO has been notified.',
        severity: action === 'approve' ? 'success' : 'warning',
      });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Action failed', message: err.userMessage, severity: 'error' });
    }
  };

  const totalMeals = donations
    .filter((d) => d.status !== 'cancelled')
    .reduce((sum, d) => sum + Number(d.estimated_meals || 0), 0);

  return (
    <DashboardLayout
      title={t('donor_title')}
      subtitle={t('donor_sub')}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: 'listings', label: t('donor_tab_listings'), icon: 'inventory_2', count: activeListings.length },
        { id: 'requests', label: t('donor_tab_requests'), icon: 'inbox', count: pendingRequests.length },
        { id: 'history', label: t('donor_tab_history'), icon: 'history', count: historyListings.length },
      ]}
      headerActions={
        <button
          type="button"
          onClick={() => {
            setEditDonation(null);
            setShowForm(true);
          }}
          className="foodshare-btn-primary"
        >
          <span className="material-symbols-outlined text-[20px]">add_circle</span>
          <span>{t('btn_donate')}</span>
        </button>
      }
    >
      {/* KPI Strip */}
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          { label: 'Total Donations', value: donations.length, color: 'text-light-primary' },
          { label: 'Active Listings', value: activeListings.length, color: 'text-success' },
          { label: 'Pending NGO Claims', value: pendingRequests.length, color: 'text-light-secondary' },
          { label: 'Meals Shared', value: totalMeals, color: 'text-light-primary' },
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
          Loading donor workspace...
        </div>
      ) : tab === 'listings' ? (
        activeListings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-12 text-center">
            <span className="material-symbols-outlined text-[42px] text-light-primary">
              volunteer_activism
            </span>
            <p className="mt-2 font-title text-title-lg text-light-on-surface">
              No active surplus listings yet
            </p>
            <p className="mt-1 font-body text-body-md text-light-on-surface-variant">
              Upload a meal photo and let FoodShare AI detect the category and expiry window.
            </p>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="foodshare-btn-primary mt-5"
            >
              {t('btn_donate')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {activeListings.map((d) => (
              <DonationCard
                key={d.donation_id}
                donation={d}
                showStatusBadge
                secondaryAction={
                  <>
                    {d.qr_code_value ? (
                      <button
                        type="button"
                        onClick={() => setQrDonationId(d.donation_id)}
                        className="rounded-full border border-light-primary px-3 py-1.5 font-label text-label-sm text-light-primary hover:bg-success-soft"
                      >
                        {t('btn_view_qr')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditDonation(d);
                          setShowForm(true);
                        }}
                        className="rounded-full border border-light-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface-variant hover:border-light-primary"
                      >
                        {t('btn_edit')}
                      </button>
                    )}
                    {d.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handlePublishDraft(d)}
                        className="rounded-full bg-light-primary px-3 py-1.5 font-label text-label-sm text-white hover:bg-light-primary-container"
                      >
                        {lang === 'ta' ? 'வெளியிடு' : 'Publish'}
                      </button>
                    )}
                    {['available', 'requested'].includes(d.status) && (
                      <button
                        type="button"
                        onClick={() => handleCancel(d)}
                        className="rounded-full border border-light-error/40 px-3 py-1.5 font-label text-label-sm text-light-error hover:bg-light-error-container"
                      >
                        {t('btn_cancel')}
                      </button>
                    )}
                  </>
                }
              />
            ))}
          </div>
        )
      ) : tab === 'requests' ? (
        requests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center font-body text-body-md text-light-on-surface-variant">
            No NGO requests yet.
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map((r) => (
              <div
                key={r.request_id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-5 shadow-sm lg:flex-row lg:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-mono-md text-light-primary">#{r.batch_code}</span>
                    <StatusBadge status={r.status} />
                    <ExpiryBadge expiryTime={r.expiry_time} status={r.donation_status} />
                  </div>
                  <h3 className="font-title text-title-lg text-light-on-surface">
                    {r.food_name} — <span className="text-light-primary">{r.ngo_name}</span>
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    {r.message || 'Requested for immediate community distribution.'} · Phone:{' '}
                    {r.ngo_phone}
                  </p>
                  {r.volunteer_name && (
                    <p className="font-label text-label-sm text-success">
                      Assigned Volunteer: {r.volunteer_name} ({r.volunteer_phone})
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {r.status === 'pending' && (
                    <>
                      <select
                        value={selectedVolByReq[r.request_id] || volunteers[0]?.volunteer_id || ''}
                        onChange={(e) =>
                          setSelectedVolByReq((prev) => ({
                            ...prev,
                            [r.request_id]: e.target.value,
                          }))
                        }
                        className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3.5 py-2 font-label text-label-sm"
                      >
                        {volunteers.map((v) => (
                          <option key={v.volunteer_id} value={v.volunteer_id}>
                            Volunteer: {v.full_name} ({v.availability_status})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRespond(r.request_id, 'approve')}
                        className="foodshare-btn-primary"
                      >
                        {t('btn_approve')} &amp; QR
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond(r.request_id, 'reject')}
                        className="rounded-full border border-light-error/50 px-4 py-2 font-label text-label-sm text-light-error hover:bg-light-error-container"
                      >
                        {t('btn_reject')}
                      </button>
                    </>
                  )}
                  {r.status === 'approved' && r.qr_code_value && (
                    <button
                      type="button"
                      onClick={() => setQrDonationId(r.donation_id)}
                      className="foodshare-btn-outline"
                    >
                      <span className="material-symbols-outlined text-[18px]">qr_code_2</span>
                      <span>{t('btn_view_qr')}</span>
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
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Quantity</th>
                <th className="px-4 py-3">NGO</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/40">
              {historyListings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-light-outline">
                    No past donations yet.
                  </td>
                </tr>
              ) : (
                historyListings.map((d) => (
                  <tr key={d.donation_id} className="hover:bg-light-surface-container-low/40">
                    <td className="px-4 py-3 font-mono text-mono-md text-light-primary">
                      #{d.batch_code}
                    </td>
                    <td className="px-4 py-3 font-medium text-light-on-surface">{d.food_name}</td>
                    <td className="px-4 py-3">{formatCategory(d.category, lang)}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {d.quantity} {d.quantity_unit}
                    </td>
                    <td className="px-4 py-3">{d.approved_ngo_name || '—'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-light-on-surface-variant">
                      {new Date(d.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <DonationFormModal
          donation={editDonation}
          onClose={() => {
            setShowForm(false);
            setEditDonation(null);
          }}
          onSaved={() => {
            setShowForm(false);
            setEditDonation(null);
            pushToast({
              title: editDonation ? 'Donation updated' : 'Donation published!',
              message: 'Nearby NGOs have been notified instantly.',
              severity: 'success',
            });
            loadAll();
          }}
        />
      )}

      {qrDonationId && (
        <QRDisplayModal donationId={qrDonationId} onClose={() => setQrDonationId(null)} />
      )}
    </DashboardLayout>
  );
}
