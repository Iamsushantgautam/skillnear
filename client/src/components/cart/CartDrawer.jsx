import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ShoppingBag, AlertTriangle } from 'lucide-react';
import useCartStore, { computeCartSummary, getLineKey } from '../../store/useCartStore';
import useCartQuote, {
  computeCartDisplayTotals,
  formatPlatformFeeLabel,
  getFeeBreakdownLines,
} from '../../hooks/useCartQuote';
import CartItem from './CartItem';
import BillingBreakdown from '../booking/BillingBreakdown';
import EmptyState from '../ui/EmptyState';

const CartDrawer = () => {
  const navigate = useNavigate();
  const {
    items,
    cartLocked,
    isDrawerOpen,
    closeDrawer,
    incrementItem,
    decrementItem,
    removeItem,
  } = useCartStore();
  const closeBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const { quote: liveQuote, loading: quoteLoading, error: quoteError } = useCartQuote({
    enabled: isDrawerOpen && !cartLocked && items.length > 0,
  });

  useEffect(() => {
    if (!isDrawerOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isDrawerOpen, closeDrawer]);

  if (!isDrawerOpen) return null;

  const summary = computeCartSummary(items);
  const hasUnavailable = items.some((i) => i.isAvailable === false);
  const totals = computeCartDisplayTotals(summary, liveQuote);
  const feeLines = getFeeBreakdownLines(liveQuote, totals.tax);
  const fallbackFeeLabel = formatPlatformFeeLabel(liveQuote);

  return (
    <div
      className="sn-overlay sn-overlay--bottom"
      role="dialog"
      aria-modal="true"
      aria-label="Your service cart"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <div className="sn-drawer animate-slide-in-right">
        <div className="sn-drawer-header">
          <div>
            <h2 className="sn-drawer-title">Your cart</h2>
            {summary.itemCount > 0 && (
              <p className="sn-cart-counts">
                {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'} · {summary.unitCount}{' '}
                {summary.unitCount === 1 ? 'unit' : 'units'}
              </p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="sn-drawer-close"
            aria-label="Close cart"
            onClick={closeDrawer}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="sn-drawer-body">
          {summary.itemCount === 0 ? (
            <EmptyState
              icon={ShoppingBag}
              title="Your cart is empty"
              description="Browse services and add the options you need to get started."
              action={
                <button
                  type="button"
                  className="sn-btn sn-btn--primary"
                  onClick={() => {
                    closeDrawer();
                    navigate('/');
                  }}
                >
                  Browse services
                </button>
              }
            />
          ) : (
            <>
              <div className="ssc-list sn-cart-group">
                {items.map((item) => {
                  const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
                  return (
                    <CartItem
                      key={lineKey}
                      item={item}
                      disabled={cartLocked}
                      onIncrement={() => incrementItem(lineKey)}
                      onDecrement={() => decrementItem(lineKey)}
                      onRemove={() => removeItem(lineKey)}
                    />
                  );
                })}
              </div>

              {summary.hasMultipleCategories && (
                <div className="sn-cart-warning" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>Only one category is allowed per booking. Remove items from other categories before checkout.</span>
                </div>
              )}
              {summary.hasMultipleProviders && (
                <div className="sn-cart-warning" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>All items in a booking must belong to the same provider.</span>
                </div>
              )}
              {hasUnavailable && (
                <div className="sn-cart-error" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>Remove unavailable options before checkout.</span>
                </div>
              )}
              {!cartLocked && quoteError && (
                <div className="sn-cart-error" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>{quoteError}</span>
                </div>
              )}
            </>
          )}
        </div>

        {summary.itemCount > 0 && (
          <div className="sn-drawer-footer">
            <BillingBreakdown
              subtotal={totals.subtotal}
              fallbackLines={feeLines}
              emptyFeeLabel={fallbackFeeLabel}
              emptyFeeValue={quoteLoading ? 'Calculating…' : '—'}
              total={totals.totalPrice}
              currency={summary.currency}
              className="sn-cart-totals-bill"
            />
            <button
              type="button"
              className="sn-btn sn-btn--primary sn-btn--full"
              disabled={
                cartLocked ||
                hasUnavailable ||
                summary.hasMultipleProviders ||
                summary.hasMultipleCategories ||
                Boolean(quoteError) ||
                (!liveQuote && quoteLoading)
              }
              onClick={() => {
                closeDrawer();
                navigate('/checkout');
              }}
            >
              Proceed to checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CartDrawer;
