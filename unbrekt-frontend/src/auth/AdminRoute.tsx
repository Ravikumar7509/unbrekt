import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';
import { ForbiddenPage } from '../shared/ui/ErrorPages';
import { clearPostLoginRedirect, savePostLoginRedirect } from './redirectTarget';

/** Protects Super-Admin routes against unauthenticated or unauthorized access. */
export default function AdminRoute() {
  const { user, isLoggedIn, loading } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (loading) return;
    if (!isLoggedIn) {
      savePostLoginRedirect(location);
    } else {
      clearPostLoginRedirect();
    }
  }, [loading, isLoggedIn, location]);

  if (loading) {
    return <FullPageSpinner />;
  }

  if (!isLoggedIn) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user?.role !== 'admin') {
    return <ForbiddenPage />;
  }

  return <Outlet />;
}
