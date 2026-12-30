import React from 'react';
import { useNotifications } from '../context/NotificationContext';

export default function ToastContainer() {
  const { toasts, dismissToast } = useNotifications();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[90] flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0">
      {toasts.map((toast) => {
        const iconMap = {
          success: { icon: 'check_circle', bg: 'bg-success-soft text-success' },
          warning: { icon: 'warning', bg: 'bg-warning-soft text-warning' },
          error: { icon: 'error', bg: 'bg-light-error-container text-light-error' },
          info: { icon: 'notifications', bg: 'bg-accent-soft text-light-secondary' },
        };
        const meta = iconMap[toast.severity] || iconMap.info;

        return (
          <div
            key={toast.id}
            className="animate-enter flex items-start gap-3 rounded-xl border border-light-outline-variant bg-light-surface-container-lowest p-3.5 shadow-lg"
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${meta.bg}`}>
              <span className="material-symbols-outlined text-[18px]">{meta.icon}</span>
            </span>
            <div className="min-w-0 flex-1">
              {toast.title && (
                <p className="font-label text-label-lg text-light-on-surface">{toast.title}</p>
              )}
              {toast.message && (
                <p className="mt-0.5 font-body text-body-md text-light-on-surface-variant">
                  {toast.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-full p-1 text-light-outline hover:bg-light-surface-container-low hover:text-light-on-surface"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
