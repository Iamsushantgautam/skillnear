import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  WifiOff,
  AlertCircle,
  XCircle,
  Phone,
  MessageSquare,
  RefreshCw,
  HelpCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useBookingStatus } from '../../context/BookingStatusProvider';
import useChatUnreadStore from '../../store/useChatUnreadStore';
import { deriveLocalMatchState } from '../../utils/bookingMatchState';
import { getServiceTimingState } from '../../utils/bookingTime';
import { getSearchTimerSnapshot } from '../../utils/bookingSearchTimer';
import { formatMoney } from '../../utils/serviceOptions';
import { resolveLegacyBookingFeeLines } from '../../utils/billingLabels';
import { resolveBookingPaymentDisplay } from '../../utils/bookingStatus';
import { LoadingBoundary, SkeletonAvatar, SkeletonText } from '../../components/ui/Skeleton';
import { resolveItemCategory } from '../../utils/itemName';
import { buildItemImagePayload } from '../../utils/serviceImages';
import { CUSTOMER_ROUTES } from '../../utils/routes';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../../utils/userProfile';
import ProviderFindingAnimation from '../../components/booking/ProviderFindingAnimation';
import ProviderJourneyMap from '../../components/booking/ProviderJourneyMap';
import SelectedServiceCard from '../../components/booking/SelectedServiceCard';
import SelectedServicesSummaryCard from '../../components/booking/SelectedServicesSummaryCard';
import BillingBreakdown from '../../components/booking/BillingBreakdown';
import MobileCheckoutSheet from '../../components/booking/MobileCheckoutSheet';
import CancelRequestDialog from '../../components/booking/CancelRequestDialog';
import SearchExtendDialog from '../../components/booking/SearchExtendDialog';
import Button from '../../components/ui/Button';
import '../../styles/BookedServiceSystem.css';
import '../../styles/MobileCheckout.css';
import '../../styles/ProviderFinding.css';

const PAYMENT_STATUS_LABELS = {
  paid: 'Paid',
  refunded: 'Refunded',
  failed: 'Payment failed',
  unpaid: 'Unpaid',
  pending: 'Pay later',
};

