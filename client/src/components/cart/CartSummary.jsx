import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ShoppingCart } from 'lucide-react';
import useCartStore, { computeCartSummary, getLineKey } from '../../store/useCartStore';
import useCartQuote, {
  computeCartDisplayTotals,
  formatPlatformFeeLabel,
  getFeeBreakdownLines,
} from '../../hooks/useCartQuote';
import CartItem from './CartItem';
import BillingBreakdown from '../booking/BillingBreakdown';

const CartSummary = ({
  title = 'Your cart',
  ctaLabel = 'Proceed to checkout',
  ctaTo = '/checkout',
  onCtaClick,
  showItems = true,
  readOnly = false,
  serverQuote = null,
}) => {
  const { items, cartLocked, incrementItem, decrementItem, removeItem } = useCartStore();
  const summary = computeCartSummary(items);
  const {
    quote: liveQuote,
    loading: quoteLoading,
    error: quoteError,
  } = useCartQuote({
    enabled: !serverQuote && !cartLocked && summary.itemCount > 0,
  });
  const activeQuote = serverQuote || liveQuote;

  if (summary.itemCount === 0) {
    return (
      <div className="sn-cart-panel" style={{ padding: '32px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
        <ShoppingCart size={36} strokeWidth={1.5} style={{ opacity: 0.45, margin: '0 auto 10px', display: 'block' }} aria-hidden="true" />
        <p className="text-small">No items in your cart</p>
      </div>
    );
  }

  const hasUnavailable = items.some((i) => i.isAvailable === false);
  const totals = computeCartDisplayTotals(summary, activeQuote);
  const feeLines = getFeeBreakdownLines(activeQuote, totals.tax);
  const fallbackFeeLabel = formatPlatformFeeLabel(activeQuote);

  return (
    <div className="sn-cart-panel">
      <div className="sn-cart-heading-row">
        <h2 className="sn-cart-heading">{title}</h2>
        <span className="sn-cart-counts">
          {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'} · {summary.unitCount}{' '}
          {summary.unitCount === 1 ? 'unit' : 'units'}
        </span>
      </div>

      {showItems && (
        <div className="ssc-list sn-cart-group">
          {items.map((item) => {
            const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
            return (
              <CartItem
                key={lineKey}
                item={item}
                readOnly={readOnly}
                disabled={cartLocked}
                onIncrement={() => incrementItem(lineKey)}
                onDecrement={() => decrementItem(lineKey)}
                onRemove={() => removeItem(lineKey)}
              />
            );
          })}
        </div>
      )}

      {summary.hasMultipleCategories && (
        <div className="sn-cart-warning" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>Only one category is allowed per booking. Remove items from other categories before checkout.</span>
        </div>
      )}

      {summary.hasMultipleProviders && (
        <div className="sn-cart-warning" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>Remove items so all services belong to one provider before checkout.</span>
        </div>
      )}

      {hasUnavailable && (
        <div className="sn-cart-error" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>Remove unavailable options before proceeding to checkout.</span>
        </div>
      )}

      {!serverQuote && !cartLocked && quoteError && (
        <div className="sn-cart-error" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>{quoteError}</span>
        </div>
      )}

      <BillingBreakdown
        subtotal={totals.subtotal}
        fallbackLines={feeLines}
        emptyFeeLabel={fallbackFeeLabel}
        emptyFeeValue={quoteLoading ? 'Calculating…' : '—'}
        total={totals.totalPrice}
        currency={summary.currency}
        className="sn-cart-totals"
      />

      {!readOnly && ctaLabel && (
        <div style={{ marginTop: 16 }}>
          {onCtaClick ? (
            <button
              type="button"
              className="sn-btn sn-btn--primary sn-btn--full"
              disabled={
                cartLocked ||
                hasUnavailable ||
                summary.hasMultipleProviders ||
                summary.hasMultipleCategories ||
                Boolean(!serverQuote && quoteError) ||
                (!activeQuote && quoteLoading)
              }
              onClick={onCtaClick}
            >
              {ctaLabel}
            </button>
          ) : (
            <Link
              to={ctaTo}
              className="sn-btn sn-btn--primary sn-btn--full"
              aria-disabled={
                cartLocked ||
                hasUnavailable ||
                summary.hasMultipleProviders ||
                summary.hasMultipleCategories ||
                Boolean(!serverQuote && quoteError) ||
                (!activeQuote && quoteLoading) ||
                undefined
              }
              onClick={(e) => {
                if (
                  cartLocked ||
                  hasUnavailable ||
                  summary.hasMultipleProviders ||
                  summary.hasMultipleCategories ||
                  Boolean(!serverQuote && quoteError) ||
                  (!activeQuote && quoteLoading)
                ) {
                  e.preventDefault();
                }
              }}
            >
              {ctaLabel}
            </Link>
          )}
        </div>
      )}
    </div>
  );
};

export default CartSummary;
