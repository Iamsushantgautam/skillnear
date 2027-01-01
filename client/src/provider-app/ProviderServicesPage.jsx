import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../utils/api';
import ProviderCatalogSelector from '../components/dashboard/ProviderCatalogSelector';
import DesktopHourlyOfferingsTab from '../components/dashboard/desktop/DesktopHourlyOfferingsTab';
import ErrorState from '../components/ui/ErrorState';
import { LoadingBoundary, SkeletonBlock } from '../components/ui/Skeleton';
import './ProviderServicesPricing.css';

const TABS = [
  { key: 'categories', label: 'Categories' },
  { key: 'rates', label: 'Hourly Rates' },
  { key: 'schedule', label: 'Schedule' },
];

/**
 * Provider PWA wrapper for Manage Profile → My Services & Pricing.
 * Fetches catalog categories ONCE and shares an in-memory cache of category
 * services/variants across Categories, Hourly Rates, and Schedule tabs.
 */
const ProviderServicesPage = ({ user }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'categories';
  const activeTab = TABS.some((t) => t.key === rawTab) ? rawTab : 'categories';
  const highlightService = searchParams.get('highlightService') || '';
  const highlightCategory = searchParams.get('highlightCategory') || '';
  const highlightSub = searchParams.get('highlightSub') || '';
  const highlightVar = searchParams.get('highlightVar') || '';
  const highlightTarget = useMemo(
    () =>
      highlightService
        ? {
            serviceId: highlightService,
            categorySlug: highlightCategory,
            subServiceId: highlightSub,
            variantId: highlightVar,
          }
        : null,
    [highlightService, highlightCategory, highlightSub, highlightVar]
  );

  const [categories, setCategories] = useState([]);
  const [catsLoading, setCatsLoading] = useState(true);
  const [catsError, setCatsError] = useState('');
  const categoryServicesCacheRef = useRef(new Map());

  const loadCategoriesOnce = useCallback(async () => {
    setCatsLoading(true);
    setCatsError('');
    try {
      const { data } = await api.get('/api/catalog/categories?includeEmpty=true');
      setCategories(Array.isArray(data?.categories) ? data.categories : []);
    } catch (err) {
      setCatsError(err?.response?.data?.message || 'Could not load service categories.');
    } finally {
      setCatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.token) loadCategoriesOnce();
  }, [user?.token, loadCategoriesOnce]);

  const handleSelectTab = (tabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('section', 'services');
    next.set('tab', tabKey);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="psp-scope">
      <div className="psp-header">
        <h2 className="psp-title">My Services &amp; Pricing</h2>
        <p className="psp-subtitle">
          Manage approved categories, hourly rates, booking modes, and weekly hours.
        </p>
      </div>

      <div className="psp-tabs" role="tablist" aria-label="Services and pricing sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeTab === t.key}
            className={`psp-tab${activeTab === t.key ? ' is-active' : ''}`}
            onClick={() => handleSelectTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {catsError ? (
        <ErrorState
          title="Unable to load categories"
          message={catsError}
          onRetry={loadCategoriesOnce}
        />
      ) : catsLoading ? (
        <LoadingBoundary loading label="Loading services and pricing" className="dash-stack">
          <SkeletonBlock className="psp-skeleton" />
          <SkeletonBlock className="psp-skeleton" />
          <SkeletonBlock className="psp-skeleton" />
        </LoadingBoundary>
      ) : (
        <>
          {activeTab === 'categories' && (
            <ProviderCatalogSelector
              user={user}
              compact
              embedded
              sharedCategories={categories}
              categoryServicesCacheRef={categoryServicesCacheRef}
              highlightTarget={highlightTarget}
            />
          )}
          {activeTab === 'rates' && (
            <DesktopHourlyOfferingsTab
              user={user}
              sharedCategories={categories}
              categoryServicesCacheRef={categoryServicesCacheRef}
              sectionMode="rates"
            />
          )}
          {activeTab === 'schedule' && (
            <DesktopHourlyOfferingsTab
              user={user}
              sharedCategories={categories}
              categoryServicesCacheRef={categoryServicesCacheRef}
              sectionMode="schedule"
            />
          )}
        </>
      )}
    </div>
  );
};

export default ProviderServicesPage;
