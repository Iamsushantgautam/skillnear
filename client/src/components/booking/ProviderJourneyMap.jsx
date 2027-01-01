import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import { LocateFixed, MapPin, Navigation, RefreshCw } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  isValidGeoCoord,
  haversineDistanceKm,
  formatDistanceKm,
  formatEtaMinutes,
  formatLocationFreshness,
} from '../../utils/journeyMetrics';

const DEFAULT_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const configuredTileUrl = String(import.meta.env.VITE_MAP_TILE_URL || '').trim();
const TILE_URL = configuredTileUrl || DEFAULT_TILE_URL;
const TILE_ATTRIBUTION =
  String(import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '').trim() || DEFAULT_TILE_ATTRIBUTION;
const HAS_INVALID_TILE_CONFIG =
  Boolean(configuredTileUrl) && /YOUR_API_KEY|API_KEY_HERE|\{apiKey\}|\{key\}/i.test(configuredTileUrl);

const customerIcon = L.divIcon({
  className: 'pfind-map-pin-wrap',
  html: '<span class="pfind-map-pin pfind-map-pin--customer" aria-label="Service location"><span class="pfind-map-pin__dot"></span></span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

const providerIcon = L.divIcon({
  className: 'pfind-map-pin-wrap',
  html: '<span class="pfind-map-pin pfind-map-pin--provider" aria-label="Assigned provider"><span class="pfind-map-pin__core"></span></span>',
  iconSize: [32, 32],
  iconAnchor: [16, 16],
});

const MapBoundsController = ({ customerPos, providerPos, fitTrigger }) => {
  const map = useMap();
  const lastFitCountRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);
    const handleResize = () => {
      map.invalidateSize();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', handleResize);
    };
  }, [map]);

  useEffect(() => {
    const points = [];
    if (customerPos) points.push([customerPos.lat, customerPos.lng]);
    if (providerPos) points.push([providerPos.lat, providerPos.lng]);
    if (points.length === 0) return;

    // Fit immediately when first rendered AND automatically re-fit when transitioning 1 -> 2 markers
    const shouldRefit =
      lastFitCountRef.current === 0 ||
      points.length !== lastFitCountRef.current ||
      fitTrigger > 0;
    if (!shouldRefit) return;

    const animate = lastFitCountRef.current > 0;
    if (points.length === 2) {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16, animate });
    } else {
      map.setView(points[0], 15, { animate });
    }
    lastFitCountRef.current = points.length;
  }, [map, customerPos, providerPos, fitTrigger]);

  return null;
};

