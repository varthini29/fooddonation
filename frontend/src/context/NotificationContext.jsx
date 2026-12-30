import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const { user, token } = useAuth();
  const { lang } = useLanguage();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const esRef = useRef(null);

  const pushToast = (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ id, severity: 'info', ...toast }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  };

  const dismissToast = (id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  const fetchNotifications = async () => {
    if (!token || !user) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      const { data } = await api.get('/api/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch (_) {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    fetchNotifications();

    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
    if (!token || !user) return undefined;

    // Real-time Server-Sent Events stream
    const streamUrl = `/api/notifications/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(streamUrl);
    esRef.current = es;

    es.addEventListener('notification', (event) => {
      try {
        const incoming = JSON.parse(event.data);
        setNotifications((prev) => [incoming, ...prev]);
        setUnreadCount((c) => c + 1);
        pushToast({
          title: lang === 'ta' ? incoming.title_ta : incoming.title_en,
          message: lang === 'ta' ? incoming.message_ta : incoming.message_en,
          severity: incoming.severity || 'info',
        });
      } catch (_) {
        // Ignore parse error
      }
    });

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [token, user?.user_id]);

  const markRead = async (id) => {
    try {
      await api.patch(`/api/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.notification_id === id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (_) {
      // Ignore
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch('/api/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (_) {
      // Ignore
    }
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        toasts,
        pushToast,
        dismissToast,
        fetchNotifications,
        markRead,
        markAllRead,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}
