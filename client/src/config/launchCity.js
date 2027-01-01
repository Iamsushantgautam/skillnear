export const DEFAULT_LOCATION = Object.freeze({
  state: 'Uttar Pradesh',
  city: 'Lucknow',
  locality: '',
  pincode: '',
});

export const SUPPORTED_CITIES = Object.freeze(['Lucknow']);

export const LUCKNOW_PINCODE_PREFIX = '226';

export const LUCKNOW_LOCALITIES = Object.freeze([
  { name: 'Hazratganj', pincode: '226001' },
  { name: 'Chowk', pincode: '226003' },
  { name: 'Alambagh', pincode: '226004' },
  { name: 'Rajajipuram', pincode: '226006' },
  { name: 'Indira Nagar (West)', pincode: '226007' },
  { name: 'Gomti Nagar', pincode: '226010' },
  { name: 'Mahanagar', pincode: '226012' },
  { name: 'Indira Nagar', pincode: '226016' },
  { name: 'Aminabad', pincode: '226018' },
  { name: 'Aliganj', pincode: '226020' },
  { name: 'Jankipuram', pincode: '226021' },
  { name: 'Vikas Nagar', pincode: '226022' },
  { name: 'Aliganj Extension', pincode: '226024' },
  { name: 'Bakshi Ka Talab', pincode: '226201' },
]);

export const isSupportedCity = (city = '') => {
  const clean = String(city || '').trim().toLowerCase();
  if (!clean) return false;
  return SUPPORTED_CITIES.some((c) => c.toLowerCase() === clean);
};

export const isSupportedPincode = (pincode = '') => {
  const pin = String(pincode || '').trim();
  return /^\d{6}$/.test(pin) && pin.startsWith(LUCKNOW_PINCODE_PREFIX);
};

export const sanitizeUserLocation = (raw) => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LOCATION };
  const city = String(raw.city || '').trim();
  const pincode = String(raw.pincode || '').trim();
  const locality = String(raw.locality || '').trim();

  if (city && !isSupportedCity(city)) {
    return { ...DEFAULT_LOCATION };
  }
  if (pincode && !isSupportedPincode(pincode)) {
    return { ...DEFAULT_LOCATION };
  }
  const rawLat = Number(raw.lat);
  const rawLng = Number(raw.lng);
  const hasCoords =
    raw.lat !== '' &&
    raw.lat != null &&
    raw.lng !== '' &&
    raw.lng != null &&
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    (rawLat !== 0 || rawLng !== 0);

  return {
    state: DEFAULT_LOCATION.state,
    city: DEFAULT_LOCATION.city,
    locality,
    pincode: isSupportedPincode(pincode) ? pincode : '',
    ...(hasCoords ? { lat: rawLat, lng: rawLng } : {}),
  };
};

export const UNSUPPORTED_CITY_MESSAGE =
  'SkillNear is currently serving Lucknow only. Showing the Lucknow service catalog.';
