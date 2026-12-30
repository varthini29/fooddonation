import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

export default function DashboardLayout({
  title,
  subtitle,
  tabs = [],
  activeTab,
  onTabChange,
  headerActions,
  children,
}) {
  const { t } = useLanguage();
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-6 md:py-10">
      <div className="flex flex-col justify-between gap-4 border-b border-light-outline-variant/60 pb-6 md:flex-row md:items-end">
        <div className="flex flex-col gap-1.5">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success-soft px-3 py-1 font-label text-label-sm text-success">
            <span className="material-symbols-outlined text-[15px]">verified_user</span>
            <span>{t(`role_${user?.role}`, user?.role)}</span>
          </span>
          <h1 className="font-headline text-headline-lg-mobile text-light-on-surface md:text-headline-lg">
            {title}
          </h1>
          {subtitle && (
            <p className="max-w-2xl font-body text-body-md text-light-on-surface-variant md:text-body-lg">
              {subtitle}
            </p>
          )}
        </div>
        {headerActions && <div className="flex flex-wrap items-center gap-2.5">{headerActions}</div>}
      </div>

      {tabs.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 font-label text-label-lg transition-colors ${
                  active
                    ? 'bg-light-primary text-light-on-primary shadow-sm'
                    : 'border border-light-outline-variant/70 bg-light-surface-container-lowest text-light-on-surface-variant hover:border-light-primary/60 hover:text-light-primary'
                }`}
              >
                {tab.icon && (
                  <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
                )}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-label text-label-sm tabular-nums ${
                      active
                        ? 'bg-light-on-primary/20 text-light-on-primary'
                        : 'bg-light-surface-container-low text-light-on-surface'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-6">{children}</div>
    </div>
  );
}
