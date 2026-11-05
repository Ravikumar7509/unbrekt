import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';

/** Protects Super-Admin routes against unauthenticated or unauthorized access. */
export default function AdminRoute() {
  const { user, isLoggedIn, loading } = useAuth();

  if (loading) {
    return <FullPageSpinner />;
  }

  if (!isLoggedIn) {
    return <Navigate to="/login" replace />;
  }

  const isSuperAdminEmail = user?.email.toLowerCase() === 'satyaravi612@gmail.com';
  if (user?.role !== 'admin' && !isSuperAdminEmail) {
    return <Navigate to="/app" replace />;
  }

  return <Outlet />;
}