const ProviderJourneyMap = ({
  address,
  providerLocation,
  providerName = 'Assigned provider',
  nowMs = 0,
}) => {
  const customerPos = useMemo(() => {
    if (!address || !isValidGeoCoord(address.lat, address.lng)) return null;
    return { lat: Number(address.lat), lng: Number(address.lng) };
  }, [address]);

  const providerPos = useMemo(() => {
    if (!providerLocation || !isValidGeoCoord(providerLocation.lat, providerLocation.lng)) {
      return null;
    }
    return {
      lat: Number(providerLocation.lat),
      lng: Number(providerLocation.lng),
      updatedAt: providerLocation.updatedAt || null,
    };
  }, [providerLocation]);

  const [routeState, setRouteState] = useState({
    key: '',
    coords: null,
    distanceKm: null,
    etaMinutes: null,
    failed: false,
  });
  const [fitTrigger, setFitTrigger] = useState(0);
  const [tileRetry, setTileRetry] = useState(0);
  const tileKey = `${TILE_URL}#${tileRetry}`;
  const [tileStatus, setTileStatus] = useState({ key: tileKey, loaded: 0, errors: 0 });
  const lastFetchedFromRef = useRef(null);

  const straightLineKm = useMemo(() => {
    if (!customerPos || !providerPos) return null;
    return haversineDistanceKm(providerPos, customerPos);
  }, [customerPos, providerPos]);

  useEffect(() => {
    if (!customerPos || !providerPos) return undefined;

    const prev = lastFetchedFromRef.current;
    if (prev) {
      const movedKm = haversineDistanceKm(prev, providerPos);
      if (movedKm !== null && movedKm < 0.03) {
        return undefined;
      }
    }

    const reqKey = `${providerPos.lat.toFixed(4)},${providerPos.lng.toFixed(4)}->${customerPos.lat.toFixed(4)},${customerPos.lng.toFixed(4)}`;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    const url = `https://router.project-osrm.org/route/v1/driving/${providerPos.lng},${providerPos.lat};${customerPos.lng},${customerPos.lat}?overview=full&geometries=geojson`;

    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Route unavailable');
        return res.json();
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        const route = Array.isArray(data?.routes) ? data.routes[0] : null;
        const rawCoords = route?.geometry?.coordinates;
        if (!route || !Array.isArray(rawCoords) || rawCoords.length < 2) {
          setRouteState({ key: reqKey, coords: null, distanceKm: null, etaMinutes: null, failed: true });
          return;
        }
        const latLngs = rawCoords
          .filter((pair) => Array.isArray(pair) && isValidGeoCoord(pair[1], pair[0]))
          .map((pair) => [Number(pair[1]), Number(pair[0])]);
        lastFetchedFromRef.current = { lat: providerPos.lat, lng: providerPos.lng };
        setRouteState({
          key: reqKey,
          coords: latLngs.length >= 2 ? latLngs : null,
          distanceKm: Number.isFinite(Number(route.distance)) ? Number(route.distance) / 1000 : null,
          etaMinutes: Number.isFinite(Number(route.duration)) ? Number(route.duration) / 60 : null,
          failed: false,
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRouteState({ key: reqKey, coords: null, distanceKm: null, etaMinutes: null, failed: true });
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [customerPos, providerPos]);

  const tileHandlers = useMemo(
    () => ({
      tileload: () => {
        setTileStatus((prev) =>
          prev.key === tileKey
            ? { key: tileKey, loaded: prev.loaded + 1, errors: 0 }
            : { key: tileKey, loaded: 1, errors: 0 }
        );
      },
      tileerror: () => {
        setTileStatus((prev) =>
          prev.key === tileKey
            ? { key: tileKey, loaded: prev.loaded, errors: prev.errors + 1 }
            : { key: tileKey, loaded: 0, errors: 1 }
        );
      },
    }),
    [tileKey]
  );

  const showTileFallback =
    HAS_INVALID_TILE_CONFIG ||
    (tileStatus.key === tileKey && tileStatus.loaded === 0 && tileStatus.errors >= 4);

  const hasRoadRoute =
    Boolean(customerPos && providerPos) &&
    !routeState.failed &&
    Array.isArray(routeState.coords) &&
    routeState.coords.length >= 2;

  const displayDistanceKm = hasRoadRoute
    ? routeState.distanceKm
    : straightLineKm;
  const distanceLabel = formatDistanceKm(displayDistanceKm);
  const etaLabel = hasRoadRoute ? formatEtaMinutes(routeState.etaMinutes) : '';
  const freshness = nowMs > 0 ? formatLocationFreshness(providerPos?.updatedAt, nowMs) : { label: '', isStale: false };

  const addressSummary = [address?.locality, address?.city || 'Lucknow']
    .filter(Boolean)
    .join(', ');

  if (!customerPos && !providerPos) {
    return (
      <section className="pfind-journey" aria-label="Journey tracking">
        <div className="pfind-journey__empty">
          <MapPin size={20} aria-hidden="true" />
          <div>
            <p className="pfind-journey__empty-title">Live map unavailable</p>
            <p className="pfind-journey__empty-sub">
              Exact map coordinates are not available for this booking yet.
              {addressSummary ? ` Service area: ${addressSummary}.` : ''}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const initialCenter = customerPos
    ? [customerPos.lat, customerPos.lng]
    : [providerPos.lat, providerPos.lng];

  return (
    <section className="pfind-journey" aria-label="Journey tracking">
      <div className="pfind-journey__map-wrap">
        {!HAS_INVALID_TILE_CONFIG && (
          <MapContainer
            center={initialCenter}
            zoom={15}
            scrollWheelZoom={false}
            attributionControl={true}
            className="pfind-journey__map"
          >
            <TileLayer
              key={tileKey}
              url={TILE_URL}
              attribution={TILE_ATTRIBUTION}
              eventHandlers={tileHandlers}
            />
            <MapBoundsController
              customerPos={customerPos}
              providerPos={providerPos}
              fitTrigger={fitTrigger}
            />
            {hasRoadRoute && (
              <Polyline
                positions={routeState.coords}
                pathOptions={{ color: '#0f0f0f', weight: 3.5, opacity: 0.9 }}
              />
            )}
            {!hasRoadRoute && customerPos && providerPos && (
              <Polyline
                positions={[
                  [providerPos.lat, providerPos.lng],
                  [customerPos.lat, customerPos.lng],
                ]}
                pathOptions={{ color: '#525252', weight: 2.5, opacity: 0.75, dashArray: '6 8' }}
              />
            )}
            {customerPos && (
              <Marker position={[customerPos.lat, customerPos.lng]} icon={customerIcon} />
            )}
            {providerPos && (
              <Marker position={[providerPos.lat, providerPos.lng]} icon={providerIcon} />
            )}
          </MapContainer>
        )}

        {showTileFallback && (
          <div className="pfind-journey__tile-fallback" role="status" aria-live="polite">
            <MapPin size={22} aria-hidden="true" />
            <p className="pfind-journey__empty-title">
              {HAS_INVALID_TILE_CONFIG
                ? 'Map tiles not configured'
                : 'Map tiles unavailable right now'}
            </p>
            <p className="pfind-journey__empty-sub">
              {HAS_INVALID_TILE_CONFIG
                ? 'Valid map tile credentials are missing. Journey distance and status updates continue below.'
                : 'Unable to load street map tiles. Journey details and live tracking continue below.'}
              {addressSummary ? ` Service area: ${addressSummary}.` : ''}
            </p>
            {!HAS_INVALID_TILE_CONFIG && (
              <button
                type="button"
                className="pfind-journey__retry-btn"
                onClick={() => setTileRetry((n) => n + 1)}
              >
                <RefreshCw size={13} aria-hidden="true" />
                Retry map
              </button>
            )}
          </div>
        )}

        {!showTileFallback && (
          <>
            <button
              type="button"
              className="pfind-journey__recenter"
              onClick={() => setFitTrigger((n) => n + 1)}
              aria-label="Center map on route"
            >
              <LocateFixed size={16} aria-hidden="true" />
            </button>

            <div className="pfind-journey__legend" aria-hidden="true">
              {customerPos && (
                <span className="pfind-journey__legend-item">
                  <span className="pfind-legend-dot pfind-legend-dot--customer" />
                  Service address
                </span>
              )}
              {providerPos && (
                <span className="pfind-journey__legend-item">
                  <span className="pfind-legend-dot pfind-legend-dot--provider" />
                  {providerName}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      <div className="pfind-journey__summary">
        <div className="pfind-journey__metrics">
          {providerPos && customerPos ? (
            <>
              <div className="pfind-journey__metric">
                <span className="pfind-journey__metric-label">
                  {hasRoadRoute ? 'Road distance' : 'Straight-line estimate'}
                </span>
                <strong className="pfind-journey__metric-val pfind-mono">
                  {distanceLabel || 'Calculating…'}
                </strong>
              </div>
              <div className="pfind-journey__metric">
                <span className="pfind-journey__metric-label">ETA</span>
                <strong className="pfind-journey__metric-val pfind-mono">
                  {etaLabel || 'Unavailable'}
                </strong>
              </div>
            </>
          ) : (
            <div className="pfind-journey__waiting">
              <Navigation size={15} aria-hidden="true" />
              <span>
                {!providerPos
                  ? 'Provider live location unavailable'
                  : 'Service address pin unavailable'}
              </span>
            </div>
          )}
        </div>

        {providerPos && freshness.label && (
          <p className={`pfind-journey__freshness${freshness.isStale ? ' is-stale' : ''}`}>
            {freshness.label}
          </p>
        )}
      </div>
    </section>
  );
};

export default ProviderJourneyMap;
