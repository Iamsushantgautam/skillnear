import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveAsset } from '../../utils/assetResolver';
import useAuthStore from '../../store/useAuthStore';

const PTR_TOOLS_ICON_ID = 'ast_1a02b19c2c05';
const PTR_CLEANING_ICON_ID = 'ast_cfd5a05948fc';
const PTR_PAINTING_ICON_ID = 'ast_fc101fbfd4d7';
import useCartStore from '../../store/useCartStore';
import { useBookingStatus } from '../../context/BookingStatusProvider';
import { isStandaloneDisplayMode } from '../../utils/displayMode';
import { runPullRefreshHandlers } from '../../utils/pullRefresh';
import './PullToRefresh.css';

const PULL_THRESHOLD_PX = 66;
const MAX_PULL_PX = 96;
const REFRESH_HOLD_PX = 76;
const RESISTANCE = 0.52;
const MIN_REFRESH_MS = 420;
const REDUCED_REFRESH_MS = 160;
const MAX_REFRESH_TIMEOUT_MS = 10000;

const BLOCKED_PREFIXES = [
  '/checkout',
  '/book/',
  '/chat',
  '/become-a-provider',
  '/login',
  '/register',
  '/forgot-password',
];

const isBlockedRoute = (pathname = '/') =>
  BLOCKED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));

const hasScrollableAncestorAboveTop = (node) => {
  let el = node && node.nodeType === 1 ? node : node?.parentElement || null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.getAttribute?.('role') === 'dialog' || el.classList?.contains('leaflet-container')) {
      return true;
    }
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 2 &&
      el.scrollTop > 0
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
};

const isInteractiveTouchOrigin = (target) => {
  if (!target || target.nodeType !== 1) return false;
  return Boolean(
    target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], .leaflet-container')
  );
};

const isPtrEnvironment = () => {
  if (typeof window === 'undefined') return false;
  const hasTouch =
    'ontouchstart' in window ||
    Number(navigator?.maxTouchPoints || 0) > 0 ||
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  return hasTouch && (window.innerWidth <= 1024 || isStandaloneDisplayMode());
};

const PullToRefresh = ({ hasFixedHeader = false }) => {
  const { pathname } = useLocation();
  const userToken = useAuthStore((s) => s.user?.token || '');
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const { activeBooking, refreshBooking } = useBookingStatus();

  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [settling, setSettling] = useState(false);

  const startYRef = useRef(0);
  const startXRef = useRef(0);
  const pullingRef = useRef(false);
  const pullPxRef = useRef(0);
  const refreshingRef = useRef(false);
  const disabled = isBlockedRoute(pathname);

  useEffect(() => {
    pullPxRef.current = pullPx;
  }, [pullPx]);

  useEffect(() => {
    refreshingRef.current = refreshing;
  }, [refreshing]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    if (disabled || !isPtrEnvironment()) {
      document.body.classList.remove('sn-ptr-enabled');
      return undefined;
    }

    document.body.classList.add('sn-ptr-enabled');

    const resetGesture = () => {
      pullingRef.current = false;
      if (!refreshingRef.current && pullPxRef.current > 0) {
        setSettling(true);
        setPullPx(0);
      }
    };

    const runRefresh = async () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      setSettling(true);
      setPullPx(REFRESH_HOLD_PX);

      const prefersReduced = Boolean(
        window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
      );
      const startedAt = Date.now();
      const extraTasks = [];
      if (userToken) {
        extraTasks.push(() => refreshProfile());
        extraTasks.push(() => useCartStore.getState().syncFromServer({ force: true }));
      }
      if (activeBooking?._id) {
        extraTasks.push(() => refreshBooking(activeBooking._id));
      }

      try {
        await runPullRefreshHandlers({
          extraTasks,
          timeoutMs: MAX_REFRESH_TIMEOUT_MS,
        });
      } catch {
        /* swallow network errors so indicator never gets stuck */
      } finally {
        const minMs = prefersReduced ? REDUCED_REFRESH_MS : MIN_REFRESH_MS;
        const remaining = Math.max(0, minMs - (Date.now() - startedAt));
        if (remaining > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, remaining));
        }
        refreshingRef.current = false;
        setRefreshing(false);
        setSettling(true);
        setPullPx(0);
      }
    };

    const onTouchStart = (e) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (document.body.style.overflow === 'hidden') return;
      if (window.scrollY > 1) return;
      if (isInteractiveTouchOrigin(e.target) || hasScrollableAncestorAboveTop(e.target)) return;

      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      pullingRef.current = false;
    };

    const onTouchMove = (e) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (startYRef.current === 0 && startXRef.current === 0) return;

      const dy = e.touches[0].clientY - startYRef.current;
      const dx = e.touches[0].clientX - startXRef.current;

      if (!pullingRef.current) {
        if (dy <= 8) return;
        if (window.scrollY > 1 || Math.abs(dy) <= Math.abs(dx) * 1.4) {
          startYRef.current = 0;
          startXRef.current = 0;
          return;
        }
        pullingRef.current = true;
        setSettling(false);
      }

      if (dy <= 0) {
        setPullPx(0);
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      const nextPull = Math.min(MAX_PULL_PX, Math.round(dy * RESISTANCE));
      setPullPx(nextPull);
    };

    const onTouchEnd = () => {
      startYRef.current = 0;
      startXRef.current = 0;
      if (!pullingRef.current) return;
      pullingRef.current = false;

      if (pullPxRef.current >= PULL_THRESHOLD_PX && window.scrollY <= 2) {
        runRefresh();
      } else {
        setSettling(true);
        setPullPx(0);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        resetGesture();
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', resetGesture, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.body.classList.remove('sn-ptr-enabled');
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', resetGesture);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [disabled, userToken, refreshProfile, activeBooking?._id, refreshBooking]);

  const isVisible = pullPx > 0 || refreshing;
  const isArmed = !refreshing && pullPx >= PULL_THRESHOLD_PX;
  const progress = Math.min(1, pullPx / PULL_THRESHOLD_PX);
  const label = refreshing
    ? 'Refreshing…'
    : isArmed
    ? 'Release to refresh'
    : 'Pull to refresh';

  if (disabled) return null;

  return (
    <div
      className={`sn-ptr${hasFixedHeader ? ' sn-ptr--overlay' : ''}${
        isVisible ? ' is-visible' : ''
      }${settling ? ' is-settling' : ''}${isArmed ? ' is-armed' : ''}${
        refreshing ? ' is-refreshing' : ''
      }`}
      style={{ height: `${pullPx}px` }}
      role="status"
      aria-live="polite"
      aria-hidden={!isVisible}
    >
      <div
        className="sn-ptr__inner"
        style={{
          opacity: isVisible ? Math.max(0.25, progress) : 0,
          transform: `translate3d(0, ${(1 - progress) * -8}px, 0)`,
        }}
      >
        <div className="sn-ptr__icons" aria-hidden="true">
          <img src={resolveAsset(PTR_TOOLS_ICON_ID)} alt="" width={34} height={34} className="sn-ptr__icon sn-ptr__icon--1" />
          <img src={resolveAsset(PTR_CLEANING_ICON_ID)} alt="" width={34} height={34} className="sn-ptr__icon sn-ptr__icon--2" />
          <img src={resolveAsset(PTR_PAINTING_ICON_ID)} alt="" width={34} height={34} className="sn-ptr__icon sn-ptr__icon--3" />
        </div>
        <span className="sn-ptr__label">{label}</span>
      </div>
      <div className="sn-ptr__progress" aria-hidden="true" />
    </div>
  );
};

export default PullToRefresh;
