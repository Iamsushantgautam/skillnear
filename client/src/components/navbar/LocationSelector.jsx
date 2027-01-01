import React from 'react';
import { MapPin, ChevronDown } from 'lucide-react';

const LocationSelector = ({ userLocation, onClick, className = '' }) => {
  const locality = String(userLocation?.locality || userLocation?.area || '').trim();
  const hasCity = Boolean(userLocation?.city && userLocation.city !== 'All of India');

  const label = locality && hasCity
    ? `${locality}, ${userLocation.city}`
    : locality
    ? locality
    : hasCity
    ? userLocation.city
    : (userLocation?.pincode || 'Select location');

  return (
    <button
      type="button"
      className={`sn-location-selector ${className}`}
      onClick={onClick}
      aria-label={`Change location. Current: ${label}`}
    >
      <span className="sn-location-left">
        <MapPin size={17} strokeWidth={1.8} className="sn-location-pin" aria-hidden="true" />
        <span className="sn-location-text truncate">{label}</span>
      </span>
      <ChevronDown size={16} strokeWidth={1.8} className="sn-location-chevron" aria-hidden="true" />
    </button>
  );
};

export default LocationSelector;
