import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';

/** Route guard ensuring user is authenticated before rendering protected child routes. */
export default function ProtectedRoute() {
  const { isLoggedIn, loading } = useAuth();

  if (loading) {
    return <FullPageSpinner />;
  }

  return isLoggedIn ? <Outlet /> : <Navigate to="/login" replace />;
}
