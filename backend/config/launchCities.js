export const DEFAULT_LAUNCH_CITY = Object.freeze({
    city: 'Lucknow',
    state: 'Uttar Pradesh',
    stateCode: 'UP',
    country: 'India',
    pincodePrefix: '226',
});

export const SUPPORTED_CITIES = Object.freeze(['Lucknow']);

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
    if (!/^\d{6}$/.test(pin)) return false;
    return pin.startsWith(DEFAULT_LAUNCH_CITY.pincodePrefix);
};

export const getLaunchLocationConfig = () => ({
    defaultLocation: {
        city: DEFAULT_LAUNCH_CITY.city,
        state: DEFAULT_LAUNCH_CITY.state,
        country: DEFAULT_LAUNCH_CITY.country,
        locality: '',
        pincode: '',
    },
    supportedCities: [...SUPPORTED_CITIES],
    pincodePrefix: DEFAULT_LAUNCH_CITY.pincodePrefix,
    localities: [...LUCKNOW_LOCALITIES],
});

const escapeRegexLocal = (value = '') =>
    String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * MongoDB $or scope clause enforcing platform launch-city coverage for local shops
 * and geographically anchored listings.
 *
 * Service catalog browsing is global and must NOT apply this clause; location and
 * PIN code matching applies exclusively to providers, platform-wide booking areas,
 * and local shop listings.
 */
export const buildServiceLaunchCityScope = () => {
    const escapedCity = escapeRegexLocal(DEFAULT_LAUNCH_CITY.city);
    const escapedPrefix = escapeRegexLocal(DEFAULT_LAUNCH_CITY.pincodePrefix);
    return [
        { 'location.city': { $regex: `^${escapedCity}$`, $options: 'i' } },
        { 'location.zipCode': { $regex: `^${escapedPrefix}` } },
        { coveragePincodes: { $regex: `^${escapedPrefix}` } },
    ];
};

export const isServiceInLaunchCity = (service) => {
    if (!service) return false;
    const city = String(service.location?.city || '').trim();
    const zip = String(service.location?.zipCode || '').trim();
    const cov = Array.isArray(service.coveragePincodes) ? service.coveragePincodes : [];
    if (isSupportedCity(city)) return true;
    if (isSupportedPincode(zip)) return true;
    if (cov.some((p) => isSupportedPincode(p))) return true;
    return false;
};

export const UNSUPPORTED_CITY_MESSAGE =
    'SkillNear is currently available in Lucknow only. Please choose a Lucknow locality or pincode (226xxx).';
