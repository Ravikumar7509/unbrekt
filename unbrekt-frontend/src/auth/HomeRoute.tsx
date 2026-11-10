import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import LandingPage from '../landing/LandingPage';
import { FullPageSpinner } from '../shared/ui/FullPageSpinner';

/**
 * Root `/` route controller:
 * - Unauthenticated visitors & search crawlers immediately see the Landing Page.
 * - Authenticated users are routed directly to `/app` (Dashboard) without flashing the Landing Page.
 * - Optional `/?landing=1` query lets logged-in users explicitly preview the Landing Page if needed.
 */
export default function HomeRoute() {
  const { isLoggedIn, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const forceLanding = searchParams.get('landing') === '1';

  if (loading && !forceLanding) {
    return <FullPageSpinner />;
  }

  if (isLoggedIn && !forceLanding) {
    return <Navigate to="/app" replace />;
  }

  return <LandingPage />;
}