const buildBookingServicesSnapshot = (booking) => {
  const currency = booking?.currency || 'INR';

  const rawItems = Array.isArray(booking?.items) ? booking.items : [];
  const items = rawItems.map((item, idx) => {
    const unitPrice = Number.isFinite(Number(item?.unitPricePaise))
      ? Number(item.unitPricePaise) / 100
      : Number(item?.unitPrice || 0);
    const qty = Math.max(1, Number(item?.quantity || 1));
    return {
      ...item,
      _snapshotKey: item?.serviceItemId || `${item?.service || idx}-${item?.variantId || idx}`,
      ...buildItemImagePayload(item),
      category: resolveItemCategory(item, booking, ''),
      unitPrice,
      quantity: qty,
      currency: item?.currency || currency,
      isAvailable: true,
    };
  });

  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))];
  const categoryLabel =
    categories.length === 1
      ? categories[0]
      : categories.length > 1
        ? categories.join(', ')
        : resolveItemCategory(null, booking, 'Selected services');

  const itemCount = items.length;
  const unitCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotalPaise = Number.isFinite(Number(booking?.subtotalPaise))
    ? Math.max(0, Math.round(Number(booking.subtotalPaise)))
    : Math.max(0, Math.round(Number(booking?.subtotal || 0) * 100));
  const discountPaise = Number.isFinite(Number(booking?.discountPaise))
    ? Math.max(0, Math.round(Number(booking.discountPaise)))
    : 0;
  const platformFeePaise = Number.isFinite(Number(booking?.platformFeePaise))
    ? Math.max(0, Math.round(Number(booking.platformFeePaise)))
    : 0;
  const taxPaise = Number.isFinite(Number(booking?.taxPaise))
    ? Math.max(0, Math.round(Number(booking.taxPaise)))
    : Math.max(0, Math.round(Number(booking?.tax || 0) * 100));
  const totalPayablePaise = Number.isFinite(Number(booking?.totalPricePaise))
    ? Math.max(0, Math.round(Number(booking.totalPricePaise)))
    : Math.max(0, Math.round(Number(booking?.totalPrice ?? 0) * 100));
  const subtotal = subtotalPaise / 100;
  const discount = discountPaise / 100;
  const rawFeeBreakdown = Array.isArray(booking?.customerFeeBreakdown) && booking.customerFeeBreakdown.length > 0
    ? booking.customerFeeBreakdown
    : Array.isArray(booking?.paymentSummary?.feeBreakdown) && booking.paymentSummary.feeBreakdown.length > 0
      ? booking.paymentSummary.feeBreakdown
      : [];
  const legacyFeeLines =
    rawFeeBreakdown.length === 0
      ? resolveLegacyBookingFeeLines({
          subtotalPaise,
          discountPaise,
          platformFeePaise,
          taxPaise,
          totalPaise: totalPayablePaise,
        })
      : [];
  const totalPayable = totalPayablePaise / 100;
  const paymentDisplay = resolveBookingPaymentDisplay(booking);
  const refundedAmount = paymentDisplay.refundedPaise / 100;
  const cancellationFeeAmount = paymentDisplay.cancellationFeePaise / 100;
  const isPaid = paymentDisplay.paymentStatus === 'paid';
  const summaryStatusLabel = paymentDisplay.isCancelled || paymentDisplay.isTestPayment
    ? paymentDisplay.label
    : PAYMENT_STATUS_LABELS[paymentDisplay.paymentStatus] || paymentDisplay.label;

  return {
    items,
    itemCount,
    unitCount,
    categoryLabel,
    currency,
    subtotal,
    discount,
    rawFeeBreakdown,
    legacyFeeLines,
    totalPayable,
    isCancelled: paymentDisplay.isCancelled,
    isPaid,
    refundedAmount,
    cancellationFeeAmount,
    strikethroughTotal: paymentDisplay.strikethroughTotal,
    statusLabel: summaryStatusLabel,
    totalLabel: paymentDisplay.totalLabel,
    summaryStatusLabel,
    paymentStatusLabel: paymentDisplay.label,
    paymentTone: paymentDisplay.tone,
  };
};

