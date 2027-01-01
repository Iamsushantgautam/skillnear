import React from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { formatMoney } from '../../utils/serviceOptions';
import { resolveItemLeafName, resolveItemCategory } from '../../utils/itemName';
import ServiceItemImage from '../ui/ServiceItemImage';
import '../../styles/SelectedServiceCard.css';

export const SERVICE_MIN_QTY = 1;
export const SERVICE_MAX_QTY = 10;

const SelectedServiceCard = ({
  item,
  categoryFallback = '',
  minQty = SERVICE_MIN_QTY,
  maxQty = SERVICE_MAX_QTY,
  disabled = false,
  readOnly = false,
  variant = 'default',
  itemId = '',
  durationLabel = '',
  pricingBasis = '',
  onDecrement,
  onIncrement,
  onRemove,
}) => {
  if (!item) return null;
  const isInvoice = variant === 'invoice';
  const basisLabel = String(pricingBasis || item.pricingBasis || '').trim();
  const isFreeConsultation = Boolean((item.isConsultation || basisLabel) && Number(item.unitPrice || 0) === 0);

  const qty = Math.max(0, Number(item.quantity || 0));
  const resolvedMax = Math.min(
    maxQty,
    Math.max(minQty, Number(item.maxQuantity || maxQty))
  );
  const unavailable = item.isAvailable === false;
  const controlsDisabled = disabled || unavailable;
  const lineTotal =
    readOnly && item.lineTotal !== null && item.lineTotal !== undefined && Number.isFinite(Number(item.lineTotal))
      ? Number(item.lineTotal)
      : Number(item.unitPrice || 0) * qty;

  const itemLabel = resolveItemLeafName(item, item.serviceTitle || 'Service');
  const catLabel = resolveItemCategory(item, null, categoryFallback);

  return (
    <div className={isInvoice ? 'ssc-item ssc-item--invoice' : 'ssc-item'}>
      {!isInvoice && (
        <ServiceItemImage
          item={item}
          alt={itemLabel}
          width={56}
          height={56}
          className="ssc-item__thumb"
        />
      )}

      <div className="ssc-item__info">
        {catLabel && <div className="ssc-item__category">{catLabel}</div>}
        <div className="ssc-item__name">{itemLabel}</div>
        <div className="ssc-item__unit">
          {isFreeConsultation
            ? `Free${basisLabel ? ` · ${basisLabel}` : ''}`
            : `${formatMoney(item.unitPrice, item.currency)} ${basisLabel || 'each'}`}
        </div>
        {itemId && <div className="ssc-item__meta">ID: {itemId}</div>}
        {durationLabel && <div className="ssc-item__meta">{durationLabel}</div>}
        {unavailable && (
          <div className="ssc-item__warn">Unavailable</div>
        )}
      </div>

      <div className="ssc-item__right">
        <span className="ssc-item__price">
          {isFreeConsultation && Number(lineTotal || 0) === 0
            ? 'Free'
            : formatMoney(lineTotal, item.currency)}
        </span>

        {readOnly ? (
          <span className="ssc-item__readonly-qty">Qty: {qty}</span>
        ) : (
          <>
            <div className="ssc-qty" role="group" aria-label={`Quantity for ${itemLabel}`}>
              <button
                type="button"
                className="ssc-qty__btn"
                aria-label={`Decrease quantity for ${itemLabel}`}
                disabled={controlsDisabled || qty <= minQty}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!controlsDisabled && qty > minQty) onDecrement?.();
                }}
              >
                <Minus size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
              <span className="ssc-qty__val" aria-live="polite">
                {qty}
              </span>
              <button
                type="button"
                className="ssc-qty__btn"
                aria-label={`Increase quantity for ${itemLabel}`}
                disabled={controlsDisabled || qty >= resolvedMax}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!controlsDisabled && qty < resolvedMax) onIncrement?.();
                }}
              >
                <Plus size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>

            {typeof onRemove === 'function' && (
              <button
                type="button"
                className="ssc-item__remove"
                disabled={disabled}
                aria-label={`Remove ${itemLabel}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!disabled) onRemove();
                }}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Remove</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default SelectedServiceCard;
