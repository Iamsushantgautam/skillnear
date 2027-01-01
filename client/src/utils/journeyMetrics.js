export const isValidGeoCoord = (lat, lng) => {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') {
    return false;
  }
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (Math.abs(nLat) > 90 || Math.abs(nLng) > 180) return false;
  return Math.abs(nLat) > 0.0001 || Math.abs(nLng) > 0.0001;
};

export const haversineDistanceKm = (from, to) => {
  if (!from || !to || !isValidGeoCoord(from.lat, from.lng) || !isValidGeoCoord(to.lat, to.lng)) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(Number(to.lat) - Number(from.lat));
  const dLng = toRad(Number(to.lng) - Number(from.lng));
  const lat1 = toRad(Number(from.lat));
  const lat2 = toRad(Number(to.lat));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

export const formatDistanceKm = (km) => {
  if (km === null || km === undefined || km === '') return '';
  const num = Number(km);
  if (!Number.isFinite(num) || num < 0) return '';
  if (num < 1) return `${Math.max(50, Math.round(num * 1000 / 10) * 10)} m`;
  return `${num.toFixed(1)} km`;
};

export const formatEtaMinutes = (minutes) => {
  if (minutes === null || minutes === undefined || minutes === '') return '';
  const num = Number(minutes);
  if (!Number.isFinite(num) || num < 0) return '';
  const rounded = Math.max(1, Math.round(num));
  if (rounded < 60) return `~${rounded} min`;
  const hrs = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `~${hrs} hr` : `~${hrs} hr ${rem} min`;
};

export const formatLocationFreshness = (updatedAt, nowMs = Date.now()) => {
  if (!updatedAt) return { label: '', isStale: false };
  const ts = new Date(updatedAt).getTime();
  if (!Number.isFinite(ts)) return { label: '', isStale: false };
  const ageSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (ageSec < 45) return { label: 'Live location updated just now', isStale: false };
  const ageMin = Math.floor(ageSec / 60);
  if (ageMin < 2) return { label: 'Updated 1 min ago', isStale: false };
  if (ageMin < 60) return { label: `Last updated ${ageMin} min ago`, isStale: true };
  const ageHr = Math.floor(ageMin / 60);
  return { label: `Last updated ${ageHr} hr ago`, isStale: true };
};

/**
 * Prevents out-of-order stale HTTP or socket coordinates from rolling the provider marker backwards.
 */
export const isNewerLocationUpdate = (prevLoc, incomingLoc) => {
  if (!incomingLoc || !isValidGeoCoord(incomingLoc.lat, incomingLoc.lng)) return false;
  if (!prevLoc || !isValidGeoCoord(prevLoc.lat, prevLoc.lng)) return true;
  const prevTs = prevLoc.updatedAt ? new Date(prevLoc.updatedAt).getTime() : 0;
  const nextTs = incomingLoc.updatedAt ? new Date(incomingLoc.updatedAt).getTime() : 0;
  if (Number.isFinite(nextTs) && nextTs > 0 && Number.isFinite(prevTs) && prevTs > 0) {
    return nextTs >= prevTs;
  }
  return true;
};
