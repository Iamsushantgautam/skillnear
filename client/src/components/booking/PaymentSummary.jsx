import React from 'react';
import { formatMoney } from '../../utils/serviceOptions';
import { resolveLegacyBookingFeeLines } from '../../utils/billingLabels';
import { formatPaymentModeLabel, resolveBookingPaymentDisplay } from '../../utils/bookingStatus';
import { PaymentStatusText } from './BookingStatusText';
import BillingBreakdown from './BillingBreakdown';
import '../../styles/BookedServiceSystem.css';

const PaymentSummary = ({ booking }) => {
  const currency = booking?.currency || 'INR';
  const ps = booking?.paymentSummary || {};
  const paymentDisplay = resolveBookingPaymentDisplay(booking);

  const subtotalPaise = Number.isFinite(Number(ps.subtotalPaise))
    ? Math.max(0, Math.round(Number(ps.subtotalPaise)))
    : Math.max(0, Math.round(Number(booking?.subtotal || 0) * 100));
  const discountPaise = Math.max(0, Math.round(Number(ps.discountPaise || 0)));
  const platformFeePaise = Math.max(0, Math.round(Number(ps.platformFeePaise || 0)));
  const taxPaise = Number.isFinite(Number(ps.taxPaise))
    ? Math.max(0, Math.round(Number(ps.taxPaise)))
    : Math.max(0, Math.round(Number(booking?.tax || 0) * 100));
  const totalPaise = Number.isFinite(Number(ps.totalPaise))
    ? Math.max(0, Math.round(Number(ps.totalPaise)))
    : Math.max(0, Math.round(Number(booking?.totalPrice ?? booking?.price ?? 0) * 100));

  const subtotal = subtotalPaise / 100;
  const discount = discountPaise / 100;
  const total = totalPaise / 100;
  const feeBreakdown =
    Array.isArray(ps.feeBreakdown) && ps.feeBreakdown.length > 0
      ? ps.feeBreakdown
      : Array.isArray(booking?.customerFeeBreakdown) && booking.customerFeeBreakdown.length > 0
        ? booking.customerFeeBreakdown
        : [];
  const legacyFeeLines =
    feeBreakdown.length === 0
      ? resolveLegacyBookingFeeLines({
          subtotalPaise,
          discountPaise,
          platformFeePaise,
          taxPaise,
          totalPaise,
        })
      : [];

  const status = paymentDisplay.paymentStatus;
  const amountPaid = paymentDisplay.amountPaidPaise / 100;
  const outstanding = paymentDisplay.outstandingPaise / 100;
  const refunded = paymentDisplay.refundedPaise / 100;
  const cancellationFee = paymentDisplay.cancellationFeePaise / 100;
  const method = formatPaymentModeLabel(booking) || 'Pending';
  const utrNumber = String(booking?.utrNumber || booking?.paymentSummary?.utrNumber || '').trim();
  const utrStatus = String(booking?.utrStatus || booking?.paymentSummary?.utrStatus || '').trim();
  const isUtrPending = utrStatus === 'PENDING_VERIFICATION' && status !== 'paid';

  return (
    <BillingBreakdown
      subtotal={subtotal}
      hideZeroSubtotal
      discount={discount}
      feeBreakdown={feeBreakdown}
      fallbackLines={legacyFeeLines}
      totalLabel={paymentDisplay.isCancelled ? paymentDisplay.totalLabel : 'Total payable'}
      total={total}
      strikethroughTotal={paymentDisplay.strikethroughTotal}
      currency={currency}
      className="bs-totals"
    >
      {cancellationFee > 0 && (
        <div className="bs-totals__row bs-strong">
          <span>Cancellation charge</span>
          <span>{formatMoney(cancellationFee, currency)}</span>
        </div>
      )}
      {(!paymentDisplay.isCancelled || method !== 'Pending') && (
        <div className="bs-totals__row">
          <span>Payment method</span>
          <span>{method}</span>
        </div>
      )}
      <div className="bs-totals__row">
        <span>Payment status</span>
        {status === 'paid' ? (
          <PaymentStatusText booking={booking} status={status} />
        ) : isUtrPending ? (
          <span className="bs-status-text bs-status-text--warning">
            Pending Verification
          </span>
        ) : !paymentDisplay.isCancelled ? (
          <span className="bs-status-text bs-status-text--warning">
            Payment Pending
          </span>
        ) : (
          <PaymentStatusText booking={booking} status={status} />
        )}
      </div>
      {utrNumber && (
        <div className="bs-totals__row">
          <span>UTR Reference</span>
          <span style={{ fontSize: 12, fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums' }}>{utrNumber}</span>
        </div>
      )}
      {(amountPaid > 0 || !paymentDisplay.isCancelled) && (
        <div className="bs-totals__row">
          <span>Amount paid</span>
          <span>{formatMoney(amountPaid, currency)}</span>
        </div>
      )}
      {outstanding > 0 && (
        <div className="bs-totals__row bs-strong">
          <span>{paymentDisplay.isCancelled ? 'Cancellation charge due' : 'Outstanding'}</span>
          <span>{formatMoney(outstanding, currency)}</span>
        </div>
      )}
      {refunded > 0 && (
        <div className="bs-totals__row">
          <span>Refunded</span>
          <span>{formatMoney(refunded, currency)}</span>
        </div>
      )}
    </BillingBreakdown>
  );
};

export default PaymentSummary;
