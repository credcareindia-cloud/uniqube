import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { WorkspaceSkeleton } from '@/components/ui/Skeletons';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <WorkspaceSkeleton />
    );
  }

  if (!isAuthenticated) {
    const back = location.pathname + location.search;
    const to = back && back !== '/' ? `/login?redirect=${encodeURIComponent(back)}` : '/login';
    return <Navigate to={to} replace />;
  }

  return <>{children}</>;
};
