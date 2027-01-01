/**
 * Captures the authenticated provider's real current GPS coordinates via the browser
 * Geolocation API. Returns null if unsupported, permission denied, or unavailable.
 * Never returns fabricated/mock coordinates.
 */
export function captureCurrentProviderLocation({
  timeoutMs = 4500,
  maxAgeMs = 15000,
  enableHighAccuracy = true,
} = {}) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs + 500);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer);
          const lat = Number(pos?.coords?.latitude);
          const lng = Number(pos?.coords?.longitude);
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            Math.abs(lat) > 90 ||
            Math.abs(lng) > 180 ||
            (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
          ) {
            finish(null);
            return;
          }
          finish({
            lat,
            lng,
            timestamp: new Date(
              Number.isFinite(Number(pos?.timestamp)) && Number(pos.timestamp) > 0
                ? Number(pos.timestamp)
                : Date.now()
            ).toISOString(),
          });
        },
        () => {
          window.clearTimeout(timer);
          finish(null);
        },
        { enableHighAccuracy, timeout: timeoutMs, maximumAge: maxAgeMs }
      );
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}
