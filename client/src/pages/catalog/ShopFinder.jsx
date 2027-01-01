import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { MapPin, Store, Search, Navigation, ArrowRight, ExternalLink, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { getCategoryPath } from '../../utils/catalog';
import { getMatchedServiceArtwork } from '../../utils/serviceArtwork';
import { DEFAULT_LOCATION } from '../../config/launchCity';
import { getDistanceKm } from '../../utils/geo';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Button from '../../components/ui/Button';
import Dropdown from '../../components/ui/Dropdown';
import {
  LoadingBoundary,
  SkeletonIcon,
  SkeletonMedia,
  SkeletonText,
} from '../../components/ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';
import ShopGalleryModal from '../../components/shops/ShopGalleryModal';
import '../../styles/ProductPages.css';

const ShopDiscoveryCard = ({ shop = null, distanceKm = null, onOpenGallery, loading }) => {
  const isLoading = useSkeleton(loading);
  if (isLoading || !shop) {
    return (
      <article className="sf-card sn-skel-card--loading" aria-hidden="true">
        <div className="sf-card__media">
          <SkeletonMedia loading width="100%" height="100%" radius={0} className="sf-card__img" />
        </div>
        <div className="sf-card__body">
          <div className="sf-card__cat-row">
            <SkeletonText loading width={72} height={12} />
            <SkeletonText loading width={42} height={12} />
          </div>
          <SkeletonText loading width="74%" height={17} />
          <p className="sf-card__meta">
            <SkeletonIcon loading size={15} />
            <SkeletonText loading width="82%" height={13} />
          </p>
          <p className="sf-card__meta">
            <SkeletonIcon loading size={15} />
            <SkeletonText loading width="52%" height={13} />
          </p>
          <div className="sf-card__footer sf-card__links">
            <SkeletonText loading width={92} height={14} />
            <SkeletonText loading width={74} height={14} />
          </div>
        </div>
      </article>
    );
  }

  const fallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    shop.title || 'Shop'
  )}&background=f7f7f7&color=000000&size=400`;
  const shopImages = Array.isArray(shop.images) ? shop.images.filter(Boolean) : [];
  const cover = shopImages[0] || getMatchedServiceArtwork(shop) || fallback;
  const directionsUrl = getDirectionsUrl(shop);
  const distanceLabel = formatDistance(distanceKm);
  const fullAddress = [
    shop.location?.address,
    shop.shopDetails?.area,
    shop.location?.city,
    shop.location?.zipCode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <article className="sf-card">
      <div className="sf-card__media">
        {shopImages.length > 1 ? (
          <button
            type="button"
            className="sf-card__media-btn"
            aria-label={`View all ${shopImages.length} photos of ${shop.title}`}
            onClick={() => onOpenGallery?.(shop)}
          >
            <img
              src={cover}
              alt={shop.title}
              loading="lazy"
              className="sf-card__img"
              onError={(e) => {
                e.currentTarget.src = fallback;
              }}
            />
            <span className="sf-card__photo-count">1/{shopImages.length}</span>
          </button>
        ) : (
          <img
            src={cover}
            alt={shop.title}
            loading="lazy"
            className="sf-card__img"
            onError={(e) => {
              e.currentTarget.src = fallback;
            }}
          />
        )}
      </div>
      <div className="sf-card__body">
        <div className="sf-card__cat-row">
          {shop.category && <span className="sf-card__cat">{shop.category}</span>}
          {distanceLabel && <span className="sf-card__distance">{distanceLabel}</span>}
        </div>
        <h2 className="sf-card__title">{shop.title}</h2>
        <p className="sf-card__meta">
          <MapPin size={15} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{fullAddress || 'Address not listed'}</span>
        </p>
        {shop.provider?.name && (
          <p className="sf-card__meta">
            <Store size={15} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{shop.provider.name}</span>
          </p>
        )}
        <div className="sf-card__footer sf-card__links">
          <Link to={getCategoryPath(shop.category, shop._id)} className="sf-card__link">
            <span>View services</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-card__directions"
              aria-label={`Get Google Maps directions to ${shop.title}`}
            >
              <span>Directions</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </article>
  );
};

const RADIUS_OPTIONS = [2, 5, 10, 20, 50];

const getShopCoords = (shop) => {
  const lat =
    shop.geoCoordinates?.coordinates?.[1] ??
    shop.location?.coordinates?.lat ??
    shop.location?.lat ??
    null;
  const lng =
    shop.geoCoordinates?.coordinates?.[0] ??
    shop.location?.coordinates?.lng ??
    shop.location?.lng ??
    null;
  if (!lat || !lng) return null;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
  if (Math.abs(latNum) < 0.0001 && Math.abs(lngNum) < 0.0001) return null;
  return { lat: latNum, lng: lngNum };
};

const getDirectionsUrl = (shop) => {
  const coords = getShopCoords(shop);
  if (coords) {
    return `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`;
  }
  const addressQuery = [
    shop.title,
    shop.location?.address,
    shop.shopDetails?.area,
    shop.location?.city,
    shop.location?.zipCode,
  ]
    .filter(Boolean)
    .join(', ');
  return addressQuery
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addressQuery)}`
    : '';
};