const ProviderFindingPage = () => {
  const { bookingId } = useParams();
  const navigate = useNavigate();
  const {
    activeBooking,
    connectionState,
    serverClockOffsetMs,
    refreshBooking,
    cancelBooking,
    extendBookingSearch,
    retryBooking,
    clearActiveBooking,
  } = useBookingStatus();

  const [initialLoading, setInitialLoading] = useState(
    () => !activeBooking || String(activeBooking._id) !== String(bookingId)
  );
  const [loadError, setLoadError] = useState('');
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [servicesSheetOpen, setServicesSheetOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [extending, setExtending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const deadlineSyncRef = React.useRef(new Set());
  const chatUnreadCount = useChatUnreadStore((s) =>
    Number(s.unreadByBooking?.[String(bookingId || '')] || 0)
  );

  const loadSnapshot = useCallback(async () => {
    if (!bookingId) return;
    setLoadError('');
    const result = await refreshBooking(bookingId);
    if (!result && !navigator.onLine) {
      setLoadError('You appear to be offline. Waiting to reconnect…');
    } else if (!result) {
      setLoadError('Could not load this booking request right now.');
    }
    setInitialLoading(false);
  }, [bookingId, refreshBooking]);

  useEffect(() => {
    let cancelled = false;
    refreshBooking(bookingId).then((result) => {
      if (cancelled) return;
      if (!result && (!activeBooking || String(activeBooking._id) !== String(bookingId))) {
        setLoadError(
          navigator.onLine
            ? 'Could not load this booking request.'
            : 'You appear to be offline. Waiting to reconnect…'
        );
      }
      setInitialLoading(false);
    });
    return () => {
      cancelled = true;
    };
    // Run on route bookingId change only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  const booking =
    activeBooking && String(activeBooking._id) === String(bookingId) ? activeBooking : null;
  const viewState = booking ? deriveLocalMatchState(booking) : 'IDLE';
  const timing = getServiceTimingState(booking, nowMs);
  const timer = getSearchTimerSnapshot(booking, nowMs + (serverClockOffsetMs || 0));
  const isInProgress = booking?.status === 'in_progress';
  const isEnRoute =
    viewState === 'ACCEPTED' &&
    booking?.status === 'confirmed' &&
    !booking?.serviceOtpVerifiedAt;
  const isSearchTicking =
    viewState === 'SEARCHING' || viewState === 'AWAITING_EXTENSION_DECISION';

  useEffect(() => {
    if (!isSearchTicking && !isInProgress && !isEnRoute) return undefined;
    const stepMs = isSearchTicking ? 1000 : 30000;
    const id = window.setInterval(() => setNowMs(Date.now()), stepMs);
    return () => window.clearInterval(id);
  }, [isSearchTicking, isInProgress, isEnRoute]);

  useEffect(() => {
    if (!booking?._id || !isSearchTicking || !timer.deadlineReached) return;
    const key = `${booking._id}:${timer.mode}:${booking.searchExpiresAt || ''}:${booking.searchDecisionExpiresAt || ''}`;
    if (deadlineSyncRef.current.has(key)) return;
    deadlineSyncRef.current.add(key);
    refreshBooking(booking._id);
  }, [
    booking?._id,
    booking?.searchExpiresAt,
    booking?.searchDecisionExpiresAt,
    isSearchTicking,
    timer.deadlineReached,
    timer.mode,
    refreshBooking,
  ]);

  const handleBackHome = () => {
    navigate('/');
  };

  const handleConfirmCancel = async (
    reason = 'CUSTOMER_CANCELLED',
    { reasonCode = '', customReason = '' } = {}
  ) => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await cancelBooking(bookingId, { reason, reasonCode, customReason });
      setShowCancelDialog(false);
      toast.success(
        reason === 'NO_PROVIDER_FOUND'
          ? 'Booking cancelled. Saved under Cancelled bookings.'
          : 'Booking request cancelled.'
      );
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not cancel booking request.');
    } finally {
      setCancelling(false);
    }
  };

  const handleExtendSearch = async () => {
    if (extending || cancelling) return;
    setExtending(true);
    try {
      const res = await extendBookingSearch(bookingId);
      if (res?.ok) {
        setNowMs(Date.now());
        toast.success(`Search extended by ${timer.extensionDurationLabel}.`);
      } else if (res) {
        toast.error(res?.message || 'Could not extend search.');
      }
    } finally {
      setExtending(false);
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      const res = await retryBooking(bookingId);
      if (res?.ok) {
        toast.success('Searching nearby providers again…');
      } else {
        toast.error(res?.message || 'No eligible nearby provider is available right now.');
      }
    } finally {
      setRetrying(false);
    }
  };

  const handleDoneHome = () => {
    if (viewState === 'CANCELLED' || ['completed', 'delivered'].includes(booking?.status)) {
      clearActiveBooking();
    }
    navigate('/');
  };

  const provider = booking?.provider && typeof booking.provider === 'object' ? booking.provider : null;
  const providerName = provider ? getUserDisplayName(provider) : 'Assigned provider';
  const locality = booking?.address?.locality || '';
  const city = booking?.address?.city || 'Lucknow';

  const cancellationReasonText = String(booking?.cancellationReasonDisplay || '').trim();
  const isRealPaid = String(booking?.paymentStatus || '').toLowerCase() === 'paid';
  const isUtrPending = String(booking?.utrStatus || '').toUpperCase() === 'PENDING_VERIFICATION' && !isRealPaid;
  const servicesSnapshot = useMemo(
    () => (booking ? buildBookingServicesSnapshot(booking) : null),
    [booking]
  );

  return (
    <div className="pfind-page">
      <header className="pfind-topbar">
        <button
          type="button"
          className="pfind-back-btn"
          onClick={handleBackHome}
          aria-label="Back to home without cancelling request"
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <span className="pfind-brand">SkillNear</span>
        <span className="pfind-topbar-spacer" aria-hidden="true" />
      </header>

      {connectionState === 'CONNECTION_LOST' && (
        <div className="pfind-reconnect-banner" role="status" aria-live="polite">
          <WifiOff size={15} aria-hidden="true" />
          <span>Connection lost — reconnecting to live status…</span>
        </div>
      )}

      <main className={`pfind-body${viewState === 'ACCEPTED' ? ' pfind-body--assigned' : ''}`}>
        {initialLoading && !booking ? (
          <LoadingBoundary loading label="Loading booking status" className="pfind-anim">
            <SkeletonAvatar loading size={140} style={{ marginBottom: 20 }} />
            <SkeletonText loading width={220} height={24} style={{ marginBottom: 10 }} />
            <SkeletonText loading width={260} height={15} />
          </LoadingBoundary>
        ) : !booking ? (
          <div className="pfind-state-hero">
            <div className="pfind-state-icon pfind-state-icon--muted" aria-hidden="true">
              <AlertCircle size={28} />
            </div>
            <h1 className="pfind-anim__title">Unable to load request</h1>
            <p className="pfind-anim__subtitle">
              {loadError || 'This booking request could not be found.'}
            </p>
            <div className="pfind-actions" style={{ marginTop: 20, width: '100%' }}>
              <div className="pfind-actions-row">
                <Button variant="primary" icon={<RefreshCw size={15} aria-hidden="true" />} onClick={loadSnapshot}>
                  Try again
                </Button>
                <Button variant="outline" onClick={handleBackHome}>
                  Back to home
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {viewState === 'SEARCHING' && (
              <>
                <ProviderFindingAnimation
                  locality={locality}
                  city={city}
                  countdownLabel={timer.remainingLabel}
                />
                <SelectedServicesSummaryCard
                  snapshot={servicesSnapshot}
                  onViewAll={() => setServicesSheetOpen(true)}
                />
                <div className="pfind-actions">
                  <button
                    type="button"
                    className="pfind-cancel-link"
                    onClick={() => setShowCancelDialog(true)}
                  >
                    Cancel request
                  </button>
                </div>
              </>
            )}

            {viewState === 'AWAITING_EXTENSION_DECISION' && (
              <>
                <div className="pfind-state-hero" role="status" aria-live="polite">
                  <div className="pfind-state-icon pfind-state-icon--muted" aria-hidden="true">
                    <AlertCircle size={30} />
                  </div>
                  <h1 className="pfind-anim__title">No provider found yet</h1>
                  <p className="pfind-anim__subtitle">
                    Search is paused while you decide whether to extend for +{timer.extensionDurationLabel} or cancel.
                  </p>
                </div>

                <SelectedServicesSummaryCard
                  snapshot={servicesSnapshot}
                  onViewAll={() => setServicesSheetOpen(true)}
                />

                <div className="pfind-actions">
                  <div className="pfind-actions-row">
                    <Button
                      variant="primary"
                      loading={extending}
                      disabled={cancelling}
                      onClick={handleExtendSearch}
                    >
                      Extend Search (+{timer.extensionDurationLabel})
                    </Button>
                    <Button
                      variant="outline"
                      loading={cancelling}
                      disabled={extending}
                      onClick={() => handleConfirmCancel('NO_PROVIDER_FOUND')}
                    >
                      Cancel Booking
                    </Button>
                  </div>
                </div>
              </>
            )}

            {viewState === 'ACCEPTED' && (
              <div className="pfind-assigned-grid">
                <div className="pfind-assigned__main">
                  {isEnRoute ? (
                    <ProviderJourneyMap
                      address={booking.address}
                      providerLocation={booking.providerLocation}
                      providerName={providerName}
                      nowMs={nowMs}
                    />
                  ) : (
                    <div className="pfind-state-hero pfind-state-hero--card" role="status" aria-live="polite">
                      <div className="pfind-state-icon pfind-state-icon--success" aria-hidden="true">
                        <CheckCircle2 size={32} />
                      </div>
                      <h1 className="pfind-anim__title">
                        {booking.status === 'in_progress'
                          ? 'Service in progress'
                          : 'Service completed'}
                      </h1>
                      <p className="pfind-anim__subtitle">
                        {booking.status === 'in_progress'
                          ? timing.durationLabel
                            ? `Elapsed time: ${timing.durationLabel}`
                            : 'Your Service Start PIN was verified and work has started.'
                          : 'Thank you for using SkillNear. Your service is complete.'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="pfind-assigned__side">
                  {provider && (
                    <div className="pfind-provider-row">
                      <img
                        src={getUserAvatarSrc(provider)}
                        alt=""
                        width={44}
                        height={44}
                        className="pfind-provider-avatar"
                        onError={(e) => {
                          e.currentTarget.src = createInitialsAvatar(providerName);
                        }}
                      />
                      <div className="pfind-provider-meta">
                        {isEnRoute && (
                          <span className="pfind-provider-status">Provider assigned</span>
                        )}
                        <span className="pfind-provider-name">{providerName}</span>
                        <span className="pfind-provider-sub">
                          {provider.phone ? provider.phone : 'Assigned SkillNear professional'}
                        </span>
                      </div>
                      {['confirmed', 'in_progress', 'revision_requested'].includes(booking.status) && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="pfind-back-btn"
                            style={{ position: 'relative' }}
                            aria-label={`Message ${providerName}${chatUnreadCount > 0 ? ` (${chatUnreadCount} unread)` : ''}`}
                            onClick={() =>
                              navigate(`/chat?booking=${booking._id}`, {
                                state: { from: `/finding/${booking._id}` },
                              })
                            }
                          >
                            <MessageSquare size={18} aria-hidden="true" />
                            {chatUnreadCount > 0 && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: -4,
                                  right: -4,
                                  minWidth: 18,
                                  height: 18,
                                  padding: '0 4px',
                                  borderRadius: 999,
                                  background: '#0f0f0f',
                                  color: '#ffffff',
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                              </span>
                            )}
                          </button>
                          {provider.phone && (
                            <a
                              href={`tel:${provider.phone}`}
                              className="pfind-back-btn"
                              aria-label={`Call ${providerName}`}
                            >
                              <Phone size={18} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {['completed', 'delivered'].includes(booking.status) && (
                    <div className="pfind-pay-row">
                      <div className="pfind-pay-row__meta">
                        <span className="pfind-pay-row__label">Payment status</span>
                        <span className="pfind-pay-row__val">
                          {isRealPaid
                            ? `Paid${booking.paymentMode ? ` · ${booking.paymentMode}` : ''}`
                            : isUtrPending
                            ? `Pending Verification${booking.utrNumber ? ` · UTR ${booking.utrNumber}` : ''}`
                            : 'Payment Pending'}
                        </span>
                      </div>
                    </div>
                  )}
                  {booking.status === 'confirmed' && booking.serviceStartOtp && (
                    <div className="pfind-otp-box">
                      <div className="pfind-otp-meta">
                        <p className="pfind-otp-label">Service Start PIN</p>
                        <div className="pfind-otp-code" aria-label={`Service Start PIN ${booking.serviceStartOtp}`}>
                          {booking.serviceStartOtp}
                        </div>
                        <p className="pfind-otp-hint">
                          Share your profile Service Start PIN only when the provider arrives.
                        </p>
                      </div>

                    </div>
                  )}

                  <SelectedServicesSummaryCard
                    snapshot={servicesSnapshot}
                    onViewAll={() => setServicesSheetOpen(true)}
                  />
                  <div className="pfind-actions">
                    <div className="pfind-actions-row">
                      {['completed', 'delivered'].includes(booking.status) && (
                        <Button variant="outline" onClick={() => navigate(`/invoice/${booking._id}`)}>
                          View invoice
                        </Button>
                      )}
                      <Button variant="primary" onClick={handleDoneHome}>
                        Back to home
                      </Button>
                    </div>
                    {['completed', 'delivered'].includes(booking.status) && (
                      <Button
                        variant="outline"
                        className="pfind-support-btn"
                        icon={<HelpCircle size={15} aria-hidden="true" />}
                        onClick={() =>
                          navigate(
                            `${CUSTOMER_ROUTES.ACCOUNT_SUPPORT}?booking=${encodeURIComponent(booking._id)}`
                          )
                        }
                      >
                        Help &amp; Support
                      </Button>
                    )}
                    {booking.status === 'confirmed' && (
                      <button
                        type="button"
                        className="pfind-cancel-link"
                        onClick={() => setShowCancelDialog(true)}
                      >
                        Cancel request
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {viewState === 'NO_PROVIDER_AVAILABLE' && (
              <>
                <div className="pfind-state-hero" role="status" aria-live="polite">
                  <div className="pfind-state-icon pfind-state-icon--muted" aria-hidden="true">
                    <AlertCircle size={30} />
                  </div>
                  <h1 className="pfind-anim__title">No provider available right now</h1>
                  <p className="pfind-anim__subtitle">
                    We couldn&apos;t match an available professional near {[locality, city].filter(Boolean).join(', ') || 'your area'} yet. Try searching again or cancel this request.
                  </p>
                </div>

                <SelectedServicesSummaryCard
                  snapshot={servicesSnapshot}
                  onViewAll={() => setServicesSheetOpen(true)}
                />

                <div className="pfind-actions">
                  <div className="pfind-actions-row">
                    <Button
                      variant="primary"
                      loading={retrying}
                      icon={<RefreshCw size={15} aria-hidden="true" />}
                      onClick={handleRetry}
                    >
                      Retry search
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowCancelDialog(true)}
                    >
                      Cancel request
                    </Button>
                  </div>
                </div>
              </>
            )}

            {viewState === 'CANCELLED' && (
              <>
                <div className="pfind-state-hero" role="status" aria-live="polite">
                  <div className="pfind-state-icon pfind-state-icon--muted" aria-hidden="true">
                    <XCircle size={30} />
                  </div>
                  <h1 className="pfind-anim__title">
                    {booking?.cancellationReason === 'NO_PROVIDER_FOUND'
                      ? 'No provider found — booking cancelled'
                      : 'Request cancelled'}
                  </h1>
                  <p className="pfind-anim__subtitle">
                    {booking?.cancellationReason === 'NO_PROVIDER_FOUND'
                      ? 'No eligible nearby provider accepted in time. Your booking history is preserved under Cancelled bookings.'
                      : 'Search has stopped and nearby providers were notified. You can book again whenever you’re ready.'}
                  </p>
                </div>

                {cancellationReasonText && (
                  <section className="pfind-pay-row" aria-label="Cancellation reason">
                    <div className="pfind-pay-row__meta">
                      <span className="pfind-pay-row__label">Cancellation reason</span>
                      <span className="pfind-pay-row__val" style={{ fontWeight: 600, wordBreak: 'break-word' }}>
                        {cancellationReasonText}
                      </span>
                    </div>
                  </section>
                )}

                <SelectedServicesSummaryCard
                  snapshot={servicesSnapshot}
                  onViewAll={() => setServicesSheetOpen(true)}
                />

                <div className="pfind-actions">
                  <div className="pfind-actions-row">
                    <Button
                      variant="primary"
                      onClick={() => {
                        const catSlug =
                          booking?.service?.categoryId?.slug ||
                          booking?.service?.category ||
                          '';
                        clearActiveBooking();
                        navigate(catSlug ? `/categories/${encodeURIComponent(catSlug)}` : '/');
                      }}
                    >
                      Book again
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        clearActiveBooking();
                        navigate('/bookings?status=cancelled');
                      }}
                    >
                      View cancelled bookings
                    </Button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </main>

      <MobileCheckoutSheet
        open={servicesSheetOpen && Boolean(servicesSnapshot?.itemCount)}
        desktopDialog
        title="Selected services"
        subtitle={
          servicesSnapshot
            ? `${servicesSnapshot.itemCount} ${servicesSnapshot.itemCount === 1 ? 'item' : 'items'} · ${servicesSnapshot.unitCount} ${servicesSnapshot.unitCount === 1 ? 'unit' : 'units'}`
            : ''
        }
        onClose={() => setServicesSheetOpen(false)}
      >
        {servicesSnapshot && (
          <div className="pfind-services-sheet">
            <div className="ssc-list pfind-services-sheet__list">
              {servicesSnapshot.items.map((item) => (
                <SelectedServiceCard key={item._snapshotKey} item={item} readOnly />
              ))}
            </div>

            <BillingBreakdown
              subtotal={servicesSnapshot.subtotal}
              hideZeroSubtotal
              discount={servicesSnapshot.discount}
              feeBreakdown={servicesSnapshot.rawFeeBreakdown}
              fallbackLines={servicesSnapshot.legacyFeeLines}
              totalLabel={servicesSnapshot.totalLabel}
              total={servicesSnapshot.totalPayable}
              strikethroughTotal={servicesSnapshot.strikethroughTotal}
              currency={servicesSnapshot.currency}
              className="pfind-services-sheet__bill"
            >
              {servicesSnapshot.isCancelled && (
                <>
                  {servicesSnapshot.cancellationFeeAmount > 0 && (
                    <div className="mco-bill__row">
                      <span>Cancellation charge</span>
                      <span>
                        {formatMoney(servicesSnapshot.cancellationFeeAmount, servicesSnapshot.currency)}
                      </span>
                    </div>
                  )}
                  <div className="mco-bill__row">
                    <span>Payment status</span>
                    <span>{servicesSnapshot.paymentStatusLabel}</span>
                  </div>
                  {servicesSnapshot.refundedAmount > 0 && (
                    <div className="mco-bill__row">
                      <span>Refunded</span>
                      <span>
                        {formatMoney(servicesSnapshot.refundedAmount, servicesSnapshot.currency)}
                      </span>
                    </div>
                  )}
                </>
              )}
            </BillingBreakdown>
          </div>
        )}
      </MobileCheckoutSheet>

      <SearchExtendDialog
        open={viewState === 'AWAITING_EXTENSION_DECISION'}
        extending={extending}
        cancelling={cancelling}
        extensionDurationLabel={timer.extensionDurationLabel}
        extensionsRemaining={timer.extensionsRemaining}
        maxExtensions={timer.maxExtensions}
        decisionCountdownLabel={timer.remainingLabel}
        onExtend={handleExtendSearch}
        onCancel={() => handleConfirmCancel('NO_PROVIDER_FOUND')}
      />

      <CancelRequestDialog
        open={showCancelDialog}
        cancelling={cancelling}
        requireReason={booking?.status === 'confirmed'}
        onClose={() => setShowCancelDialog(false)}
        onConfirm={(details) => handleConfirmCancel('CUSTOMER_CANCELLED', details)}
      />
    </div>
  );
};

export default ProviderFindingPage;
