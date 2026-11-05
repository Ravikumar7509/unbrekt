import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';

/** Route guard preventing already logged in users from accessing guest auth pages. */
export default function GuestRoute() {
  const { isLoggedIn, loading } = useAuth();

  if (loading) {
    return <FullPageSpinner />;
  }

  return isLoggedIn ? <Navigate to="/app" replace /> : <Outlet />;
}
