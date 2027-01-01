import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import { Navigation } from 'lucide-react';
import toast from 'react-hot-toast';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { LUCKNOW_CENTER } from '../utils/addressUtils';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const geocodeCache = new Map();

const hasValidCoords = (lat, lng) => {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    lat !== null &&
    lat !== undefined &&
    lat !== '' &&
    lng !== null &&
    lng !== undefined &&
    lng !== '' &&
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    (Math.abs(nLat) > 0.0001 || Math.abs(nLng) > 0.0001)
  );
};

const MapViewportSync = ({ center, zoom }) => {
  const map = useMap();
  const [lat, lng] = center;

  useEffect(() => {
    map.setView([lat, lng], zoom, { animate: true });
  }, [map, lat, lng, zoom]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [map]);

  return null;
};

const MapEvents = ({ onPick }) => {
  useMapEvents({
    click(e) {
      onPick(e.latlng);
    },
  });
  return null;
};

const MapPicker = ({ lat, lng, addressQuery = '', onChange, onGeocode, height = 260 }) => {
  const [geocodedPos, setGeocodedPos] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const onGeocodeRef = useRef(onGeocode);
  onGeocodeRef.current = onGeocode;

  const explicitCoords = hasValidCoords(lat, lng);

  // Geocode current/selected address when no explicit coordinates are pinned yet
  useEffect(() => {
    const query = String(addressQuery || '').trim();
    if (explicitCoords || !query || query === 'India' || query === 'Lucknow, India') {
      return undefined;
    }

    const cacheKey = query.toLowerCase();
    if (geocodeCache.has(cacheKey)) {
      const cached = geocodeCache.get(cacheKey);
      if (cached) {
        setGeocodedPos([cached.lat, cached.lng]);
        onGeocodeRef.current?.(cached);
      }
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setGeocoding(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const results = await res.json();
        const first = Array.isArray(results) ? results[0] : null;
        if (!first) {
          geocodeCache.set(cacheKey, null);
          return;
        }
        const nextLat = Number(first.lat);
        const nextLng = Number(first.lon);
        if (hasValidCoords(nextLat, nextLng)) {
          const coords = { lat: nextLat, lng: nextLng };
          geocodeCache.set(cacheKey, coords);
          if (!controller.signal.aborted) {
            setGeocodedPos([nextLat, nextLng]);
            onGeocodeRef.current?.(coords);
          }
        }
      } catch {
        /* ignore offline/aborted geocode requests cleanly */
      } finally {
        if (!controller.signal.aborted) setGeocoding(false);
      }
    }, 550);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [addressQuery, explicitCoords]);

  const position = explicitCoords
    ? [Number(lat), Number(lng)]
    : geocodedPos || [LUCKNOW_CENTER.lat, LUCKNOW_CENTER.lng];

  const zoom = explicitCoords || geocodedPos ? 15 : 12;

  const handlePick = ({ lat: nextLat, lng: nextLng }) => {
    setGeocodedPos([nextLat, nextLng]);
    onChange?.({ lat: nextLat, lng: nextLng });
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        handlePick({ lat: latitude, lng: longitude });
      },
      () => {
        setLocating(false);
        toast.error('Please enable location services to pin your position.');
      },
      { timeout: 10000 }
    );
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div
        style={{
          height: `${height}px`,
          width: '100%',
          borderRadius: 'var(--radius-control, 8px)',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
          position: 'relative',
          background: 'var(--surface-subtle)',
        }}
      >
        <MapContainer center={position} zoom={zoom} style={{ height: '100%', width: '100%' }}>
          <MapViewportSync center={position} zoom={zoom} />
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          />
          <Marker position={position} />
          <MapEvents onPick={handlePick} />
        </MapContainer>

        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          aria-label="Locate my current position on map"
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            zIndex: 500,
            background: '#ffffff',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '7px 11px',
            cursor: locating ? 'wait' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 600,
            fontSize: '0.75rem',
            color: 'var(--text-primary)',
          }}
        >
          <Navigation size={13} aria-hidden="true" />
          {locating ? 'Locating…' : 'Locate me'}
        </button>
      </div>
      <p
        style={{
          fontSize: '0.78rem',
          color: 'var(--text-muted)',
          marginTop: '8px',
          marginBottom: 0,
        }}
      >
        {geocoding
          ? 'Centering map on your address…'
          : explicitCoords || geocodedPos
          ? `Pinned near ${position[0].toFixed(4)}, ${position[1].toFixed(4)} — tap the map or Locate me to adjust.`
          : 'Tap the map or use Locate me to drop a pin on your exact location.'}
      </p>
    </div>
  );
};

export default MapPicker;
