import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../utils/api';
import useAuthStore from '../store/useAuthStore';
import useCartStore from '../store/useCartStore';
import { acquireSocket, releaseSocket } from '../utils/socket';
import { deriveLocalMatchState, isStaleBookingSnapshot } from '../utils/bookingMatchState';
import { computeServerClockOffsetMs } from '../utils/bookingSearchTimer';
import { isBookingActive } from '../utils/bookingStatus';
import { isValidGeoCoord, isNewerLocationUpdate } from '../utils/journeyMetrics';

const ACTIVE_BOOKING_STORAGE_KEY = 'skillnear-active-booking-id';

const BookingStatusContext = createContext(null);

const readStoredBookingId = () => {
  try {
    return window.localStorage.getItem(ACTIVE_BOOKING_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

const writeStoredBookingId = (id) => {
  try {
    if (id) window.localStorage.setItem(ACTIVE_BOOKING_STORAGE_KEY, String(id));
    else window.localStorage.removeItem(ACTIVE_BOOKING_STORAGE_KEY);
  } catch {
    /* ignore storage quota errors */
  }
};

export const BookingStatusProvider = ({ children }) => {
  const user = useAuthStore((s) => s.user);
  const userId = user?._id || '';
  const userToken = user?.token || '';

  const [activeBookingState, setActiveBooking] = useState(null);
  const [connectionState, setConnectionState] = useState(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'CONNECTION_LOST' : 'ONLINE'
  );
  const [hydrating, setHydrating] = useState(false);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);

  const activeBooking = userToken && userId ? activeBookingState : null;
  const activeBookingRef = useRef(null);
  const activeIdRef = useRef('');
  const prevStateRef = useRef('IDLE');
  const serverClockOffsetRef = useRef(0);
  const extendingRef = useRef(false);

  const matchState = deriveLocalMatchState(activeBooking);
  const hasActiveBooking = isBookingActive(activeBooking);
  const cartLocked =
    hasActiveBooking || Boolean(userToken && userId && hydrating && readStoredBookingId());

  useEffect(() => {
    useCartStore.getState().setCartLocked(cartLocked);
    return () => {
      // Only release on unmount when no active booking remains
      if (!cartLocked) useCartStore.getState().setCartLocked(false);
    };
  }, [cartLocked]);

  useEffect(() => {
    if (!userToken || !userId) {
      useCartStore.getState().setCartLocked(false);
    }
  }, [userToken, userId]);

  useEffect(() => {
    activeBookingRef.current = activeBooking;
    activeIdRef.current = activeBooking?._id ? String(activeBooking._id) : '';
    prevStateRef.current = matchState;
    serverClockOffsetRef.current = serverClockOffsetMs;
  }, [activeBooking, matchState, serverClockOffsetMs]);

  const applyBookingSnapshot = useCallback((snapshot, { showAcceptToast = false } = {}) => {
    if (!snapshot?._id) return;
    const effectiveOffset = snapshot.serverTime
      ? computeServerClockOffsetMs(snapshot.serverTime)
      : serverClockOffsetRef.current;
    const effectiveNowMs = Date.now() + effectiveOffset;
    if (isStaleBookingSnapshot(activeBookingRef.current, snapshot, effectiveNowMs)) {
      return;
    }
    if (snapshot.serverTime) {
      serverClockOffsetRef.current = effectiveOffset;
      setServerClockOffsetMs(effectiveOffset);
    }
    const nextState = deriveLocalMatchState(snapshot);

    if (
      showAcceptToast &&
      ['SEARCHING', 'AWAITING_EXTENSION_DECISION'].includes(prevStateRef.current) &&
      nextState === 'ACCEPTED'
    ) {
      const providerName = snapshot.provider?.fullName || snapshot.provider?.name || 'A nearby provider';
      toast.success(`${providerName} accepted your booking!`, { id: `accepted-${snapshot._id}` });
    }

    if (nextState === 'CANCELLED') {
      writeStoredBookingId('');
      setActiveBooking((prev) => {
        if (isStaleBookingSnapshot(prev, snapshot, effectiveNowMs)) return prev;
        let next = { ...snapshot, providerLocation: null };
        if (prev && String(prev._id) === String(snapshot._id)) {
          if (
            !Object.prototype.hasOwnProperty.call(snapshot, 'cancellationReasonDisplay') &&
            prev.cancellationReasonDisplay
          ) {
            next.cancellationReasonDisplay = prev.cancellationReasonDisplay;
          }
          if (
            !Object.prototype.hasOwnProperty.call(snapshot, 'customerFeeBreakdown') &&
            Array.isArray(prev.customerFeeBreakdown)
          ) {
            next.customerFeeBreakdown = prev.customerFeeBreakdown;
          }
        }
        activeBookingRef.current = next;
        return next;
      });
      return;
    }

    if (
      nextState === 'SEARCHING' ||
      nextState === 'AWAITING_EXTENSION_DECISION' ||
      nextState === 'NO_PROVIDER_AVAILABLE'
    ) {
      writeStoredBookingId(snapshot._id);
      setActiveBooking((prev) => {
        if (isStaleBookingSnapshot(prev, snapshot, effectiveNowMs)) return prev;
        activeBookingRef.current = snapshot;
        return snapshot;
      });
      return;
    }

    // ACCEPTED: keep snapshot available for finding screen & pill until cleared
    if (nextState === 'ACCEPTED') {
      if (['completed', 'delivered'].includes(snapshot.status)) {
        writeStoredBookingId('');
      } else {
        writeStoredBookingId(snapshot._id);
      }
      setActiveBooking((prev) => {
        const trackingAllowed =
          snapshot.status === 'confirmed' && !snapshot.serviceOtpVerifiedAt;
        const next = trackingAllowed
          ? { ...snapshot }
          : { ...snapshot, providerLocation: null };

        if (prev && String(prev._id) === String(snapshot._id)) {
          if (trackingAllowed) {
            const hasIncoming = Object.prototype.hasOwnProperty.call(snapshot, 'providerLocation');
            if (!hasIncoming && prev.providerLocation) {
              next.providerLocation = prev.providerLocation;
            } else if (
              hasIncoming &&
              snapshot.providerLocation &&
              prev.providerLocation &&
              !isNewerLocationUpdate(prev.providerLocation, snapshot.providerLocation)
            ) {
              next.providerLocation = prev.providerLocation;
            }
          }
          if (
            !Object.prototype.hasOwnProperty.call(snapshot, 'customerFeeBreakdown') &&
            Array.isArray(prev.customerFeeBreakdown)
          ) {
            next.customerFeeBreakdown = prev.customerFeeBreakdown;
          }
        }
        activeBookingRef.current = next;
        return next;
      });
    }
  }, []);

  const refreshBooking = useCallback(
    async (bookingId) => {
      const targetId = bookingId || activeIdRef.current || readStoredBookingId();
      if (!userToken) return null;
      try {
        if (targetId) {
          const { data } = await api.get(`/api/bookings/${targetId}/status`);
          if (data?._id) {
            setConnectionState('ONLINE');
            applyBookingSnapshot(data, { showAcceptToast: true });
            return data;
          }
        }
        const { data } = await api.get('/api/bookings/active');
        setConnectionState('ONLINE');
        if (data?.activeBooking?._id) {
          applyBookingSnapshot(data.activeBooking);
          return data.activeBooking;
        }
        writeStoredBookingId('');
        setActiveBooking(null);
        return null;
      } catch (err) {
        if (!navigator.onLine || !err?.response) {
          setConnectionState('CONNECTION_LOST');
        } else if (err.response?.status === 404 || err.response?.status === 403) {
          writeStoredBookingId('');
          setActiveBooking(null);
        }
        return null;
      }
    },
    [userToken, applyBookingSnapshot]
  );

  // Hydrate persisted active booking on mount / sign-in
  useEffect(() => {
    if (!userToken || !userId) {
      writeStoredBookingId('');
      return undefined;
    }
    let cancelled = false;
    const storedId = readStoredBookingId();
    const loadInitial = async () => {
      setHydrating(true);
      try {
        const data = storedId
          ? (await api.get(`/api/bookings/${storedId}/status`)).data
          : (await api.get('/api/bookings/active')).data?.activeBooking || null;
        if (cancelled) return;
        setConnectionState('ONLINE');
        if (data?._id && isBookingActive(data)) {
          applyBookingSnapshot(data);
        } else {
          writeStoredBookingId('');
          setActiveBooking(null);
        }
      } catch (err) {
        if (cancelled) return;
        if (!navigator.onLine || !err?.response) {
          setConnectionState('CONNECTION_LOST');
        } else if (err.response?.status === 404 || err.response?.status === 403) {
          writeStoredBookingId('');
          setActiveBooking(null);
        }
      } finally {
        if (!cancelled) setHydrating(false);
      }
    };

    const timer = window.setTimeout(loadInitial, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userToken, userId, applyBookingSnapshot]);

  // Real-time Socket.IO sync & browser reconnect detection
  useEffect(() => {
    if (!userId || !userToken) return undefined;
    const socket = acquireSocket(userId);
    if (!socket) return undefined;

    const onConnect = () => {
      setConnectionState('ONLINE');
      if (activeIdRef.current || readStoredBookingId()) {
        refreshBooking(activeIdRef.current || readStoredBookingId());
      }
    };

    const onDisconnect = () => {
      setConnectionState('CONNECTION_LOST');
    };

    const onConnectError = () => {
      setConnectionState('CONNECTION_LOST');
    };

    const handleIncomingUpdate = (payload) => {
      if (!payload?._id) return;
      const incomingId = String(payload._id);
      const isMatchingActive = activeIdRef.current && incomingId === activeIdRef.current;
      const isOwnNewPending =
        !activeIdRef.current &&
        String(payload.user?._id || payload.user || '') === String(userId) &&
        isBookingActive(payload);

      if (isMatchingActive || isOwnNewPending) {
        // Hydrate full server snapshot if socket payload is partial
        if (payload.matchState || payload.serviceStartOtp || payload.status === 'cancelled') {
          applyBookingSnapshot(payload, { showAcceptToast: true });
        } else {
          refreshBooking(incomingId);
        }
      }
    };

    const handleCancelled = (payload) => {
      if (!payload?._id) return;
      if (String(payload._id) === activeIdRef.current) {
        applyBookingSnapshot({ ...payload, status: 'cancelled', matchState: 'CANCELLED' });
      }
    };
    const handleSearchPaused = (payload) => {
      const targetId = String(payload?._id || payload?.bookingId || '');
      if (!targetId || targetId !== activeIdRef.current) return;
      applyBookingSnapshot({ ...payload, _id: targetId, matchState: 'AWAITING_EXTENSION_DECISION' });
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/finding/')) {
        toast('No provider found yet — tap your booking pill to extend or cancel.', {
          id: `paused-${targetId}`,
        });
      }
    };
    const handleSearchExtended = (payload) => {
      const targetId = String(payload?._id || payload?.bookingId || '');
      if (!targetId || targetId !== activeIdRef.current) return;
      applyBookingSnapshot({
        ...payload,
        _id: targetId,
        searchPhase: 'SEARCHING',
        matchState: 'SEARCHING',
      });
    };
    const handleExpired = (payload) => {
      const targetId = String(payload?._id || payload?.bookingId || '');
      if (!targetId || targetId !== activeIdRef.current) return;
      refreshBooking(targetId);
    };
    const handleProviderLocation = (payload) => {
      const targetId = String(payload?.bookingId || '');
      if (!targetId || targetId !== activeIdRef.current) return;
      const lat = Number(payload?.lat);
      const lng = Number(payload?.lng);
      if (!isValidGeoCoord(lat, lng)) {
        return;
      }
      const incoming = {
        lat,
        lng,
        updatedAt: payload.updatedAt || new Date().toISOString(),
      };
      setActiveBooking((prev) => {
        if (
          !prev ||
          String(prev._id) !== targetId ||
          prev.status !== 'confirmed' ||
          prev.serviceOtpVerifiedAt
        ) {
          return prev;
        }
        if (!isNewerLocationUpdate(prev.providerLocation, incoming)) {
          return prev;
        }
        return {
          ...prev,
          providerLocation: incoming,
        };
      });
    };
    const handleRemoved = (payload) => {
      if (!payload?._id && !payload?.bookingId) return;
      const removedId = String(payload._id || payload.bookingId);
      if (removedId === activeIdRef.current) {
        writeStoredBookingId('');
        setActiveBooking(null);
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('bookingAccepted', handleIncomingUpdate);
    socket.on('bookingUpdate', handleIncomingUpdate);
    socket.on('bookingCancelled', handleCancelled);
    socket.on('bookingSearchPaused', handleSearchPaused);
    socket.on('bookingSearchExtended', handleSearchExtended);
    socket.on('bookingExpired', handleExpired);
    socket.on('providerLocationUpdated', handleProviderLocation);
    socket.on('bookingDeleted', handleRemoved);
    socket.on('bookingArchived', handleRemoved);

    const onOnline = () => {
      setConnectionState('ONLINE');
      refreshBooking();
    };
    const onOffline = () => setConnectionState('CONNECTION_LOST');
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshBooking();
      }
    };
    const onStorageSync = (event) => {
      if (event.key !== ACTIVE_BOOKING_STORAGE_KEY) return;
      refreshBooking(event.newValue || '');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('storage', onStorageSync);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('bookingAccepted', handleIncomingUpdate);
      socket.off('bookingUpdate', handleIncomingUpdate);
      socket.off('bookingCancelled', handleCancelled);
      socket.off('bookingSearchPaused', handleSearchPaused);
      socket.off('bookingSearchExtended', handleSearchExtended);
      socket.off('bookingExpired', handleExpired);
      socket.off('providerLocationUpdated', handleProviderLocation);
      socket.off('bookingDeleted', handleRemoved);
      socket.off('bookingArchived', handleRemoved);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorageSync);
      releaseSocket();
    };
  }, [userId, userToken, applyBookingSnapshot, refreshBooking]);

  // Lightweight safety resync while searching, awaiting extension, or en-route tracking
  useEffect(() => {
    const isSearchingLike = ['SEARCHING', 'AWAITING_EXTENSION_DECISION'].includes(matchState);
    const isEnRoute =
      matchState === 'ACCEPTED' &&
      activeBooking?.status === 'confirmed' &&
      !activeBooking?.serviceOtpVerifiedAt;
    if (!userToken || !activeBooking?._id || (!isSearchingLike && !isEnRoute)) {
      return undefined;
    }
    const intervalMs = isSearchingLike ? 10000 : 20000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      refreshBooking(activeBooking._id);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    userToken,
    activeBooking?._id,
    activeBooking?.status,
    activeBooking?.serviceOtpVerifiedAt,
    matchState,
    refreshBooking,
  ]);

  const registerActiveBooking = useCallback(
    (booking) => {
      if (!booking?._id) return;
      const next = { ...booking, matchState: booking.matchState || deriveLocalMatchState(booking) };
      writeStoredBookingId(next._id);
      setActiveBooking(next);
    },
    []
  );

  const clearActiveBooking = useCallback(() => {
    writeStoredBookingId('');
    setActiveBooking(null);
  }, []);

  const cancelBooking = useCallback(
    async (bookingId, { reason = 'CUSTOMER_CANCELLED', reasonCode = '', customReason = '' } = {}) => {
      const targetId = bookingId || activeIdRef.current;
      if (!targetId) return null;
      const body = { reason };
      if (reasonCode) body.reasonCode = reasonCode;
      if (customReason) body.customReason = customReason;
      const { data } = await api.post(`/api/bookings/${targetId}/cancel`, body);
      applyBookingSnapshot({
        ...data,
        status: 'cancelled',
        matchState: 'CANCELLED',
        cancellationReason: data?.cancellationReason || reason,
      });
      return data;
    },
    [applyBookingSnapshot]
  );

  const extendBookingSearch = useCallback(
    async (bookingId) => {
      const targetId = bookingId || activeIdRef.current;
      if (!targetId || extendingRef.current) return null;
      extendingRef.current = true;
      const latestBooking = activeBookingRef.current;
      const expectedExtensionsUsed = Number(
        latestBooking?.extensionsUsed ?? latestBooking?.searchExtensionsUsed ?? 0
      );
      try {
        const { data } = await api.post(`/api/bookings/${targetId}/extend-search`, {
          expectedExtensionsUsed,
        });
        applyBookingSnapshot(data);
        return { ok: true, booking: data };
      } catch (err) {
        if (err?.response?.data?.booking) {
          applyBookingSnapshot(err.response.data.booking);
        }
        return {
          ok: false,
          code: err?.response?.data?.code || '',
          message: err?.response?.data?.message || 'Could not extend search.',
        };
      } finally {
        extendingRef.current = false;
      }
    },
    [applyBookingSnapshot]
  );

  const retryBooking = useCallback(
    async (bookingId) => {
      const targetId = bookingId || activeIdRef.current;
      if (!targetId) return null;
      try {
        const { data } = await api.post(`/api/bookings/${targetId}/retry`);
        applyBookingSnapshot(data);
        return { ok: true, booking: data };
      } catch (err) {
        if (err?.response?.data?.booking) {
          applyBookingSnapshot(err.response.data.booking);
        }
        return {
          ok: false,
          message:
            err?.response?.data?.message || 'No eligible provider is available right now.',
        };
      }
    },
    [applyBookingSnapshot]
  );

  const selectPaymentMethod = useCallback(
    async (bookingId, paymentMethod) => {
      const targetId = bookingId || activeIdRef.current;
      if (!targetId) return null;
      const { data } = await api.post(`/api/bookings/${targetId}/payment-method`, {
        paymentMethod,
      });
      setActiveBooking((prev) =>
        prev && String(prev._id) === String(targetId)
          ? {
              ...prev,
              paymentMethod: data.paymentMethod,
              paymentMode: data.paymentMethod === 'cash_on_delivery' ? 'Cash' : 'Online',
              paymentStatus: data.paymentStatus,
              ...(data.serviceStartOtp ? { serviceStartOtp: data.serviceStartOtp } : {}),
            }
          : prev
      );
      return data;
    },
    []
  );

  const value = {
    activeBooking,
    hasActiveBooking,
    matchState,
    connectionState,
    hydrating,
    serverClockOffsetMs,
    registerActiveBooking,
    clearActiveBooking,
    refreshBooking,
    cancelBooking,
    extendBookingSearch,
    retryBooking,
    selectPaymentMethod,
  };

  return (
    <BookingStatusContext.Provider value={value}>
      {children}
    </BookingStatusContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useBookingStatus = () => {
  const ctx = useContext(BookingStatusContext);
  if (!ctx) {
    throw new Error('useBookingStatus must be used inside BookingStatusProvider');
  }
  return ctx;
};
