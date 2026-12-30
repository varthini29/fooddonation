import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import api from '../services/api';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';
import { formatCategory } from '../utils/format';
import DashboardLayout from '../components/DashboardLayout';
import StatusBadge from '../components/StatusBadge';

const PIE_COLORS = ['#006030', '#1B7A43', '#EA6B19', '#B45309', '#8C3443', '#4F772D', '#6F7A6F'];

export default function AdminDashboard() {
  const { lang, t } = useLanguage();
  const { pushToast } = useNotifications();

  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [donations, setDonations] = useState([]);
  const [reports, setReports] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [categories, setCategories] = useState([]);
  const [expirySettings, setExpirySettings] = useState({
    expiry_warning_minutes: '120',
    expiry_urgent_minutes: '30',
  });
  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [roleFilter, setRoleFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const buildQuery = () => {
    const qs = new URLSearchParams();
    if (dateRange.from) qs.set('from', dateRange.from);
    if (dateRange.to) qs.set('to', dateRange.to);
    const s = qs.toString();
    return s ? `?${s}` : '';
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const q = buildQuery();
      const [sRes, uRes, dRes, repRes, audRes, catRes, setRes] = await Promise.all([
        api.get(`/api/admin/stats${q}`),
        api.get('/api/admin/users'),
        api.get('/api/admin/donations'),
        api.get('/api/admin/donation-reports'),
        api.get('/api/admin/audit-logs'),
        api.get('/api/admin/categories'),
        api.get('/api/admin/settings'),
      ]);
      setStats(sRes.data);
      setUsers(uRes.data.users || []);
      setDonations(dRes.data.donations || []);
      setReports(repRes.data.reports || []);
      setAuditLogs(audRes.data.logs || []);
      setCategories(catRes.data.categories || []);
      const sMap = {};
      (setRes.data.settings || []).forEach((s) => {
        sMap[s.setting_key] = s.setting_value;
      });
      setExpirySettings((prev) => ({ ...prev, ...sMap }));
    } catch (err) {
      pushToast({ title: 'Admin load error', message: err.userMessage, severity: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleToggleUser = async (userId, payload) => {
    let reason = 'Admin action';
    if (payload.is_active === false || payload.ngo_verification_status === 'rejected') {
      const entered = window.prompt('Enter reason for suspending/rejecting this account (required for audit log):');
      if (!entered || !entered.trim()) return;
      reason = entered.trim();
    }
    try {
      await api.patch(`/api/admin/users/${userId}/status`, { ...payload, reason });
      pushToast({ title: 'User updated & logged', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Update failed', message: err.userMessage, severity: 'error' });
    }
  };

  const handleModerateDonation = async (donationId, isHidden) => {
    const reason = window.prompt(
      `Enter reason to ${isHidden ? 'hide' : 'restore'} this listing (required for audit log):`
    );
    if (!reason || !reason.trim()) return;
    try {
      await api.patch(`/api/admin/donations/${donationId}/moderate`, {
        is_hidden: isHidden,
        reason: reason.trim(),
      });
      pushToast({ title: 'Moderation saved', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleResolveReport = async (reportId, action) => {
    const note = window.prompt('Resolution note for audit trail:') || '';
    try {
      await api.patch(`/api/admin/donation-reports/${reportId}`, {
        action,
        resolution_note: note,
      });
      pushToast({ title: 'Report resolved', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      await api.put('/api/admin/settings', {
        expiry_warning_minutes: Number(expirySettings.expiry_warning_minutes),
        expiry_urgent_minutes: Number(expirySettings.expiry_urgent_minutes),
      });
      pushToast({ title: 'Expiry alert settings updated', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleDownloadCsv = async () => {
    try {
      const res = await api.get(`/api/admin/reports/export${buildQuery()}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `foodshare-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      pushToast({ title: 'CSV Report downloaded & logged', severity: 'success' });
      loadAll();
    } catch (err) {
      pushToast({ title: 'Export failed', message: err.userMessage, severity: 'error' });
    }
  };

  const filteredUsers =
    roleFilter === 'all' ? users : users.filter((u) => u.role === roleFilter);
  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  return (
    <DashboardLayout
      title={t('admin_title')}
      subtitle={t('admin_sub')}
      activeTab={tab}
      onTabChange={setTab}
      tabs={[
        { id: 'overview', label: t('admin_tab_overview'), icon: 'monitoring' },
        { id: 'users', label: t('admin_tab_users'), icon: 'group', count: users.length },
        { id: 'donations', label: t('admin_tab_donations'), icon: 'inventory_2', count: donations.length },
        { id: 'moderation', label: 'Reports', icon: 'flag', count: openReportsCount },
        { id: 'settings', label: 'Config', icon: 'tune' },
        { id: 'activity', label: t('admin_tab_activity'), icon: 'receipt_long' },
      ]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateRange.from}
            onChange={(e) => setDateRange((d) => ({ ...d, from: e.target.value }))}
            className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 text-label-sm"
            aria-label="From date"
          />
          <input
            type="date"
            value={dateRange.to}
            onChange={(e) => setDateRange((d) => ({ ...d, to: e.target.value }))}
            className="rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3 py-1.5 text-label-sm"
            aria-label="To date"
          />
          <button type="button" onClick={loadAll} className="foodshare-btn-outline py-2">
            Apply
          </button>
          <button type="button" onClick={handleDownloadCsv} className="foodshare-btn-primary py-2">
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>{t('btn_download_csv')}</span>
          </button>
        </div>
      }
    >
      {loading || !stats ? (
        <div className="py-12 text-center font-body text-body-lg text-light-on-surface-variant">
          Loading platform analytics...
        </div>
      ) : tab === 'overview' ? (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Total Users', value: stats.totals.total_users, color: 'text-light-primary' },
              { label: 'Meals Rescued', value: stats.totals.meals_rescued, color: 'text-success' },
              { label: 'Active Listings', value: stats.totals.active_donations, color: 'text-light-primary' },
              { label: 'Delivered', value: stats.totals.delivered_donations, color: 'text-success' },
              { label: 'Blocked Expired', value: stats.totals.expired_donations, color: 'text-light-error' },
              { label: 'Open Reports', value: stats.totals.open_reports || 0, color: 'text-light-secondary' },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-4 shadow-sm"
              >
                <p className="font-label text-label-sm text-light-on-surface-variant">{k.label}</p>
                <p className={`mt-1 font-headline text-headline-md tabular-nums ${k.color}`}>
                  {k.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 shadow-sm">
              <h3 className="mb-4 font-title text-title-lg text-light-on-surface">
                Meals by Food Category
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stats.by_category.map((c) => ({
                      ...c,
                      name: formatCategory(c.category, lang),
                    }))}
                  >
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="meals" fill="#006030" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 shadow-sm">
              <h3 className="mb-4 font-title text-title-lg text-light-on-surface">
                Donations by Status
              </h3>
              <div className="flex h-64 items-center">
                <ResponsiveContainer width="60%" height="100%">
                  <PieChart>
                    <Pie
                      data={stats.by_status}
                      dataKey="count"
                      nameKey="status"
                      innerRadius={48}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {stats.by_status.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="w-[40%] space-y-2 pl-2">
                  {stats.by_status.map((s, idx) => (
                    <div key={s.status} className="flex items-center justify-between text-body-md">
                      <span className="flex items-center gap-2 capitalize">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }}
                        />
                        {s.status.replace('_', ' ')}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{s.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : tab === 'users' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {['all', 'donor', 'ngo', 'volunteer', 'admin'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded-full px-3.5 py-1.5 font-label text-label-sm capitalize ${
                  roleFilter === r
                    ? 'bg-light-primary text-white'
                    : 'border border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface-variant'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest shadow-sm">
            <table className="w-full text-left text-body-md">
              <thead className="border-b border-light-outline-variant/60 bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3">Name / Organization</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/40">
                {filteredUsers.map((u) => (
                  <tr key={u.user_id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-light-on-surface">{u.full_name}</p>
                      <p className="text-[12px] text-light-on-surface-variant">
                        {u.business_name || u.organization_name || u.vehicle_type || 'Platform'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-light-on-surface-variant">{u.email}</td>
                    <td className="px-4 py-3 capitalize">{u.role}</td>
                    <td className="px-4 py-3">
                      {u.role === 'ngo' ? (
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                            u.verification_status === 'verified'
                              ? 'bg-success-soft text-success'
                              : 'bg-warning-soft text-warning'
                          }`}
                        >
                          {u.verification_status}
                        </span>
                      ) : u.is_verified ? (
                        <span className="text-success">Verified</span>
                      ) : (
                        'Pending'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-label text-label-sm ${
                          u.is_active
                            ? 'bg-success-soft text-success'
                            : 'bg-light-error-container text-light-error'
                        }`}
                      >
                        {u.account_status || (u.is_active ? 'active' : 'suspended')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {u.role === 'ngo' && u.verification_status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleUser(u.user_id, { ngo_verification_status: 'verified' })
                            }
                            className="rounded-full bg-light-primary px-3 py-1 font-label text-[11px] text-white"
                          >
                            Verify NGO
                          </button>
                        )}
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => handleToggleUser(u.user_id, { is_active: !u.is_active })}
                            className="rounded-full border border-light-outline-variant px-3 py-1 font-label text-[11px]"
                          >
                            {u.is_active ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'donations' ? (
        <div className="overflow-x-auto rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest shadow-sm">
          <table className="w-full text-left text-body-md">
            <thead className="border-b border-light-outline-variant/60 bg-light-surface-container-low font-label text-label-sm text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Food</th>
                <th className="px-4 py-3">Donor</th>
                <th className="px-4 py-3">Meals</th>
                <th className="px-4 py-3">QR Scans</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/40">
              {donations.map((d) => (
                <tr key={d.donation_id} className={d.is_hidden ? 'bg-light-error-container/20' : ''}>
                  <td className="px-4 py-3 font-mono text-mono-md text-light-primary">
                    #{d.batch_code}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {d.food_name}
                    {d.is_hidden && (
                      <span className="ml-2 rounded-full bg-light-error-container px-2 py-0.5 text-[10px] text-light-error">
                        Hidden
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{d.donor_name}</td>
                  <td className="px-4 py-3 tabular-nums">{d.estimated_meals}</td>
                  <td className="px-4 py-3 tabular-nums">{d.qr_scans_count}/2</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleModerateDonation(d.donation_id, !d.is_hidden)}
                      className="rounded-full border border-light-outline-variant px-3 py-1 font-label text-[11px]"
                    >
                      {d.is_hidden ? 'Restore' : 'Hide'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'moderation' ? (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-light-outline-variant bg-light-surface-container-lowest p-10 text-center font-body text-body-md text-light-on-surface-variant">
              No reported listings right now.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.report_id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-4"
              >
                <div>
                  <p className="font-label text-label-lg">
                    <span className="font-mono text-light-primary">#{r.batch_code}</span> ·{' '}
                    {r.food_name} ({r.status})
                  </p>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Reported by {r.reporter_name} ({r.reporter_role}): {r.reason}
                  </p>
                </div>
                {r.status === 'open' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleResolveReport(r.report_id, 'hide_listing')}
                      className="rounded-full bg-light-error px-3 py-1.5 font-label text-label-sm text-white"
                    >
                      Hide Listing
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveReport(r.report_id, 'dismiss')}
                      className="rounded-full border border-light-outline-variant px-3 py-1.5 font-label text-label-sm"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : tab === 'settings' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6"
          >
            <h3 className="font-title text-title-lg text-light-on-surface">
              Expiry Reminder Intervals (FR-EXP-05)
            </h3>
            <div>
              <label className="foodshare-label">Advance Warning (minutes before expiry)</label>
              <input
                type="number"
                min="15"
                max="720"
                value={expirySettings.expiry_warning_minutes}
                onChange={(e) =>
                  setExpirySettings((s) => ({ ...s, expiry_warning_minutes: e.target.value }))
                }
                className="foodshare-input"
              />
            </div>
            <div>
              <label className="foodshare-label">Urgent Alert (minutes before expiry)</label>
              <input
                type="number"
                min="5"
                max="180"
                value={expirySettings.expiry_urgent_minutes}
                onChange={(e) =>
                  setExpirySettings((s) => ({ ...s, expiry_urgent_minutes: e.target.value }))
                }
                className="foodshare-input"
              />
            </div>
            <button type="submit" className="foodshare-btn-primary">
              Save Intervals
            </button>
          </form>

          <div className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6">
            <h3 className="mb-3 font-title text-title-lg text-light-on-surface">
              Bilingual Food Categories (FR-ADM-07)
            </h3>
            <ul className="divide-y divide-light-outline-variant/40">
              {categories.map((c) => (
                <li key={c.category_id} className="flex items-center justify-between py-2.5 text-body-md">
                  <div>
                    <p className="font-medium text-light-on-surface">{c.category_name_en}</p>
                    <p className="text-[12px] text-light-on-surface-variant">
                      {c.category_name_ta} · ~{c.default_shelf_life_hours}h shelf life
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.patch(`/api/admin/categories/${c.category_id}`, {
                        active: !c.active,
                      });
                      loadAll();
                    }}
                    className={`rounded-full px-3 py-1 font-label text-[11px] ${
                      c.active
                        ? 'bg-success-soft text-success'
                        : 'bg-light-surface-container text-light-outline'
                    }`}
                  >
                    {c.active ? 'Active' : 'Disabled'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <h3 className="font-title text-title-lg text-light-on-surface">
            System Audit Logs (Security, Admin &amp; QR Verification)
          </h3>
          {auditLogs.map((log) => (
            <div
              key={log.log_id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-4"
            >
              <div>
                <p className="font-label text-label-lg text-light-on-surface">
                  <span className="font-mono text-light-primary">{log.action}</span> ·{' '}
                  {log.entity_type} {log.entity_id ? `(${log.entity_id})` : ''}
                </p>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  {log.reason || '—'} · Actor: {log.actor_name || log.actor_role || 'system'}
                  {log.correlation_id ? ` · Ref: ${log.correlation_id}` : ''}
                </p>
              </div>
              <span className="font-mono text-[12px] tabular-nums text-light-outline">
                {new Date(log.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
