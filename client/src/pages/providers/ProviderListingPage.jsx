import React, { useEffect, useState, useMemo } from 'react';
import { Link, useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import Button from '../../components/ui/Button';
import FilterSheet, { FilterTriggerButton } from '../../components/ui/FilterSheet';
import ProviderCard from '../../components/providers/ProviderCard';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Dropdown from '../../components/ui/Dropdown';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../../components/ui/Skeleton';
import { usePullRefreshHandler } from '../../utils/pullRefresh';
import '../../styles/Dashboard.css';
import '../../styles/ProviderMarketplace.css';

const ProviderListingPage = () => {
  const { categorySlug = 'all' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { userLocation } = useAuthStore();

  const [categories, setCategories] = useState([]);
  const [providers, setProviders] = useState([]);
  const [serviceGroups, setServiceGroups] = useState([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [filterOpen, setFilterOpen] = useState(false);
  const [draft, setDraft] = useState({
    category: categorySlug,
    q: '',
    locality: '',
    maxRate: '',
    verified: false,
    availableToday: false,
    sort: 'distance',
  });

  const serviceId = searchParams.get('service') || '';
  const subServiceId = searchParams.get('subService') || '';
  const q = searchParams.get('q') || '';
  const locality = searchParams.get('locality') || '';
  const maxRate = searchParams.get('maxRate') || '';
  const verified = searchParams.get('verified') === 'true';
  const availableToday = searchParams.get('availableToday') === 'true';
  const sort = searchParams.get('sort') || 'distance';
  const page = Number(searchParams.get('page') || '1') || 1;
  const activeCity = userLocation?.city || 'Lucknow';
  const userLat = userLocation?.lat;
  const userLng = userLocation?.lng;
  const userPincode = userLocation?.pincode || '';

  const requestParams = useMemo(() => {
    const p = new URLSearchParams();
    if (categorySlug && categorySlug !== 'all') p.set('category', categorySlug);
    if (serviceId) p.set('service', serviceId);
    if (serviceId && subServiceId) p.set('subService', subServiceId);
    if (q) p.set('q', q);
    if (locality) p.set('locality', locality);
    if (maxRate) p.set('maxRate', maxRate);
    if (verified) p.set('verified', 'true');
    if (availableToday) p.set('availableToday', 'true');
    if (sort) p.set('sort', sort);
    if (userPincode) p.set('pincode', userPincode);
    if (Number.isFinite(Number(userLat)) && Number.isFinite(Number(userLng)) && userLat != null && userLng != null) {
      p.set('lat', String(userLat));
      p.set('lng', String(userLng));
    }
    p.set('city', activeCity);
    p.set('page', String(page));
    p.set('limit', '12');
    return p.toString();
  }, [categorySlug, serviceId, subServiceId, q, locality, maxRate, verified, availableToday, sort, activeCity, userPincode, userLat, userLng, page]);

  const reqKey = `${requestParams}:${retryCount}`;
  const loading = loadedKey !== reqKey;

  useEffect(() => {
    const controller = new AbortController();
    api.get('/api/catalog/categories', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setCategories(Array.isArray(res.data?.categories) ? res.data.categories : []);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (categorySlug === 'all' || !serviceId) { setServiceGroups([]); return undefined; }
    const controller = new AbortController();
    api.get(`/api/catalog/categories/${encodeURIComponent(categorySlug)}/services`, { signal: controller.signal }).then((res) => { if (controller.signal.aborted) return; setServiceGroups((res.data?.serviceGroups || []).filter(g => !g.isConsultation && g.isActive !== false)); }).catch((err) => { if (controller.signal.aborted) return; setServiceGroups([]); });
    return () => controller.abort();
  }, [categorySlug, serviceId, retryCount]);

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/api/providers?${requestParams}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setProviders(Array.isArray(res.data?.providers) ? res.data.providers : []);
        setTotal(Number(res.data?.total || 0));
        setPages(Math.max(1, Number(res.data?.pages || 1)));
        setError('');
        setLoadedKey(reqKey);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setProviders([]);
        setError(err?.response?.data?.message || 'Unable to load providers.');
        setLoadedKey(reqKey);
      });
    return () => controller.abort();
  }, [requestParams, reqKey]);

  usePullRefreshHandler(async () => {
    try {
      const res = await api.get(`/api/providers?${requestParams}`);
      setProviders(Array.isArray(res.data?.providers) ? res.data.providers : []);
      setTotal(Number(res.data?.total || 0));
      setPages(Math.max(1, Number(res.data?.pages || 1)));
      setError('');
      setLoadedKey(reqKey);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load providers.');
    }
  });

  const updateFilter = (key, val) => {
    const next = new URLSearchParams(searchParams);
    if (val === '' || val === false || val === null) next.delete(key);
    else next.set(key, String(val));
    if (key === 'service') next.delete('subService');
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };



  const activeFilterCount = [
    categorySlug && categorySlug !== 'all',
    Boolean(q),
    Boolean(locality),
    Boolean(maxRate),
    verified,
    availableToday,
    sort !== 'distance',
  ].filter(Boolean).length;

  const openFilters = () => {
    setDraft({
      category: categorySlug || 'all',
      q,
      locality,
      maxRate,
      verified,
      availableToday,
      sort,
    });
    setFilterOpen(true);
  };

  const applyFilters = () => {
    const next = new URLSearchParams();
    if (serviceId && draft.category === categorySlug) { next.set('service', serviceId); if (subServiceId) next.set('subService', subServiceId); }
    if (draft.q.trim()) next.set('q', draft.q.trim());
    if (draft.locality.trim()) next.set('locality', draft.locality.trim());
    if (draft.maxRate) next.set('maxRate', String(draft.maxRate));
    if (draft.verified) next.set('verified', 'true');
    if (draft.availableToday) next.set('availableToday', 'true');
    if (draft.sort && draft.sort !== 'distance') next.set('sort', draft.sort);
    const qs = next.toString();
    navigate(`/providers/category/${draft.category || 'all'}${qs ? `?${qs}` : ''}`);
    setFilterOpen(false);
  };

  const resetFilters = () => {
    setDraft({
      category: 'all',
      q: '',
      locality: '',
      maxRate: '',
      verified: false,
      availableToday: false,
      sort: 'distance',
    });
    navigate('/providers/category/all');
    setFilterOpen(false);
  };

  const matchedCat = categories.find((c) => c.slug === categorySlug || c.categoryId === categorySlug);
  const selectedService = serviceGroups.find((g) => String(g.serviceGroupId || g._id) === serviceId);
  const selectedSub = selectedService?.subServices?.find(s => String(s.subServiceId) === subServiceId);
  const heading = selectedService ? `${selectedSub?.title || selectedService.title} professionals` : matchedCat ? `${matchedCat.name} professionals` : 'All hourly professionals';


  return (
    <div className="pm-page">
      <div className="pm-container" style={{ gap: 'var(--space-5)' }}>
        <div className="dash-page-header" style={{ borderBottom: 'none', paddingBottom: 0 }}>
          <div>
            <p className="dash-eyebrow">Find a Provider · {activeCity}</p>
            <h1 className="dash-title">{heading}</h1>
            {serviceId && categorySlug !== 'all' && <Button variant="ghost" size="sm" icon={<ArrowLeft size={14}/>} onClick={() => updateFilter('service', '')}>View all in category</Button>}
            <p className="dash-subtitle">
              {loading ? 'Searching available professionals…' : `${total} ${total === 1 ? 'professional' : 'professionals'} found`}
            </p>
          </div>
          <div className="dash-page-actions sn-filter-bar__group">
            <FilterTriggerButton
              activeCount={activeFilterCount}
              aria-expanded={filterOpen}
              onClick={openFilters}
            />
          </div>
        </div>

        <div>
          {error && !loading ? (
            <ErrorState title="Could not load providers" message={error} onRetry={() => setRetryCount((c) => c + 1)} />
          ) : loading ? (
            <LoadingBoundary loading label="Loading professionals" className="pm-provider-grid">
              {[1, 2, 3, 4].map((i) => (
                <ProviderCard key={i} loading />
              ))}
            </LoadingBoundary>
          ) : providers.length === 0 ? (
            <EmptyState
              title="No matching professionals"
              description="Try clearing a filter or broadening your hourly rate range."
              action={
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  View all providers
                </Button>
              }
            />
          ) : (
            <>
              <div className="pm-provider-grid">
                {providers.map((p) => (
                  <ProviderCard
                    key={p._id}
                    provider={p}
                  />
                ))}
              </div>

              {pages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 24 }}>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => updateFilter('page', page - 1)}
                  >
                    Previous
                  </Button>
                  <span style={{ alignSelf: 'center', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                    Page {page} of {pages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= pages}
                    onClick={() => updateFilter('page', page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <FilterSheet
          isOpen={filterOpen}
          onClose={() => setFilterOpen(false)}
          title="Filter professionals"
          subtitle={`Showing matches in ${activeCity}`}
          activeCount={activeFilterCount}
          onReset={resetFilters}
          onApply={applyFilters}
          resetLabel="Reset filters"
          applyLabel="Apply filters"
        >
          <div className="sn-filter-field">
            <label htmlFor="pf-cat" className="sn-filter-label">Category</label>
            <Dropdown
              id="pf-cat"
              value={draft.category}
              onChange={(val) => setDraft((prev) => ({ ...prev, category: val }))}
              options={[
                { value: 'all', label: 'All categories' },
                ...categories.map((cat) => ({
                  value: String(cat.slug || cat.categoryId),
                  label: cat.name,
                })),
              ]}
            />
          </div>

          <div className="sn-filter-field">
            <label htmlFor="pf-sort" className="sn-filter-label">Sort by</label>
            <Dropdown
              id="pf-sort"
              value={draft.sort}
              onChange={(val) => setDraft((prev) => ({ ...prev, sort: val }))}
              options={[
                { value: 'distance', label: 'Nearest first' },
                { value: 'rating', label: 'Highest rated' },
                { value: 'price_asc', label: 'Hourly rate: Low to high' },
                { value: 'price_desc', label: 'Hourly rate: High to low' },
                { value: 'relevance', label: 'Relevance' },
              ]}
            />

          </div>

          <div className="sn-filter-field">
            <label htmlFor="pf-q" className="sn-filter-label">Search</label>
            <input
              id="pf-q"
              type="search"
              className="dash-input"
              placeholder="Name or skill…"
              value={draft.q}
              onChange={(e) => setDraft((prev) => ({ ...prev, q: e.target.value }))}
            />
          </div>

          <div className="sn-filter-field">
            <label htmlFor="pf-loc" className="sn-filter-label">Locality</label>
            <input
              id="pf-loc"
              type="text"
              className="dash-input"
              placeholder="e.g. Gomti Nagar"
              value={draft.locality}
              onChange={(e) => setDraft((prev) => ({ ...prev, locality: e.target.value }))}
            />
          </div>

          <div className="sn-filter-field">
            <label htmlFor="pf-budget" className="sn-filter-label">Max hourly rate (₹)</label>
            <input
              id="pf-budget"
              type="number"
              min="50"
              step="50"
              className="dash-input"
              placeholder="e.g. 500"
              value={draft.maxRate}
              onChange={(e) => setDraft((prev) => ({ ...prev, maxRate: e.target.value }))}
            />
          </div>

          <div className="sn-filter-toggles">
            <label className="checkbox-row checkbox-row--compact">
              <input
                type="checkbox"
                checked={draft.verified}
                onChange={(e) => setDraft((prev) => ({ ...prev, verified: e.target.checked }))}
              />
              <span>Verified only</span>
            </label>

            <label className="checkbox-row checkbox-row--compact">
              <input
                type="checkbox"
                checked={draft.availableToday}
                onChange={(e) => setDraft((prev) => ({ ...prev, availableToday: e.target.checked }))}
              />
              <span>Available today</span>
            </label>
          </div>
        </FilterSheet>
      </div>
    </div>
  );
};

export default ProviderListingPage;
