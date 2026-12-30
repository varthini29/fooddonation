import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({ roles, children }) {
  const { user, loading, getDashboardPath } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="flex items-center gap-3 rounded-full border border-light-outline-variant bg-light-surface-container-lowest px-5 py-3 shadow-sm">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-light-primary border-t-transparent" />
          <span className="font-label text-label-lg text-light-on-surface-variant">Loading FoodShare...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (roles && roles.length > 0 && !roles.includes(user.role)) {
    return <Navigate to={getDashboardPath(user.role)} replace />;
  }

  return children;
}
