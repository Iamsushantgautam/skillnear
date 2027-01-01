import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { applyRouteSeo } from '../../utils/seo';

/**
 * Updates document title, description, robots directive, Open Graph tags,
 * and canonical URL cleanly on every route transition.
 */
const RouteSeoManager = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    applyRouteSeo(pathname);
  }, [pathname]);
  return null;
};

export default RouteSeoManager;
