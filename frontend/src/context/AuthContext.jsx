import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem('foodshare_token'));
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('foodshare_token')));

  const refreshUser = async () => {
    const stored = localStorage.getItem('foodshare_token');
    if (!stored) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/api/auth/me');
      setUser(data.user);
      return data.user;
    } catch (_) {
      localStorage.removeItem('foodshare_token');
      setToken(null);
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const login = async (email, password) => {
    const { data } = await api.post('/api/auth/login', { email, password });
    localStorage.setItem('foodshare_token', data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (payload) => {
    const { data } = await api.post('/api/auth/register', payload);
    localStorage.setItem('foodshare_token', data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  // SRS FR-AUTH-07 / NFR-SEC-02: Revoke JWT server-side on logout
  const logout = async () => {
    try {
      if (localStorage.getItem('foodshare_token')) {
        await api.post('/api/auth/logout');
      }
    } catch (_) {
      // Proceed with local sign-out even if offline
    } finally {
      localStorage.removeItem('foodshare_token');
      setToken(null);
      setUser(null);
    }
  };

  const getDashboardPath = (role = user?.role) => {
    switch (role) {
      case 'donor':
        return '/donor';
      case 'ngo':
        return '/ngo';
      case 'volunteer':
        return '/volunteer';
      case 'admin':
        return '/admin';
      default:
        return '/auth';
    }
  };

  const updateToken = (newToken) => {
    if (!newToken) return;
    localStorage.setItem('foodshare_token', newToken);
    setToken(newToken);
  };

  return (
    <AuthContext.Provider
      value={{ user, token, loading, login, register, logout, refreshUser, setUser, updateToken, getDashboardPath }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
