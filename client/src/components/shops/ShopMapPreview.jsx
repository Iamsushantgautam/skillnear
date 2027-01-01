import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LUCKNOW_CENTER } from '../../utils/addressUtils';

const SHOP_PIN_ICON = L.divIcon({
  className: 'sn-addr-pin-marker',
  html: `<svg width="30" height="38" viewBox="0 0 34 44" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M17 0C7.611 0 0 7.611 0 17c0 12.25 15.2 25.55 15.847 26.108a1.75 1.75 0 0 0 2.306 0C18.8 42.55 34 29.25 34 17 34 7.611 26.389 0 17 0Z" fill="#000000"/>
    <circle cx="17" cy="17" r="6.5" fill="#ffffff"/>
  </svg>`,
  iconSize: [30, 38],
  iconAnchor: [15, 36],
});

const ViewportSync = ({ center, zoom }) => {
  const map = useMap();
  const [lat, lng] = center;

  useEffect(() => {
    map.setView([lat, lng], zoom, { animate: false });
  }, [map, lat, lng, zoom]);

  useEffect(() => {
    const t = window.setTimeout(() => map.invalidateSize(), 120);
    return () => window.clearTimeout(t);
  }, [map]);

  return null;
};

/**
 * Compact read-only mini-map preview for the Add/Edit Shop form.
 * When no pin is saved, centers on the user's current position (if permitted)
 * or the city default solely for visual framing — never persists it as the shop address.
 */
const ShopMapPreview = ({ lat, lng, onOpenPicker }) => {
  const hasSelectedPin =
    lat !== '' &&
    lng !== '' &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng)) &&
    (Math.abs(Number(lat)) > 0.0001 || Math.abs(Number(lng)) > 0.0001);

  const [previewCenter, setPreviewCenter] = useState([LUCKNOW_CENTER.lat, LUCKNOW_CENTER.lng]);

  useEffect(() => {
    if (hasSelectedPin) return undefined;
    if (!navigator.permissions || !navigator.geolocation) return undefined;
    let cancelled = false;
    // Check permission quietly so we never trigger an unwanted prompt just for a preview
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled || status.state !== 'granted') return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (cancelled) return;
            setPreviewCenter([pos.coords.latitude, pos.coords.longitude]);
          },
          () => {
            /* fallback silently to city default */
          },
          { maximumAge: 120000, timeout: 6000 }
        );
      })
      .catch(() => {
        /* permissions API unsupported — keep city default */
      });
    return () => {
      cancelled = true;
    };
  }, [hasSelectedPin]);

  const center = hasSelectedPin ? [Number(lat), Number(lng)] : previewCenter;
  const zoom = hasSelectedPin ? 15 : 12;

  return (
    <div
      className="sfm-map-preview"
      role="button"
      tabIndex={0}
      aria-label={hasSelectedPin ? 'Selected shop location on map. Activate to change pin.' : 'Preview map. Activate to pick shop location.'}
      onClick={onOpenPicker}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenPicker?.();
        }
      }}
    >
      <MapContainer
        center={center}
        zoom={zoom}
        scrollWheelZoom={false}
        dragging={false}
        doubleClickZoom={false}
        zoomControl={false}
        attributionControl={false}
        className="sfm-map-preview__canvas"
      >
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <ViewportSync center={center} zoom={zoom} />
        {hasSelectedPin && <Marker position={center} icon={SHOP_PIN_ICON} />}
      </MapContainer>
    </div>
  );
};

export default ShopMapPreview;
