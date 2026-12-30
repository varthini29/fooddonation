import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useNotifications } from '../context/NotificationContext';

export default function ProfilePage() {
  const { user, setUser, updateToken } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const { pushToast } = useNotifications();

  const [form, setForm] = useState({
    full_name: user?.full_name || '',
    phone: user?.phone || '',
    language_pref: user?.language_pref || lang,
    business_name: user?.donor?.business_name || '',
    address: user?.donor?.address || user?.ngo?.address || '',
    city: user?.donor?.city || user?.ngo?.city || 'Chennai',
    organization_name: user?.ngo?.organization_name || '',
    service_area: user?.ngo?.service_area || user?.volunteer?.service_area || '',
    vehicle_type: user?.volunteer?.vehicle_type || 'two_wheeler',
    vehicle_number: user?.volunteer?.vehicle_number || '',
    availability_status: user?.volunteer?.availability_status || 'available',
  });

  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState({
    new_donation_alerts: true,
    expiry_reminders: true,
    status_updates: true,
    email_alerts: false,
  });

  useEffect(() => {
    api
      .get('/api/notifications/preferences')
      .then((res) => {
        if (res.data?.preferences) setPrefs(res.data.preferences);
      })
      .catch(() => {});
  }, []);

  const handleSavePrefs = async () => {
    try {
      await api.put('/api/notifications/preferences', prefs);
      pushToast({ title: 'Notification preferences saved', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/api/auth/profile', form);
      setUser(data.user);
      setLang(data.user.language_pref);
      pushToast({ title: 'Profile updated', message: 'Your changes have been saved.', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Update failed', message: err.userMessage, severity: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put('/api/auth/password', pwForm);
      if (data?.token) updateToken(data.token);
      setPwForm({ current_password: '', new_password: '' });
      pushToast({ title: 'Password changed', message: 'Your account password is updated.', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', message: err.userMessage, severity: 'error' });
    }
  };

  return (
    <div className="mx-auto max-w-[880px] space-y-8 px-4 py-10 md:px-6">
      <div>
        <h1 className="font-headline text-headline-lg text-light-on-surface">{t('nav_profile')}</h1>
        <p className="mt-1 font-body text-body-md text-light-on-surface-variant">
          {user?.email} · {t(`role_${user?.role}`)}
        </p>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 shadow-harvest"
      >
        <h2 className="font-title text-title-lg text-light-on-surface">
          {lang === 'ta' ? 'கணக்கு விவரங்கள்' : 'Account Details'}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="foodshare-label">{t('auth_fullname')}</label>
            <input
              type="text"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="foodshare-input"
            />
          </div>
          <div>
            <label className="foodshare-label">{t('auth_phone')}</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="foodshare-input"
            />
          </div>
          <div>
            <label className="foodshare-label">Language Preference</label>
            <select
              value={form.language_pref}
              onChange={(e) => setForm({ ...form, language_pref: e.target.value })}
              className="foodshare-input"
            >
              <option value="en">English</option>
              <option value="ta">தமிழ் (Tamil)</option>
            </select>
          </div>

          {user?.role === 'donor' && (
            <>
              <div>
                <label className="foodshare-label">Business Name</label>
                <input
                  type="text"
                  value={form.business_name}
                  onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                  className="foodshare-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="foodshare-label">Address</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="foodshare-input"
                />
              </div>
            </>
          )}

          {user?.role === 'ngo' && (
            <>
              <div>
                <label className="foodshare-label">Organization Name</label>
                <input
                  type="text"
                  value={form.organization_name}
                  onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                  className="foodshare-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="foodshare-label">Service Area</label>
                <input
                  type="text"
                  value={form.service_area}
                  onChange={(e) => setForm({ ...form, service_area: e.target.value })}
                  className="foodshare-input"
                />
              </div>
            </>
          )}

          {user?.role === 'volunteer' && (
            <>
              <div>
                <label className="foodshare-label">Availability</label>
                <select
                  value={form.availability_status}
                  onChange={(e) => setForm({ ...form, availability_status: e.target.value })}
                  className="foodshare-input"
                >
                  <option value="available">Available</option>
                  <option value="busy">Busy</option>
                  <option value="offline">Offline</option>
                </select>
              </div>
              <div>
                <label className="foodshare-label">Vehicle Type</label>
                <select
                  value={form.vehicle_type}
                  onChange={(e) => setForm({ ...form, vehicle_type: e.target.value })}
                  className="foodshare-input"
                >
                  <option value="bicycle">Bicycle</option>
                  <option value="two_wheeler">Two-Wheeler</option>
                  <option value="car">Car</option>
                  <option value="van">Van</option>
                </select>
              </div>
              <div>
                <label className="foodshare-label">Vehicle Number</label>
                <input
                  type="text"
                  value={form.vehicle_number}
                  onChange={(e) => setForm({ ...form, vehicle_number: e.target.value })}
                  className="foodshare-input"
                />
              </div>
              <div>
                <label className="foodshare-label">Service Area</label>
                <input
                  type="text"
                  value={form.service_area}
                  onChange={(e) => setForm({ ...form, service_area: e.target.value })}
                  className="foodshare-input"
                />
              </div>
            </>
          )}
        </div>
        <button type="submit" disabled={saving} className="foodshare-btn-primary">
          {saving ? 'Saving...' : t('btn_save')}
        </button>
      </form>

      <form
        onSubmit={handleChangePassword}
        className="space-y-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 shadow-harvest"
      >
        <h2 className="font-title text-title-lg text-light-on-surface">
          {lang === 'ta' ? 'கடவுச்சொல் மாற்றம்' : 'Security & Password'}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="foodshare-label">Current Password</label>
            <input
              type="password"
              required
              value={pwForm.current_password}
              onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
              className="foodshare-input"
            />
          </div>
          <div>
            <label className="foodshare-label">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              className="foodshare-input"
            />
          </div>
        </div>
        <button type="submit" className="foodshare-btn-outline">
          Update Password
        </button>
      </form>

      {/* Notification Preferences (SRS FR-NOT-09) */}
      <div className="space-y-4 rounded-xl border border-light-outline-variant/60 bg-light-surface-container-lowest p-6 shadow-harvest">
        <div>
          <h2 className="font-title text-title-lg text-light-on-surface">
            Notification Preferences
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Configure optional alerts. Critical workflow notices always stay visible in-app.
          </p>
        </div>
        <div className="space-y-2.5">
          {[
            { key: 'new_donation_alerts', label: 'New nearby donation alerts' },
            { key: 'expiry_reminders', label: 'Advance food expiry reminder alerts' },
            { key: 'status_updates', label: 'Pickup & delivery status notifications' },
            { key: 'email_alerts', label: 'Optional email notifications (when configured)' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center justify-between rounded-lg bg-light-surface-container-low px-4 py-3 font-body text-body-md"
            >
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(prefs[item.key])}
                onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                className="h-4 w-4 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
              />
            </label>
          ))}
        </div>
        <button type="button" onClick={handleSavePrefs} className="foodshare-btn-primary">
          Save Preferences
        </button>
      </div>
    </div>
  );
}