const formatDistance = (km) => {
  if (!Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(50, Math.round(km * 1000 / 50) * 50)} m away`;
  return `${km.toFixed(1)} km away`;
};

const ShopFinder = () => {
  const { userLocation } = useAuthStore();
  const searchInputRef = useRef(null);

  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [userCoords, setUserCoords] = useState(null);
  const [isNearMeMode, setIsNearMeMode] = useState(false);
  const [searchRadius, setSearchRadius] = useState(5);
  const [reloadTick, setReloadTick] = useState(0);
  const [galleryShop, setGalleryShop] = useState(null);

  const selectedCity = userLocation?.city || DEFAULT_LOCATION.city;
  const selectedPincode = userLocation?.pincode || '';

  const loadShops = useCallback(async (signal) => {
    setLoading(true);
    setFetchError('');
    try {
      const { data } = await api.get('/api/services?businessType=shop', { signal });
      if (!signal?.aborted) {
        const onlyApprovedShops = (Array.isArray(data) ? data : []).filter(
          (s) => s && s.businessType === 'shop' && s.isActive !== false && s.isApproved !== false
        );
        setShops(onlyApprovedShops);
      }
    } catch (error) {
      if (signal?.aborted || error.code === 'ERR_CANCELED') return;
      setFetchError(error.response?.data?.message || 'Could not load local shops right now.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadShops(controller.signal);
    return () => controller.abort();
  }, [loadShops, reloadTick]);

  // Smoothly focus search input when expanded
  useEffect(() => {
    if (!searchExpanded) return undefined;
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(id);
  }, [searchExpanded]);

  const { filteredShops, locationIndicator } = useMemo(() => {
    if (loading) return { filteredShops: [], locationIndicator: selectedCity };

    const query = searchQuery.toLowerCase().trim();
    const extractedPincode = query.match(/\b\d{6}\b/)?.[0];
    const textQuery = query.replace(/\b\d{6}\b/, '').trim();

    const searchPool = shops
      .filter((shop) => {
        if (!textQuery) return true;
        return (
          String(shop.title || '').toLowerCase().includes(textQuery) ||
          String(shop.category || '').toLowerCase().includes(textQuery) ||
          String(shop.shopDetails?.area || '').toLowerCase().includes(textQuery)
        );
      })
      .map((shop) => {
        const coords = getShopCoords(shop);
        const distanceKm =
          userCoords && coords
            ? getDistanceKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng)
            : Infinity;
        return { shop, distanceKm };
      });

    if (isNearMeMode && userCoords) {
      const withinRadius = searchPool
        .filter((entry) => entry.distanceKm <= searchRadius)
        .sort((a, b) => a.distanceKm - b.distanceKm);

      if (withinRadius.length > 0) {
        return {
          filteredShops: withinRadius,
          locationIndicator: `Within ${searchRadius} km of your location`,
        };
      }

      const sortedByDistance = [...searchPool].sort((a, b) => a.distanceKm - b.distanceKm);

      return {
        filteredShops: sortedByDistance,
        locationIndicator: `Closest matches near you (none within ${searchRadius} km)`,
      };
    }

    const targetPincode = extractedPincode || selectedPincode;
    if (targetPincode) {
      const byPincode = searchPool.filter(
        ({ shop: s }) =>
          s.location?.zipCode === targetPincode ||
          (Array.isArray(s.coveragePincodes) && s.coveragePincodes.includes(targetPincode))
      );
      if (byPincode.length > 0) {
        return {
          filteredShops: byPincode,
          locationIndicator: `${selectedCity} · ${targetPincode}`,
        };
      }
    }

    if (selectedCity && selectedCity !== 'All of India') {
      const byCity = searchPool.filter(
        ({ shop: s }) => String(s.location?.city || '').toLowerCase() === selectedCity.toLowerCase()
      );
      if (byCity.length > 0) {
        return {
          filteredShops: byCity,
          locationIndicator: selectedCity,
        };
      }
    }

    return {
      filteredShops: searchPool,
      locationIndicator: DEFAULT_LOCATION.city,
    };
  }, [shops, searchQuery, selectedCity, selectedPincode, userCoords, isNearMeMode, searchRadius, loading]);

  const handleNearMe = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setUserCoords({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setIsNearMeMode(true);
      },
      () => {
        toast.error('Allow location access to find shops near you.');
      }
    );
  };

  const handleCollapseOrClear = () => {
    if (searchQuery) {
      setSearchQuery('');
      searchInputRef.current?.focus();
      return;
    }
    setSearchExpanded(false);
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setSearchQuery('');
      setSearchExpanded(false);
    }
  };

  return (
    <div className="container sf-page">
      <header className="sf-top">
        <div className="sf-heading-group">
          <h1 className="sf-title">Nearby Shops</h1>
          <p className="sf-location-line">
            <MapPin size={14} aria-hidden="true" />
            <span>{locationIndicator}</span>
          </p>
        </div>

        <div className="sf-actions">
          <form
            className={`sf-search-expand${searchExpanded ? ' is-open' : ''}`}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (!searchExpanded) setSearchExpanded(true);
            }}
          >
            <button
              type="button"
              className="sf-search-trigger"
              aria-label={searchExpanded ? 'Search shops' : 'Open search'}
              aria-expanded={searchExpanded}
              onClick={() => {
                if (!searchExpanded) setSearchExpanded(true);
                else searchInputRef.current?.focus();
              }}
            >
              <Search size={17} strokeWidth={1.9} aria-hidden="true" />
            </button>

            <label htmlFor="shop-finder-search" className="visually-hidden">
              Search shops by name, category, or pincode
            </label>
            <input
              ref={searchInputRef}
              id="shop-finder-search"
              type="search"
              className="sf-search-input"
              placeholder="Name, category, or PIN"
              value={searchQuery}
              tabIndex={searchExpanded ? 0 : -1}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
            />

            <button
              type="button"
              className="sf-search-close"
              aria-label={searchQuery ? 'Clear search' : 'Close search'}
              tabIndex={searchExpanded ? 0 : -1}
              onClick={handleCollapseOrClear}
            >
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </form>

          {isNearMeMode && (
            <>
              <label htmlFor="shop-radius" className="visually-hidden">Search radius</label>
              <Dropdown
                id="shop-radius"
                size="sm"
                triggerClassName="sf-radius-select"
                value={String(searchRadius)}
                onChange={(val) => setSearchRadius(Number(val))}
                ariaLabel="Search radius"
                options={RADIUS_OPTIONS.map((km) => ({
                  value: String(km),
                  label: `${km} km`,
                }))}
              />
            </>
          )}

          <Button
            variant={isNearMeMode ? 'primary' : 'outline'}
            size="sm"
            className="sf-action-btn"
            onClick={handleNearMe}
          >
            <Navigation size={15} aria-hidden="true" />
            <span>{isNearMeMode ? `${searchRadius} km` : 'Near me'}</span>
          </Button>
        </div>
      </header>

      <div id="shop-finder-results" className="sf-results-wrap">
        {!loading && !fetchError && (
          <div className="sf-results-bar">
            <span className="sf-count">
              {filteredShops.length} {filteredShops.length === 1 ? 'shop' : 'shops'}
            </span>
          </div>
        )}

        {fetchError ? (
          <ErrorState
            title="Could not load shops"
            message={fetchError}
            onRetry={() => setReloadTick((t) => t + 1)}
          />
        ) : loading ? (
          <LoadingBoundary loading label="Loading nearby shops" className="sf-grid">
            {Array.from({ length: 6 }).map((_, idx) => (
              <ShopDiscoveryCard key={idx} loading />
            ))}
          </LoadingBoundary>
        ) : filteredShops.length === 0 ? (
          <EmptyState
            icon={Store}
            title="No shops found"
            description={
              searchQuery
                ? `No shops matched "${searchQuery}" in ${selectedCity}.`
                : `No approved shops are listed in ${selectedCity} yet.`
            }
            action={
              searchQuery ? (
                <Button variant="outline" onClick={() => setSearchQuery('')}>
                  Clear search
                </Button>
              ) : (
                <Link to="/" className="sn-btn sn-btn--primary">
                  Browse categories
                </Link>
              )
            }
          />
        ) : (
          <div className="sf-grid">
            {filteredShops.map(({ shop, distanceKm }) => (
              <ShopDiscoveryCard
                key={shop._id}
                shop={shop}
                distanceKm={distanceKm}
                onOpenGallery={setGalleryShop}
              />
            ))}
          </div>
        )}
      </div>

      {galleryShop && (
        <ShopGalleryModal shop={galleryShop} onClose={() => setGalleryShop(null)} />
      )}
    </div>
  );
};

export default ShopFinder;
