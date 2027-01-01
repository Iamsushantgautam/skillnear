import { clampPhoneDigits } from './validationRules';

/**
 * Shared helpers for resolving the authenticated user's current address,
 * saved addresses, and map coordinates without fabricating fake locations.
 */

export const LUCKNOW_CENTER = Object.freeze({ lat: 26.8467, lng: 80.9462 });

const isValidCoordPair = (lat, lng) => {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180 &&
    (Math.abs(nLat) > 0.0001 || Math.abs(nLng) > 0.0001)
  );
};

/**
 * Extracts real coordinates stored on the user profile (GeoJSON [lng, lat])
 * or most recent valid locationHistory entry. Returns null when unavailable.
 */
export const extractUserCoords = (user) => {
  const geo = user?.geoCoordinates?.coordinates;
  if (Array.isArray(geo) && geo.length === 2 && isValidCoordPair(geo[1], geo[0])) {
    return { lat: Number(geo[1]), lng: Number(geo[0]) };
  }
  const history = Array.isArray(user?.locationHistory) ? user.locationHistory : [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const entry = history[i];
    if (entry && isValidCoordPair(entry.latitude, entry.longitude)) {
      return { lat: Number(entry.latitude), lng: Number(entry.longitude) };
    }
  }
  return null;
};

/**
 * Builds a clean single-line address summary from any address-like object.
 */
export const formatAddressLine = (addr) => {
  if (!addr || typeof addr !== 'object') return '';
  return [
    addr.street,
    addr.locality,
    addr.city,
    addr.state,
    addr.pincode || addr.zipCode,
  ]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');
};

/**
 * Builds a geocoding query string for Nominatim.
 */
export const buildAddressGeocodeQuery = ({ street = '', locality = '', city = 'Lucknow', pincode = '' } = {}) => {
  const parts = [
    String(locality || '').trim(),
    String(city || 'Lucknow').trim(),
    String(pincode || '').trim(),
    'India',
  ].filter(Boolean);
  // Include street only when locality & pincode are missing to avoid overly strict Nominatim misses
  if (!locality && !pincode && String(street || '').trim()) {
    return [String(street).trim(), String(city || 'Lucknow').trim(), 'India'].filter(Boolean).join(', ');
  }
  return parts.join(', ');
};

/**
 * Formats user's phone number neatly for input fields (keeps 10-digit Indian mobile if possible).
 */
export const formatPhoneForInput = (phone = '') => clampPhoneDigits(phone);

/**
 * Normalizes the user's current address and saved address list for checkout pickers.
 */
export const getCheckoutAddressOptions = (user, userLocation = {}) => {
  const profileAddr = user?.address && typeof user.address === 'object' ? user.address : {};
  const savedRaw = Array.isArray(user?.addresses) ? user.addresses : [];

  const currentAddress = {
    key: 'current',
    label: profileAddr.label || 'Current address',
    street: String(profileAddr.street || '').trim(),
    landmark: String(profileAddr.landmark || '').trim(),
    locality: String(profileAddr.locality || userLocation?.locality || '').trim(),
    city: String(profileAddr.city || userLocation?.city || 'Lucknow').trim() || 'Lucknow',
    state: String(profileAddr.state || userLocation?.state || 'Uttar Pradesh').trim() || 'Uttar Pradesh',
    pincode: String(profileAddr.pincode || profileAddr.zipCode || userLocation?.pincode || '').trim(),
    isCurrent: true,
  };
  currentAddress.formatted = formatAddressLine(currentAddress);

  const savedAddresses = savedRaw
    .filter((addr) => addr && typeof addr === 'object' && formatAddressLine(addr))
    .map((addr, idx) => {
      const normalized = {
        key: String(addr._id || `saved-${idx}`),
        _id: addr._id ? String(addr._id) : '',
        label: String(addr.label || 'Saved address').trim(),
        street: String(addr.street || '').trim(),
        landmark: String(addr.landmark || '').trim(),
        locality: String(addr.locality || '').trim(),
        city: String(addr.city || 'Lucknow').trim() || 'Lucknow',
        state: String(addr.state || 'Uttar Pradesh').trim() || 'Uttar Pradesh',
        pincode: String(addr.pincode || addr.zipCode || '').trim(),
        lat: Number.isFinite(Number(addr.lat)) ? Number(addr.lat) : null,
        lng: Number.isFinite(Number(addr.lng)) ? Number(addr.lng) : null,
        isDefault: Boolean(addr.isDefault),
        isCurrent: false,
      };
      normalized.formatted = formatAddressLine(normalized);
      return normalized;
    });

  // Deduplicate if the current address matches a saved entry verbatim
  const currentNorm = currentAddress.formatted.toLowerCase();
  const hasCurrentStreet = Boolean(currentAddress.street);
  const distinctSaved = savedAddresses.filter(
    (s) => !hasCurrentStreet || s.formatted.toLowerCase() !== currentNorm
  );

  // Pick best initial default: current address with street -> default saved -> first saved -> current location metadata
  const defaultSaved = distinctSaved.find((s) => s.isDefault) || distinctSaved[0] || savedAddresses[0] || null;
  const initialSelection = hasCurrentStreet
    ? currentAddress
    : defaultSaved || currentAddress;

  return {
    currentAddress,
    savedAddresses: distinctSaved,
    allOptions: currentAddress.formatted
      ? [currentAddress, ...distinctSaved]
      : distinctSaved,
    initialSelection,
  };
};
