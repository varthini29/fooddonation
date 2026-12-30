import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

export default function Navbar() {
  const { lang, setLang, t } = useLanguage();
  const { user, logout, getDashboardPath } = useAuth();
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications();
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const notifRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const handleOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleDonateClick = () => {
    if (user?.role === 'donor') {
      navigate('/donor?new=1');
    } else if (user) {
      navigate(getDashboardPath(user.role));
    } else {
      navigate('/auth?mode=register&role=donor');
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-light-outline-variant/60 bg-light-surface-container-lowest/95 backdrop-blur">
      <div className="mx-auto flex h-[68px] max-w-[1280px] items-center justify-between gap-2 px-4 md:h-[72px] md:px-6">
        {/* Brand */}
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-light-primary text-light-on-primary sm:h-10 sm:w-10">
            <span className="material-symbols-outlined text-[20px] sm:text-[22px]">eco</span>
          </span>
          <span className="font-headline text-title-lg text-light-on-surface sm:text-headline-md">
            {t('brand')}
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary">
          <Link
            to="/nearby"
            className={`font-label text-label-lg transition-colors hover:text-light-primary ${
              location.pathname === '/nearby' ? 'text-light-primary' : 'text-light-on-surface-variant'
            }`}
          >
            {t('nav_map')}
          </Link>
          <a
            href="/#smart-features"
            className="font-label text-label-lg text-light-on-surface-variant transition-colors hover:text-light-primary"
          >
            {t('nav_features')}
          </a>
          <a
            href="/#roles"
            className="font-label text-label-lg text-light-on-surface-variant transition-colors hover:text-light-primary"
          >
            {t('nav_roles')}
          </a>
          {user && (
            <Link
              to={getDashboardPath(user.role)}
              className="font-label text-label-lg text-light-primary hover:underline"
            >
              {t('nav_dashboard')}
            </Link>
          )}
        </nav>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {/* Language Switcher EN / தமிழ் */}
          <div
            role="group"
            aria-label="Language switcher"
            className="inline-flex items-center rounded-full border border-light-outline-variant/60 bg-light-surface-container-low p-0.5 sm:p-1"
          >
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded-full px-2 py-1 font-label text-label-sm transition-colors sm:px-3 ${
                lang === 'en'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('ta')}
              className={`rounded-full px-2 py-1 font-label text-label-sm transition-colors sm:px-3 ${
                lang === 'ta'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              தமிழ்
            </button>
          </div>

          {/* Notification Bell */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              aria-label="Notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-light-surface-container-low text-light-on-surface transition-colors hover:bg-light-surface-container sm:h-10 sm:w-10"
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-light-secondary px-1 font-label text-label-sm tabular-nums text-light-on-secondary">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="animate-enter absolute right-0 mt-2 w-80 rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-4 shadow-lg sm:w-96">
                <div className="flex items-center justify-between border-b border-light-outline-variant/50 pb-2.5">
                  <span className="font-title text-title-md text-light-on-surface">
                    {t('notif_title')}
                  </span>
                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-label text-label-sm text-light-secondary">
                        {unreadCount} {t('notif_new_suffix')}
                      </span>
                    )}
                    {user && unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="font-label text-label-sm text-light-primary hover:underline"
                      >
                        {t('btn_mark_all_read')}
                      </button>
                    )}
                  </div>
                </div>

                {!user ? (
                  <div className="py-5 text-center">
                    <p className="font-body text-body-md text-light-on-surface-variant">
                      {lang === 'ta'
                        ? 'நேரடி அறிவிப்புகளைக் காண உள்நுழைக.'
                        : 'Sign in to receive live expiry & pickup alerts.'}
                    </p>
                    <Link
                      to="/auth"
                      className="mt-3 inline-flex items-center justify-center rounded-full bg-light-primary px-4 py-2 font-label text-label-sm text-light-on-primary"
                    >
                      {t('btn_signin')}
                    </Link>
                  </div>
                ) : notifications.length === 0 ? (
                  <p className="py-6 text-center font-body text-body-md text-light-on-surface-variant">
                    {t('notif_empty')}
                  </p>
                ) : (
                  <ul className="max-h-80 divide-y divide-light-outline-variant/40 overflow-y-auto">
                    {notifications.slice(0, 12).map((n) => {
                      const iconCfg =
                        n.severity === 'error'
                          ? { icon: 'block', cls: 'bg-light-error-container text-light-error' }
                          : n.severity === 'warning'
                          ? { icon: 'schedule', cls: 'bg-warning-soft text-warning' }
                          : n.severity === 'success'
                          ? { icon: 'check_circle', cls: 'bg-success-soft text-success' }
                          : { icon: 'volunteer_activism', cls: 'bg-accent-soft text-light-secondary' };
                      return (
                        <li
                          key={n.notification_id}
                          onClick={() => {
                            if (!n.is_read) markRead(n.notification_id);
                            if (n.link_path) {
                              setNotifOpen(false);
                              navigate(n.link_path);
                            }
                          }}
                          className={`flex cursor-pointer items-start gap-3 py-3 transition-colors ${
                            n.is_read ? 'opacity-70' : 'bg-light-surface-container-low/40 -mx-2 rounded-lg px-2'
                          }`}
                        >
                          <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${iconCfg.cls}`}>
                            <span className="material-symbols-outlined text-[18px]">{iconCfg.icon}</span>
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-label text-label-lg text-light-on-surface">
                              {lang === 'ta' ? n.title_ta : n.title_en}
                            </p>
                            <p className="font-body text-body-md text-light-on-surface-variant">
                              {lang === 'ta' ? n.message_ta : n.message_en}
                            </p>
                            <p className="mt-1 font-label text-label-sm text-light-outline tabular-nums">
                              {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Auth / User Actions */}
          {user ? (
            <div className="hidden items-center gap-2 sm:flex">
              <Link
                to="/profile"
                className="inline-flex items-center gap-2 rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-3.5 py-2 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low"
              >
                <span className="material-symbols-outlined text-[18px] text-light-primary">account_circle</span>
                <span className="max-w-[110px] truncate">{user.full_name}</span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-full border border-light-outline-variant px-3.5 py-2 font-label text-label-sm text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                {t('nav_signout')}
              </button>
            </div>
          ) : (
            <Link
              to="/auth"
              className="hidden items-center justify-center rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-5 py-2 font-label text-label-lg text-light-primary transition-colors hover:bg-light-surface-container-low sm:inline-flex"
            >
              {t('btn_signin')}
            </Link>
          )}

          {/* Primary Donate CTA */}
          <button
            type="button"
            onClick={handleDonateClick}
            className="hidden items-center justify-center rounded-full bg-light-primary px-4 py-2 font-label text-label-lg text-light-on-primary transition-colors hover:bg-light-primary-container md:inline-flex"
          >
            {user?.role === 'ngo'
              ? t('cta_find')
              : user?.role === 'volunteer'
              ? t('btn_scan_qr')
              : t('btn_donate')}
          </button>

          {/* Mobile Hamburger */}
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-light-surface-container-low text-light-on-surface lg:hidden"
          >
            <span className="material-symbols-outlined text-[20px]">{menuOpen ? 'close' : 'menu'}</span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {menuOpen && (
        <div className="border-t border-light-outline-variant/60 bg-light-surface-container-lowest px-4 py-4 lg:hidden">
          <div className="flex flex-col gap-3">
            <Link to="/nearby" className="font-label text-label-lg text-light-on-surface">
              {t('nav_map')}
            </Link>
            {user ? (
              <>
                <Link
                  to={getDashboardPath(user.role)}
                  className="font-label text-label-lg text-light-primary"
                >
                  {t('nav_dashboard')} ({t(`role_${user.role}`)})
                </Link>
                <Link to="/profile" className="font-label text-label-lg text-light-on-surface">
                  {t('nav_profile')}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-left font-label text-label-lg text-light-error"
                >
                  {t('nav_signout')}
                </button>
              </>
            ) : (
              <>
                <Link to="/auth" className="font-label text-label-lg text-light-primary">
                  {t('btn_signin')}
                </Link>
                <Link to="/auth?mode=register" className="font-label text-label-lg text-light-on-surface">
                  {t('btn_register')}
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
