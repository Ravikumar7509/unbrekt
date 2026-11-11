import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';
import { peekPostLoginRedirect } from './redirectTarget';

/** Route guard preventing already logged in users from accessing guest auth pages. */
export default function GuestRoute() {
  const { isLoggedIn, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <FullPageSpinner />;
  }

  if (isLoggedIn) {
    const destination = peekPostLoginRedirect(location.state, '/app');
    return <Navigate to={destination} replace />;
  }

  return <Outlet />;
}
