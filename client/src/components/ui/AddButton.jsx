import React from 'react';
import { Minus, Plus, Loader2 } from 'lucide-react';

/**
 * Shared compact stepper primitive ("− quantity +") used across
 * AddButton, ServiceVariantRow, and CartItem.
 */
export const QuantityStepper = ({
  quantity,
  min = 0,
  max = 10,
  onDecrement,
  onIncrement,
  itemLabel = 'item',
  size = 'md',
  disabled = false,
  loading = false,
  className = '',
}) => (
  <div
    className={`sn-stepper${size === 'lg' ? ' sn-stepper--lg' : ''}${size === 'sm' ? ' sn-stepper--sm' : ''} ${className}`}
    role="group"
    aria-label={`Quantity for ${itemLabel}`}
  >
    <button
      type="button"
      className="sn-stepper-btn"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDecrement?.();
      }}
      disabled={disabled || loading || quantity <= min}
      aria-label={`Decrease quantity for ${itemLabel}`}
    >
      <Minus size={size === 'sm' ? 13 : 14} strokeWidth={2.2} aria-hidden="true" />
    </button>
    <span className="sn-stepper-val" aria-live="polite">
      {loading ? <Loader2 size={12} className="spin" aria-hidden="true" /> : quantity}
    </span>
    <button
      type="button"
      className="sn-stepper-btn"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onIncrement?.();
      }}
      disabled={disabled || loading || quantity >= max}
      aria-label={`Increase quantity for ${itemLabel}`}
    >
      <Plus size={size === 'sm' ? 13 : 14} strokeWidth={2.2} aria-hidden="true" />
    </button>
  </div>
);

/**
 * Global reusable AddButton across homepage cards, category listings,
 * service options, and cart rows. Transforms seamlessly from "Add" to
 * "− quantity +" when quantity > 0.
 */
const AddButton = ({
  quantity = 0,
  min = 0,
  max = 10,
  onAdd,
  onIncrement,
  onDecrement,
  itemLabel = 'service',
  hasVariants = false,
  unavailable = false,
  unavailableLabel = 'Unavailable',
  label = '',
  disabled = false,
  loading = false,
  error = '',
  size = 'sm',
  overlay = false,
  className = '',
}) => {
  if (unavailable) {
    return (
      <button
        type="button"
        className={`sn-add-btn sn-add-btn--${size}${overlay ? ' sn-add-btn--overlay' : ''} ${className}`}
        disabled
        aria-label={`${itemLabel} is ${unavailableLabel.toLowerCase()}`}
      >
        {unavailableLabel}
      </button>
    );
  }

  if (quantity > 0 && !hasVariants) {
    return (
      <div className={`sn-add-wrap${overlay ? ' sn-add-wrap--overlay' : ''} ${className}`}>
        <QuantityStepper
          quantity={quantity}
          min={min}
          max={max}
          onDecrement={onDecrement}
          onIncrement={onIncrement}
          itemLabel={itemLabel}
          size={size}
          disabled={disabled}
          loading={loading}
        />
        {error && (
          <span className="sn-add-error" role="alert">
            {error}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`sn-add-wrap${overlay ? ' sn-add-wrap--overlay' : ''} ${className}`}>
      <button
        type="button"
        className={`sn-add-btn sn-add-btn--${size}${overlay ? ' sn-add-btn--overlay' : ''}${error ? ' has-error' : ''}`}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        aria-label={hasVariants ? `Select options for ${itemLabel}` : `Add ${itemLabel}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onAdd?.();
        }}
      >
        {loading ? (
          <Loader2 size={14} className="spin" aria-hidden="true" />
        ) : (
          <span>{label || (hasVariants ? 'Add +' : 'Add')}</span>
        )}
      </button>
      {error && (
        <span className="sn-add-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
};

export default AddButton;
