import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import DashboardLayout from '../components/DashboardLayout';
import QRScannerModal from '../components/QRScannerModal';
import StatusBadge from '../components/StatusBadge';
import ExpiryBadge from '../components/ExpiryBadge';
import FoodMap from '../components/FoodMap';

export default function VolunteerDashboard() {
  const { t } = useLanguage();
  const { pushToast } = useNotifications();

  const [tab, setTab] = useState('active');
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scannerCfg, setScannerCfg] = useState(null); // { code, stage }
  const [mapAssignment, setMapAssignment] = useState(null);

  const loadAssignments = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/api/requests');
      setAssignments(data.requests || []);
    } catch (err) {
      pushToast({ title: 'Load error', message: err.userMessage, severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssignments();
  }, []);

  const active = assignments.filter((a) =>
    ['approved', 'picked_up', 'in_transit'].includes(a.donation_status)
  );
  const completed = assignments.filter((a) => a.donation_status === 'delivered');

  return (
    <DashboardLayout
      title={t('vol_title')}
      subtitle={t('vol_sub')}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: 'active', label: t('vol_tab_active'), icon: 'local_shipping', count: active.length },
        { id: 'completed', label: t('vol_tab_completed'), icon: 'task_alt', count: completed.length },
      ]}
      headerActions={
        <button
          type="button"
          onClick={() => setScannerCfg({ code: '', stage: 'pickup' })}
          className="foodshare-btn-secondary"
        >
          <span className="material-symbols-outlined text-[20px]">qr_code_scanner</span>
          <span>{t('btn_scan_qr')}</span>
        </button>
      }
    >
      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Active Pickups', value: active.length, color: 'text-light-secondary' },
          { label: 'Completed Deliveries', value: completed.length, color: 'text-success' },
          {
            label: 'Total Meals Delivered',
            value: completed.reduce((s, a) => s + Number(a.estimated_meals || 0), 0),
            color: 'text-light-primary',
          },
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
          Loading assigned pickups...
        </div>
      ) : tab === 'active' ? (
        active.length === 0 ? (
          <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center font-body text-body-md text-light-on-surface-variant">
            No active pickups assigned right now. You will receive an instant notification when assigned!
          </div>
        ) : (
          <div className="space-y-5">
            {active.map((a) => {
              const needsPickup = !a.pickup_verified;
              const nextStage = needsPickup ? 'pickup' : 'delivery';
              return (
                <div
                  key={a.request_id}
                  className="overflow-hidden rounded-xl border border-light-outline-variant/70 bg-light-surface-container-lowest p-6 shadow-harvest"
                >
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-mono-md text-light-primary">
                          #{a.batch_code}
                        </span>
                        <StatusBadge status={a.donation_status} />
                        <ExpiryBadge expiryTime={a.expiry_time} status={a.donation_status} />
                      </div>
                      <h3 className="font-title text-title-lg text-light-on-surface">
                        {a.food_name} ({a.quantity} {a.quantity_unit})
                      </h3>

                      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-lg bg-light-surface-container-low p-3">
                          <p className="font-label text-label-sm text-light-primary">
                            1. Pickup — {a.donor_name}
                          </p>
                          <p className="font-body text-body-md text-light-on-surface">
                            {a.pickup_address}
                          </p>
                          <p className="mt-1 font-label text-label-sm text-light-on-surface-variant">
                            Tel: {a.donor_phone}
                          </p>
                        </div>
                        <div className="rounded-lg bg-light-surface-container-low p-3">
                          <p className="font-label text-label-sm text-light-secondary">
                            2. Drop-off — {a.ngo_name}
                          </p>
                          <p className="font-body text-body-md text-light-on-surface">
                            {a.ngo_address}
                          </p>
                          <p className="mt-1 font-label text-label-sm text-light-on-surface-variant">
                            Tel: {a.ngo_phone}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
                      <button
                        type="button"
                        onClick={() =>
                          setScannerCfg({
                            code: a.batch_code,
                            stage: nextStage,
                          })
                        }
                        className="foodshare-btn-primary"
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          qr_code_scanner
                        </span>
                        <span>
                          {needsPickup ? t('vol_verify_pickup') : t('vol_verify_delivery')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setMapAssignment(
                            mapAssignment?.request_id === a.request_id ? null : a
                          )
                        }
                        className="foodshare-btn-outline"
                      >
                        <span className="material-symbols-outlined text-[18px]">map</span>
                        <span>
                          {mapAssignment?.request_id === a.request_id ? 'Hide Map' : 'View Route Map'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const remarks = window.prompt(
                            `Report an issue for #${a.batch_code} (e.g., traffic delay, packaging damaged):`
                          );
                          if (!remarks || !remarks.trim()) return;
                          try {
                            await api.patch(`/api/qr/status/${a.donation_id}`, {
                              status: 'issue_reported',
                              remarks: remarks.trim(),
                            });
                            pushToast({
                              title: 'Issue reported',
                              message: 'Donor and NGO have been notified.',
                              severity: 'warning',
                            });
                            loadAssignments();
                          } catch (err) {
                            pushToast({
                              title: 'Failed to report issue',
                              message: err.userMessage,
                              severity: 'error',
                            });
                          }
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-error/40 px-4 py-2 font-label text-label-sm text-light-error hover:bg-light-error-container"
                      >
                        <span className="material-symbols-outlined text-[16px]">report_problem</span>
                        <span>{t('btn_report_issue', 'Report Issue')}</span>
                      </button>

                      <a
                        href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${a.pickup_latitude}%2C${a.pickup_longitude}%3B${a.ngo_latitude}%2C${a.ngo_longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-sm text-light-on-surface-variant hover:border-light-primary"
                      >
                        <span className="material-symbols-outlined text-[16px]">directions</span>
                        <span>Navigate</span>
                      </a>
                    </div>
                  </div>

                  {mapAssignment?.request_id === a.request_id && (
                    <div className="mt-5">
                      <FoodMap
                        height="280px"
                        center={[a.pickup_latitude, a.pickup_longitude]}
                        zoom={13}
                        donations={[a]}
                        ngoPin={{
                          lat: a.ngo_latitude,
                          lng: a.ngo_longitude,
                          name: a.ngo_name,
                          address: a.ngo_address,
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="overflow-x-auto rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest shadow-sm">
          <table className="w-full text-left text-body-md">
            <thead className="border-b border-light-outline-variant/60 bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Food</th>
                <th className="px-4 py-3">Donor → NGO</th>
                <th className="px-4 py-3">Meals</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Completed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/40">
              {completed.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-light-outline">
                    No completed deliveries yet.
                  </td>
                </tr>
              ) : (
                completed.map((c) => (
                  <tr key={c.request_id}>
                    <td className="px-4 py-3 font-mono text-mono-md text-light-primary">
                      #{c.batch_code}
                    </td>
                    <td className="px-4 py-3 font-medium">{c.food_name}</td>
                    <td className="px-4 py-3">
                      {c.donor_name} → {c.ngo_name}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{c.estimated_meals}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status="delivered" />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-light-on-surface-variant">
                      {new Date(c.completed_at || c.updated_at).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {scannerCfg && (
        <QRScannerModal
          initialCode={scannerCfg.code}
          initialStage={scannerCfg.stage}
          onClose={() => setScannerCfg(null)}
          onVerified={() => {
            loadAssignments();
          }}
        />
      )}
    </DashboardLayout>
  );
}
