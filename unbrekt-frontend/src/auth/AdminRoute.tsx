import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { siteConfig } from '../config/site';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';
import { ForbiddenPage } from '../shared/ui/ErrorPages';

/** Protects Super-Admin routes against unauthenticated or unauthorized access. */
export default function AdminRoute() {
  const { user, isLoggedIn, loading } = useAuth();

  if (loading) {
    return <FullPageSpinner />;
  }

  if (!isLoggedIn) {
    return <Navigate to="/login" replace />;
  }

  const isSuperAdminEmail =
    user?.email.toLowerCase() === siteConfig.adminEmail.toLowerCase();
  if (user?.role !== 'admin' && !isSuperAdminEmail) {
    return <ForbiddenPage />;
  }

  return <Outlet />;
}
