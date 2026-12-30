import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const DEMO_ACCOUNTS = [
  { role: 'donor', email: 'donor@foodshare.org', label: 'Donor' },
  { role: 'ngo', email: 'ngo@foodshare.org', label: 'NGO' },
  { role: 'volunteer', email: 'volunteer@foodshare.org', label: 'Volunteer' },
  { role: 'admin', email: 'admin@foodshare.org', label: 'Admin' },
];

export default function AuthPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login, register, getDashboardPath } = useAuth();
  const { lang, t } = useLanguage();

  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login');
  const [role, setRole] = useState(
    ['donor', 'ngo', 'volunteer'].includes(params.get('role')) ? params.get('role') : 'donor'
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetMsg, setResetMsg] = useState('');

  const handleRequestReset = async () => {
    setResetMsg('');
    try {
      const { data } = await api.post('/api/auth/forgot-password', { email: resetEmail });
      setResetMsg(data.message);
      if (data.demo_reset_token) setResetToken(data.demo_reset_token);
    } catch (err) {
      setResetMsg(err.userMessage);
    }
  };

  const handleConfirmReset = async () => {
    setResetMsg('');
    try {
      const { data } = await api.post('/api/auth/reset-password', {
        token: resetToken,
        new_password: resetNewPassword,
      });
      setResetMsg(data.message);
      setTimeout(() => setShowForgot(false), 1200);
    } catch (err) {
      setResetMsg(err.userMessage);
    }
  };

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    business_name: '',
    donor_type: 'restaurant',
    organization_name: '',
    registration_number: '',
    service_area: 'Central Chennai',
    beneficiaries_capacity: 150,
    vehicle_type: 'two_wheeler',
    vehicle_number: '',
    address: 'T. Nagar, Chennai',
    city: 'Chennai',
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      let user;
      if (mode === 'login') {
        user = await login(form.email, form.password);
      } else {
        user = await register({
          ...form,
          role,
          language_pref: lang,
        });
      }
      navigate(getDashboardPath(user.role), { replace: true });
    } catch (err) {
      setError(err.userMessage || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (email) => {
    setForm((prev) => ({ ...prev, email, password: 'Password@123' }));
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, 'Password@123');
      navigate(getDashboardPath(user.role), { replace: true });
    } catch (err) {
      setError(err.userMessage || 'Demo login failed. Make sure MySQL & backend are seeded.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1040px] flex-col gap-8 px-4 py-10 md:px-6 md:py-14 lg:flex-row lg:items-start">
      {/* Left Intro Panel */}
      <div className="flex-1 space-y-5 lg:pt-6">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-3.5 py-1 font-label text-label-sm text-success">
          <span className="material-symbols-outlined text-[16px]">eco</span>
          <span>FoodShare Harvest</span>
        </span>
        <h1 className="font-headline text-display-lg-mobile text-light-on-surface md:text-headline-lg">
          {mode === 'login' ? t('auth_welcome') : t('auth_join')}
        </h1>
        <p className="font-body text-body-lg text-light-on-surface-variant">
          {mode === 'login' ? t('auth_subtitle_login') : t('auth_subtitle_reg')}
        </p>

        {/* Quick Demo Accounts */}
        <div className="rounded-xl border border-light-outline-variant/60 bg-light-surface-container-low p-4">
          <p className="mb-2.5 font-label text-label-sm text-light-on-surface-variant">
            {t('auth_demo_heading')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.role}
                type="button"
                disabled={submitting}
                onClick={() => quickLogin(acc.email)}
                className="flex items-center justify-between rounded-lg border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-left transition-colors hover:border-light-primary"
              >
                <div>
                  <p className="font-label text-label-sm text-light-primary">{t(`role_${acc.role}`)}</p>
                  <p className="truncate font-mono text-[11px] text-light-on-surface-variant">
                    {acc.email}
                  </p>
                </div>
                <span className="material-symbols-outlined text-[16px] text-light-primary">
                  login
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right Auth Card */}
      <div className="w-full max-w-md rounded-xl border border-light-outline-variant/70 bg-light-surface-container-lowest p-6 shadow-harvest md:p-8">
        <div className="mb-6 grid grid-cols-2 rounded-full bg-light-surface-container-low p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`rounded-full py-2 font-label text-label-lg transition-colors ${
              mode === 'login'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant'
            }`}
          >
            {t('auth_tab_login')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`rounded-full py-2 font-label text-label-lg transition-colors ${
              mode === 'register'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant'
            }`}
          >
            {t('auth_tab_register')}
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-light-error/30 bg-light-error-container p-3 font-body text-body-md text-light-on-error-container">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <p className="foodshare-label">{t('auth_role')} *</p>
                <div className="grid grid-cols-3 gap-2">
                  {['donor', 'ngo', 'volunteer'].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`rounded-lg border px-2 py-2 font-label text-label-sm transition-colors ${
                        role === r
                          ? 'border-light-primary bg-success-soft text-light-primary'
                          : 'border-light-outline-variant text-light-on-surface-variant'
                      }`}
                    >
                      {t(`role_${r}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="foodshare-label" htmlFor="full_name">
                  {t('auth_fullname')} *
                </label>
                <input
                  id="full_name"
                  required
                  type="text"
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  className="foodshare-input"
                  placeholder="Enter your name"
                />
              </div>

              <div>
                <label className="foodshare-label" htmlFor="phone">
                  {t('auth_phone')} *
                </label>
                <input
                  id="phone"
                  required
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="foodshare-input"
                  placeholder="+91 98400 12345"
                />
              </div>

              {role === 'donor' && (
                <>
                  <div>
                    <label className="foodshare-label">Business / Kitchen Name *</label>
                    <input
                      required
                      type="text"
                      value={form.business_name}
                      onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                      className="foodshare-input"
                      placeholder="e.g., Annapoorna Kitchen"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="foodshare-label">Donor Type</label>
                      <select
                        value={form.donor_type}
                        onChange={(e) => setForm({ ...form, donor_type: e.target.value })}
                        className="foodshare-input"
                      >
                        <option value="restaurant">Restaurant</option>
                        <option value="bakery">Bakery</option>
                        <option value="hotel">Hotel</option>
                        <option value="supermarket">Supermarket</option>
                        <option value="caterer">Caterer</option>
                        <option value="household">Household</option>
                      </select>
                    </div>
                    <div>
                      <label className="foodshare-label">City</label>
                      <input
                        type="text"
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        className="foodshare-input"
                      />
                    </div>
                  </div>
                </>
              )}

              {role === 'ngo' && (
                <>
                  <div>
                    <label className="foodshare-label">NGO Organization Name *</label>
                    <input
                      required
                      type="text"
                      value={form.organization_name}
                      onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                      className="foodshare-input"
                      placeholder="e.g., Udhavum Ullangal Trust"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="foodshare-label">Reg. Number *</label>
                      <input
                        required
                        type="text"
                        value={form.registration_number}
                        onChange={(e) => setForm({ ...form, registration_number: e.target.value })}
                        className="foodshare-input"
                        placeholder="TN-NGO-2026"
                      />
                    </div>
                    <div>
                      <label className="foodshare-label">Capacity</label>
                      <input
                        type="number"
                        min="10"
                        value={form.beneficiaries_capacity}
                        onChange={(e) =>
                          setForm({ ...form, beneficiaries_capacity: e.target.value })
                        }
                        className="foodshare-input"
                      />
                    </div>
                  </div>
                </>
              )}

              {role === 'volunteer' && (
                <div className="grid grid-cols-2 gap-3">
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
                    <label className="foodshare-label">Service Area</label>
                    <input
                      type="text"
                      value={form.service_area}
                      onChange={(e) => setForm({ ...form, service_area: e.target.value })}
                      className="foodshare-input"
                    />
                  </div>
                </div>
              )}

              {(role === 'donor' || role === 'ngo') && (
                <div>
                  <label className="foodshare-label">Address</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="foodshare-input"
                  />
                </div>
              )}
            </>
          )}

          <div>
            <label className="foodshare-label" htmlFor="email">
              {t('auth_email')} *
            </label>
            <input
              id="email"
              required
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="foodshare-input"
              placeholder="name@organization.org"
            />
          </div>

          <div>
            <label className="foodshare-label" htmlFor="password">
              {t('auth_password')} *
            </label>
            <input
              id="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="foodshare-input"
              placeholder={mode === 'register' ? 'Min 8 characters' : 'Enter your password'}
            />
          </div>

          <button type="submit" disabled={submitting} className="foodshare-btn-primary w-full py-3">
            {submitting
              ? 'Please wait...'
              : mode === 'login'
              ? t('btn_signin')
              : t('btn_register')}
          </button>

          {mode === 'login' && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setShowForgot((v) => !v);
                  setResetEmail(form.email);
                  setResetMsg('');
                }}
                className="font-label text-label-sm text-light-primary hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}
        </form>

        {showForgot && (
          <div className="mt-5 space-y-3 rounded-xl border border-light-outline-variant bg-light-surface-container-low p-4">
            <p className="font-label text-label-lg text-light-on-surface">
              Time-Limited Password Reset (SRS FR-AUTH-08)
            </p>
            <input
              type="email"
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="Account email"
              className="foodshare-input"
            />
            <button
              type="button"
              onClick={handleRequestReset}
              className="foodshare-btn-outline w-full py-2 text-label-sm"
            >
              Generate Reset Token
            </button>
            {resetToken && (
              <>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Reset token"
                  className="foodshare-input font-mono text-[12px]"
                />
                <input
                  type="password"
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="foodshare-input"
                />
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="foodshare-btn-primary w-full py-2 text-label-sm"
                >
                  Confirm Reset Password
                </button>
              </>
            )}
            {resetMsg && <p className="font-body text-[12px] text-light-primary">{resetMsg}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
