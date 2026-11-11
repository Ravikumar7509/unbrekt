import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';
import { clearPostLoginRedirect, savePostLoginRedirect } from './redirectTarget';

/** Route guard ensuring user is authenticated before rendering protected child routes. */
export default function ProtectedRoute() {
  const { isLoggedIn, loading } = useAuth();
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

  return isLoggedIn ? <Outlet /> : <Navigate to="/login" state={{ from: location }} replace />;
}
