import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useAuthStore from '../../store/useAuthStore';
import {
  resolveLegacyDashboardTarget,
  navigateToAppTarget,
} from '../../utils/routes';
import PageLoader from '../../components/PageLoader';

/**
 * Minimal compatibility redirect ONLY for old `/dashboard` bookmarks & links.
 * Contains zero legacy dashboard UI or data fetching.
 */
const LegacyDashboardRedirect = () => {
  const { search } = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    const target = resolveLegacyDashboardTarget(search, user);
    navigateToAppTarget(navigate, target, { replace: true });
  }, [search, user, navigate]);

  return <PageLoader />;
};

export default LegacyDashboardRedirect;
