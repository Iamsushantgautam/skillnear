import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, ArrowRight, LayoutGrid } from 'lucide-react';
import { resolveAsset } from '../../utils/assetResolver';
import api from '../../utils/api';

const BANNER_TECH_IMG_ID = 'ast_c1a43eca7a3d';
const DESKTOP_HERO_CLEANING_ID = 'ast_0d63f254b375';
import Button from '../../components/ui/Button';
import SectionHeader from '../../components/ui/SectionHeader';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../../components/ui/Skeleton';
import { normalizeAssetSrc } from '../../utils/homeCatalog';
import { usePullRefreshHandler } from '../../utils/pullRefresh';
import '../../styles/Dashboard.css';
import '../../styles/ProviderMarketplace.css';

const fetchProvidersHome = async (signal) => {
  try {
    const [{ data }, config] = await Promise.all([api.get('/api/providers/home', { signal }), api.get('/api/catalog/manual-pickup-config', { signal }).catch(() => null)]);
    return { data: { ...data, manualConfig: config?.data || null }, error: '' };
  } catch (err) {
    if (err?.code === 'ERR_CANCELED') return { canceled: true };
    return {
      data: null,
      error: err?.response?.data?.message || 'Unable to load providers right now.',
    };
  }
};

const FindProvidersHome = () => {
  const navigate = useNavigate();
  const [payload, setPayload] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [loadedKey, setLoadedKey] = useState(-1);
  const [error, setError] = useState('');
  const [searchText, setSearchText] = useState('');

  const loading = loadedKey !== retryCount;

  useEffect(() => {
    const controller = new AbortController();
    fetchProvidersHome(controller.signal).then((res) => {
      if (res.canceled || controller.signal.aborted) return;
      setPayload(res.data);
      setError(res.error);
      setLoadedKey(retryCount);
    });
    return () => controller.abort();
  }, [retryCount]);

  usePullRefreshHandler(async () => {
    const res = await fetchProvidersHome();
    if (res.canceled) return;
    if (res.data) setPayload(res.data);
    setError(res.error);
    setLoadedKey(retryCount);
  });

  const handleSearch = (e) => {
    e.preventDefault();
    const q = searchText.trim();
    navigate(q ? `/providers/category/all?q=${encodeURIComponent(q)}` : '/providers/category/all');
  };

  const config = payload?.manualConfig;
  const categories = config ? config.primary || [] : payload?.categories || [];
  const tileKey = cat => [cat.categoryId || cat._id || cat.slug, cat.serviceId, cat.subServiceId].filter(Boolean).join(':');
  const tilePath = cat => { const params = new URLSearchParams(); if(cat.serviceId) params.set('service', cat.serviceId); if(cat.subServiceId) params.set('subService',cat.subServiceId); return '/providers/category/' + encodeURIComponent(cat.slug) + (params.size ? '?' + params : ''); };
  const mobileCategories = categories;

  return (
    <div className="pm-page">
      <div className="pm-container">
        <section className="pm-mobile-banner" aria-label="Find trusted professionals">
          <div className="pm-mobile-banner__copy">
            <h1 className="pm-mobile-banner__title">Quality Services You Can Trust</h1>
            <p className="pm-mobile-banner__sub">Verified professionals at your service.</p>
          </div>
          <img
            src={resolveAsset(BANNER_TECH_IMG_ID)}
            alt="Verified home service professional"
            className="pm-mobile-banner__art"
            loading="eager"
          />
        </section>

        <section className="pm-hero pm-hero--desktop" aria-label="Find a provider">
          <div>
            <p className="pm-hero__eyebrow">Hourly marketplace · {payload?.city || 'Lucknow'}</p>
            <h1 className="pm-hero__title">Find trusted professionals near you</h1>
            <p className="pm-hero__desc">
              Compare local pros by hourly rate, experience, and real reviews—then book the exact person you choose.
            </p>

            <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8, maxWidth: 440, marginBottom: 16 }}>
              <input
                type="search"
                className="dash-input"
                placeholder="Search plumbers, electricians, cleaners…"
                aria-label="Search professionals"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <Button type="submit" variant="primary" icon={<Search size={15} aria-hidden="true" />}>
                Search
              </Button>
            </form>

            <div className="pm-hero__actions">
              <Link to="/providers/category/all" style={{ textDecoration: 'none' }}>
                <Button variant="outline" size="sm" icon={<ArrowRight size={14} aria-hidden="true" />}>
                  Browse all providers
                </Button>
              </Link>
              <Link to="/" style={{ textDecoration: 'none' }}>
                <Button variant="ghost" size="sm">Switch to fixed-price services</Button>
              </Link>
            </div>
          </div>

          <div className="pm-hero__media">
            <img
              src={resolveAsset(DESKTOP_HERO_CLEANING_ID)}
              alt="Local home service professional"
              className="pm-hero__img"
              loading="eager"
            />
          </div>
        </section>

        {error && !loading && (
          <ErrorState
            title="Could not load providers"
            message={error}
            onRetry={() => setRetryCount((c) => c + 1)}
          />
        )}

        {(categories.length > 0 || loading) && (
          <section className="pm-cat-section" aria-label="Browse by category">
            <div className="pm-cat-header-desktop">
              <SectionHeader
                title={config?.primaryTitle ?? "Browse by category"}
                subtitle={config?.primarySubtitle ?? "Pick a trade to compare professionals charging per hour"}
              />
            </div>

            <div className="pm-cat-header-mobile">
              <h2 className="pm-cat-header-mobile__title">{config?.mobileTitle ?? 'Popular Services'}</h2>
            </div>

            <div className="pm-cat-grid pm-cat-grid--desktop">
              {categories.map((cat) => (
                <Link
                  key={tileKey(cat)}
                  to={tilePath(cat)}
                  className="pm-cat-tile"
                >
                  <span className="pm-cat-tile__media">
                    {cat.image ? (
                      <img src={normalizeAssetSrc(cat.image)} alt="" loading="lazy" />
                    ) : null}
                  </span>
                  <span className="pm-cat-tile__label">{cat.label || cat.name}</span>
                </Link>
              ))}
            </div>

            <LoadingBoundary
              loading={loading && categories.length === 0}
              label="Loading categories"
              className="pm-cat-grid-mobile"
            >
              {loading && categories.length === 0
                ? Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="pm-mob-cat sn-skel-card--loading" aria-hidden="true">
                      <span className="pm-mob-cat__box">
                        <SkeletonMedia loading width="100%" height="100%" radius={12} />
                      </span>
                      <span className="pm-mob-cat__label" style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
                        <SkeletonText loading width="74%" height={11} />
                      </span>
                    </div>
                  ))
                : (
                  <>
                    {mobileCategories.map((cat) => (
                      <Link
                        key={tileKey(cat)}
                        to={tilePath(cat)}
                        className="pm-mob-cat"
                      >
                        <span className="pm-mob-cat__box">
                          {cat.image ? (
                            <img src={normalizeAssetSrc(cat.image)} alt="" loading="lazy" />
                          ) : (
                            <LayoutGrid size={24} color="#000000" strokeWidth={1.9} aria-hidden="true" />
                          )}
                        </span>
                        <span className="pm-mob-cat__label">{cat.label || cat.name}</span>
                      </Link>
                    ))}
                  </>
                )}
            </LoadingBoundary>

            <Link to="/providers/category/all" className="pm-mobile-cta">
              Find a Provider
            </Link>
          </section>
        )}
      </div>
    </div>
  );
};

export default FindProvidersHome;
