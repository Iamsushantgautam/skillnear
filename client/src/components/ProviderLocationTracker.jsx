import { useEffect } from 'react';
import useAuthStore from '../store/useAuthStore';
import api from '../utils/api';
import { captureCurrentProviderLocation } from '../utils/providerGps';

const UPDATE_INTERVAL_MS = 15 * 1000;

/**
 * Periodically shares the authenticated provider's real GPS coordinates
 * while the provider app or web session is open so active assigned bookings
 * receive live marker updates without exposing unassigned locations.
 */
const ProviderLocationTracker = () => {
  const user = useAuthStore((s) => s.user);
  const userLocation = useAuthStore((s) => s.userLocation);

  useEffect(() => {
    if (!user?.token || user.role !== 'provider') {
      return undefined;
    }

    let cancelled = false;

    const pushLocation = async () => {
      const fix = await captureCurrentProviderLocation({
        enableHighAccuracy: true,
        timeoutMs: 8000,
        maxAgeMs: 10000,
      });
      if (cancelled || !fix) return;
      try {
        await api.put('/api/users/location', {
          lat: fix.lat,
          lng: fix.lng,
          locality: userLocation?.locality || '',
          city: userLocation?.city || 'Lucknow',
          state: userLocation?.state || 'Uttar Pradesh',
          pincode: userLocation?.pincode || '',
          historyOnly: true,
        });
      } catch {
        /* retry silently on next tick */
      }
    };

    pushLocation();
    const timer = window.setInterval(pushLocation, UPDATE_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.token, user?.role, userLocation?.locality, userLocation?.city, userLocation?.state, userLocation?.pincode]);

  return null;
};

export default ProviderLocationTracker;
