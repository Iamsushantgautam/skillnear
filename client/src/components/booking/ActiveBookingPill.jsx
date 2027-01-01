import React, { useEffect, useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Search, CheckCircle2, WifiOff, AlertCircle, Clock } from 'lucide-react';
import { useBookingStatus } from '../../context/BookingStatusProvider';
import { getSearchTimerSnapshot } from '../../utils/bookingSearchTimer';
import useCartStore, { computeCartSummary } from '../../store/useCartStore';
import useChatUnreadStore from '../../store/useChatUnreadStore';
import '../../styles/ProviderFinding.css';

const ActiveBookingPill = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { activeBooking, matchState, connectionState, serverClockOffsetMs, refreshBooking } =
    useBookingStatus();
  const cartItems = useCartStore((s) => s.items);
  const { unitCount } = computeCartSummary(cartItems);
  const bookingId = activeBooking?._id ? String(activeBooking._id) : '';
  const unreadCount = useChatUnreadStore((s) =>
    bookingId ? Number(s.unreadByBooking?.[bookingId] || 0) : 0
  );

  const shouldTick =
    Boolean(bookingId) &&
    (matchState === 'SEARCHING' || matchState === 'AWAITING_EXTENSION_DECISION');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const syncedDeadlinesRef = useRef(new Set());

  useEffect(() => {
    if (!shouldTick) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [shouldTick]);

  const timer = getSearchTimerSnapshot(activeBooking, nowMs + (serverClockOffsetMs || 0));

  useEffect(() => {
    if (!bookingId || !shouldTick || !timer.deadlineReached) return;
    const key = `${bookingId}:${timer.mode}:${activeBooking?.searchExpiresAt || ''}:${activeBooking?.searchDecisionExpiresAt || ''}`;
    if (syncedDeadlinesRef.current.has(key)) return;
    syncedDeadlinesRef.current.add(key);
    refreshBooking(bookingId);
  }, [
    bookingId,
    shouldTick,
    timer.deadlineReached,
    timer.mode,
    activeBooking?.searchExpiresAt,
    activeBooking?.searchDecisionExpiresAt,
    refreshBooking,
  ]);

  // Never show on full-screen finding, chat, checkout, or when cancelled/idle/completed
  if (!bookingId) return null;
  if (pathname.startsWith('/finding/') || pathname.startsWith('/chat')) return null;
  if (pathname.startsWith('/checkout') || pathname.startsWith('/book/')) return null;
  if (matchState === 'IDLE' || matchState === 'CANCELLED') return null;
  if (matchState === 'ACCEPTED' && ['completed', 'delivered'].includes(activeBooking.status)) {
    return null;
  }

  const isHourly = activeBooking?.bookingMode === 'HOURLY_PROVIDER';

  let label = isHourly
    ? 'Hourly request pending'
    : timer.remainingLabel
    ? `Finding provider · ${timer.remainingLabel}`
    : 'Finding your provider…';
  let Icon = Search;
  let showPulse = true;

  if (connectionState === 'CONNECTION_LOST') {
    label = 'Reconnecting booking…';
    Icon = WifiOff;
    showPulse = false;
  } else if (matchState === 'AWAITING_EXTENSION_DECISION') {
    label = timer.remainingLabel
      ? `No provider yet · ${timer.remainingLabel}`
      : 'No provider yet · Extend?';
    Icon = Clock;
    showPulse = true;
  } else if (matchState === 'ACCEPTED') {
    if (activeBooking.status === 'in_progress') {
      label = 'Service in progress';
      Icon = Clock;
      showPulse = true;
    } else {
      label = 'Provider assigned';
      Icon = CheckCircle2;
      showPulse = false;
    }
  } else if (matchState === 'NO_PROVIDER_AVAILABLE') {
    label = 'No provider found · Retry';
    Icon = AlertCircle;
    showPulse = false;
  }

  const hasMobileCartBar = unitCount > 0 && pathname.startsWith('/categories/');

  return (
    <button
      type="button"
      className={`pfind-pill${hasMobileCartBar ? ' pfind-pill--above-cart' : ''}`}
      onClick={() => navigate(isHourly ? `/bookings/${bookingId}` : `/finding/${bookingId}`)}
      aria-label={`${label}${unreadCount > 0 ? `, ${unreadCount} unread messages` : ''}. Open active booking screen.`}
    >
      <span className="pfind-pill__indicator" aria-hidden="true">
        {showPulse && <span className="pfind-pill__pulse" />}
        <Icon size={14} strokeWidth={2.2} />
      </span>
      <span className="pfind-pill__label pfind-mono">{label}</span>
      {unreadCount > 0 && (
        <span
          style={{
            minWidth: 18,
            height: 18,
            padding: '0 5px',
            borderRadius: 999,
            backgroundColor: '#ffffff',
            color: '#0f0f0f',
            fontSize: 11,
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            lineHeight: 1,
          }}
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
      <ChevronRight size={16} className="pfind-pill__chevron" aria-hidden="true" />
    </button>
  );
};

export default ActiveBookingPill;
