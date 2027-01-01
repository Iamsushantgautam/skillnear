import React from 'react';
import { formatMoney } from '../../utils/serviceOptions';
import { formatCustomerFeeLines } from '../../utils/billingLabels';
import '../../styles/MobileCheckout.css';

/**
 * Shared customer-facing payment breakdown using the Checkout `.mco-bill` visual design.
 * Displays Service subtotal, optional Discount, every applied platform fee, tax, and
 * custom billing rule as its own row with its actual saved label and individual amount,
 * followed by Total payable. Never combines distinct charges into a single "Fee / Tax" row.
 */
const BillingBreakdown = ({
  subtotal = 0,
  subtotalLabel = 'Service subtotal',
  hideZeroSubtotal = false,
  discount = 0,
  feeBreakdown = [],
  fallbackLines = [],
  emptyFeeLabel = '',
  emptyFeeValue = '',
  preserveLabels = false,
  total = 0,
  totalLabel = 'Total payable',
  totalValue = '',
  strikethroughTotal = false,
  currency = 'INR',
  className = '',
  children = null,
}) => {
  const formattedLines = formatCustomerFeeLines(feeBreakdown, { preserveLabels });
  const linesToRender =
    formattedLines.length > 0
      ? formattedLines
      : Array.isArray(fallbackLines)
        ? fallbackLines
        : [];
  const showSubtotal = !hideZeroSubtotal || Number(subtotal) > 0;
  const rootClass = className ? `mco-bill ${className}` : 'mco-bill';

  return (
    <div className={rootClass}>
      {showSubtotal && (
        <div className="mco-bill__row">
          <span>{subtotalLabel}</span>
          <span>{formatMoney(subtotal, currency)}</span>
        </div>
      )}

      {Number(discount) > 0 && (
        <div className="mco-bill__row">
          <span>Discount</span>
          <span>-{formatMoney(discount, currency)}</span>
        </div>
      )}

      {linesToRender.length > 0 ? (
        linesToRender.map((line) => (
          <div key={line.key} className="mco-bill__row">
            <span>{line.label}</span>
            <span>{formatMoney(line.amount, currency)}</span>
          </div>
        ))
      ) : emptyFeeLabel ? (
        <div className="mco-bill__row">
          <span>{emptyFeeLabel}</span>
          <span>{emptyFeeValue || '—'}</span>
        </div>
      ) : null}

      <div className="mco-bill__divider" aria-hidden="true" />

      <div className="mco-bill__row mco-bill__total">
        <span>{totalLabel}</span>
        <span className={strikethroughTotal ? 'bs-amount--struck' : undefined}>
          {totalValue || formatMoney(total, currency)}
        </span>
      </div>

      {children}
    </div>
  );
};

export default BillingBreakdown;
