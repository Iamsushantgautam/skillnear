import React, { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import api from '../../utils/api';
import { getCategoryPath, getServiceCategorySlug } from '../../utils/catalog';
import PageLoader from '../PageLoader';

/**
 * Handles legacy /services/:id bookmarks by resolving the real category from
 * the backend and redirecting to the dynamic category-driven ServiceOptionsPage.
 */
const LegacyServiceRedirect = () => {
  const { id } = useParams();
  const [target, setTarget] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/api/services/${id}`)
      .then(({ data }) => {
        if (!cancelled) {
          setTarget(getCategoryPath(getServiceCategorySlug(data), data?._id || id));
        }
      })
      .catch(() => {
        if (!cancelled) setTarget('/');
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (!target) return <PageLoader />;
  return <Navigate to={target} replace />;
};

export default LegacyServiceRedirect;
