import React from 'react';
import { formatMoney } from '../../utils/serviceOptions';
import { formatCustomerFeeLines, resolveLegacyBookingFeeLines } from '../../utils/billingLabels';
import { formatDateTime, formatBookingDate, formatHoursMinutes, computeElapsedDuration } from '../../utils/bookingTime';
import SelectedServiceCard from './SelectedServiceCard';
import BrandLogo from '../ui/BrandLogo';
import '../../styles/BookedServiceSystem.css';

const formatMinutes = (minutes) => formatHoursMinutes(minutes) || '—';

/**
 * Clean black-and-white A4 printable invoice preview driven solely by the
 * immutable server-owned Invoice snapshot.
 */
const InvoicePreview = ({ invoice }) => {
  if (!invoice) return null;

  const currency = invoice.currency || 'INR';
  const issuer = invoice.issuer || {};
  const customer = invoice.customerSnapshot || {};
  const provider = invoice.providerSnapshot || {};
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const money = (paise) => formatMoney(Number(paise || 0) / 100, currency);
  const feeLines = formatCustomerFeeLines(invoice.feeBreakdown);
  const fallbackFeeLines =
    feeLines.length === 0
      ? resolveLegacyBookingFeeLines({
          subtotalPaise: invoice.subtotalPaise,
          discountPaise: invoice.discountPaise,
          platformFeePaise: invoice.platformFeePaise,
          taxPaise: invoice.taxPaise,
          totalPaise: invoice.totalDuePaise,
        })
      : [];
  const displayFeeLines = feeLines.length > 0 ? feeLines : fallbackFeeLines;
  const elapsed = computeElapsedDuration(invoice.serviceStartedAt, invoice.serviceCompletedAt);
  const actualMin = elapsed
    ? elapsed.totalMinutes
    : invoice.actualDurationMinutes !== null &&
        invoice.actualDurationMinutes !== undefined &&
        Number.isFinite(Number(invoice.actualDurationMinutes))
      ? Math.floor(Number(invoice.actualDurationMinutes))
      : null;

  return (
    <article className="bs-inv-sheet" aria-label={`Invoice ${invoice.invoiceNumber}`}>
      <header className="bs-inv-head">
        <div className="bs-inv-brand">
          <BrandLogo size={40} alt="SkillNear" className="bs-inv-logo" />
          <div>
            <h1 className="bs-inv-brand__name">{issuer.businessName || 'SkillNear'}</h1>
            <p className="bs-inv-muted">{issuer.address || issuer.supportEmail || 'support@skillnear.in'}</p>
            {issuer.gstin && <p className="bs-inv-muted">GSTIN: {issuer.gstin}</p>}
          </div>
        </div>

        <div className="bs-inv-id-block">
          <div className="bs-inv-title">INVOICE</div>
          <div className="bs-inv-num">{invoice.invoiceNumber}</div>
          <div className="bs-inv-muted">Service ID: {invoice.serviceId}</div>
          <div className="bs-inv-muted">Issued: {formatDateTime(invoice.issuedAt)}</div>
        </div>
      </header>

      <section className="bs-inv-parties" aria-label="Customer and service information">
        <div>
          <h2 className="bs-inv-label">Billed to</h2>
          <p className="bs-inv-party-name">{customer.name || 'Customer'}</p>
          {customer.email && <p className="bs-inv-muted">{customer.email}</p>}
          {customer.address && <p className="bs-inv-muted">{customer.address}</p>}
        </div>

        <div>
          <h2 className="bs-inv-label">Service details</h2>
          <p className="bs-inv-party-name">
            Provider: {provider.name || 'SkillNear Partner'}
          </p>
          <p className="bs-inv-muted">
            {invoice.categoryName || 'Service booking'} ·{' '}
            {invoice.bookingMode === 'HOURLY_PROVIDER' ? 'Hourly Provider' : 'Fixed Price'}
          </p>
          <p className="bs-inv-muted">Service Date: {formatBookingDate(invoice.serviceDate)}</p>
          {invoice.serviceLocation && (
            <p className="bs-inv-muted">Location: {invoice.serviceLocation}</p>
          )}
          {invoice.serviceStartedAt ? (
            <p className="bs-inv-muted">
              Service started: {formatDateTime(invoice.serviceStartedAt)}
            </p>
          ) : (
            <p className="bs-inv-muted">Service started: Not started</p>
          )}
          {invoice.serviceCompletedAt && (
            <p className="bs-inv-muted">
              Service completed: {formatDateTime(invoice.serviceCompletedAt)}
            </p>
          )}
          {(() => {
            if (actualMin !== null) {
              return (
                <p className="bs-inv-muted" style={{ fontWeight: 600, color: '#000000' }}>
                  Total duration: {formatHoursMinutes(actualMin)}
                </p>
              );
            }
            if (invoice.estimatedDurationMinutes) {
              return (
                <p className="bs-inv-muted">
                  Est. duration: {formatHoursMinutes(invoice.estimatedDurationMinutes)}
                </p>
              );
            }
            return null;
          })()}
        </div>
      </section>

      <section className="bs-inv-items" aria-label="Booked items">
        <div className="bs-inv-items__head">
          <span>Booked Items</span>
          <span>{items.length} {items.length === 1 ? 'item' : 'items'}</span>
        </div>
        <div className="ssc-list bs-inv-items__list">
          {items.map((item, idx) => {
            const perItemDuration = item.durationLabel || formatMinutes(item.durationMinutes);
            const durationText =
              items.length === 1 && actualMin !== null
                ? `Actual duration: ${formatHoursMinutes(actualMin)}`
                : perItemDuration !== '—'
                  ? `Duration: ${perItemDuration}`
                  : '';
            const cardItem = {
              category: item.category || invoice.categoryName || '',
              leafName: item.leafName || '',
              serviceTitle: item.title,
              variantName: item.variant || '',
              unitPrice: Number(item.unitRatePaise || 0) / 100,
              quantity: Math.max(1, Number(item.quantity || 1)),
              lineTotal: Number(item.amountPaise || 0) / 100,
              currency,
              isAvailable: true,
            };
            return (
              <SelectedServiceCard
                key={item.serviceItemId || `${item.title}-${idx}`}
                item={cardItem}
                categoryFallback={invoice.categoryName || ''}
                readOnly
                variant="invoice"
                itemId={item.serviceItemId || ''}
                durationLabel={durationText}
              />
            );
          })}
        </div>
      </section>

      <section className="bs-inv-totals" aria-label="Invoice totals">
        <div className="bs-inv-totals__box">
          <div className="bs-inv-totals__row">
            <span>Subtotal</span>
            <span>{money(invoice.subtotalPaise)}</span>
          </div>
          {Number(invoice.discountPaise) > 0 && (
            <div className="bs-inv-totals__row">
              <span>Discount</span>
              <span>-{money(invoice.discountPaise)}</span>
            </div>
          )}
          {displayFeeLines.map((line) => (
            <div key={line.key} className="bs-inv-totals__row">
              <span>{line.label}</span>
              <span>{formatMoney(line.amount, currency)}</span>
            </div>
          ))}
          <div className="bs-inv-totals__grand">
            <span>Total Amount Due</span>
            <span>{money(invoice.totalDuePaise)}</span>
          </div>
          <div className="bs-inv-totals__row">
            <span>Amount Paid</span>
            <span>{money(invoice.amountPaidPaise)}</span>
          </div>
          {Number(invoice.outstandingPaise) > 0 && (
            <div className="bs-inv-totals__row strong">
              <span>Outstanding</span>
              <span>{money(invoice.outstandingPaise)}</span>
            </div>
          )}
          {Number(invoice.refundedPaise) > 0 && (
            <div className="bs-inv-totals__row">
              <span>Refunded</span>
              <span>{money(invoice.refundedPaise)}</span>
            </div>
          )}
          <div className="bs-inv-totals__row">
            <span>Payment Method</span>
            <span>{invoice.paymentMethod || 'Pending'}</span>
          </div>
          <div className="bs-inv-totals__row">
            <span>Payment Status</span>
            <span>{String(invoice.paymentStatus || 'pending').toUpperCase()}</span>
          </div>
        </div>
      </section>

      <footer className="bs-inv-foot">
        {invoice.paymentReference && (
          <span>Payment reference: {invoice.paymentReference}</span>
        )}
        <span>{invoice.billingNotes || 'Computer-generated invoice. No signature required.'}</span>
        <span>Support: {issuer.supportEmail || 'support@skillnear.in'}</span>
      </footer>
    </article>
  );
};

export default InvoicePreview;
