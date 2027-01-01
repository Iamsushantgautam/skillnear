import React from 'react';
import { Clock } from 'lucide-react';
import { formatMoney, toBulletPoints } from '../../utils/serviceOptions';
import ServiceItemImage from '../ui/ServiceItemImage';
import AddButton from '../ui/AddButton';

const ServiceVariantRow = ({ option, quantity = 0, disabled = false, onAdd, onIncrement, onDecrement }) => {
  const unavailable = option.isAvailable === false;
  const hasPrice = option.unitPrice !== null && option.unitPrice !== undefined && Number.isFinite(Number(option.unitPrice));
  const lineTotal = hasPrice ? Number(option.unitPrice) * quantity : 0;

  return (
    <div className="sn-variant-row">
      <ServiceItemImage
        item={option}
        alt=""
        width="48"
        height="48"
        className="sn-variant-thumb"
      />
      <div className="sn-variant-info">
        <h3 className="sn-variant-name">{option.variantName}</h3>
        <div className="sn-variant-meta">
          <span className="sn-variant-price">
            {hasPrice ? formatMoney(option.unitPrice, option.currency) : 'Price coming soon'}
          </span>
          {option.duration && (
            <span className="sn-variant-duration">
              <Clock size={13} aria-hidden="true" />
              {option.duration}
            </span>
          )}
        </div>
        {toBulletPoints(option.description).length > 0 && (
          <ul className="sn-bullet-list">
            {toBulletPoints(option.description).map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        )}
        {Array.isArray(option.features) && option.features.length > 0 && (
          <p className="sn-variant-desc">{option.features.join(' · ')}</p>
        )}
        {quantity > 0 && hasPrice && (
          <p className="sn-variant-line-total">
            Line total: {formatMoney(lineTotal, option.currency)} ({quantity} ×{' '}
            {formatMoney(option.unitPrice, option.currency)})
          </p>
        )}
        {unavailable && (
          <p className="sn-variant-unavailable">
            {hasPrice ? 'Currently unavailable' : 'Available once pricing is published'}
          </p>
        )}
      </div>

      <div className="sn-variant-controls">
        <AddButton
          size="md"
          quantity={quantity}
          min={0}
          max={option.maxQuantity}
          disabled={disabled}
          unavailable={unavailable}
          unavailableLabel={option.unavailableLabel || (hasPrice ? 'Unavailable' : 'Soon')}
          itemLabel={option.variantName}
          onAdd={onAdd}
          onIncrement={onIncrement}
          onDecrement={onDecrement}
        />
        {!unavailable && quantity >= option.maxQuantity && (
          <span className="sn-field-hint">Max {option.maxQuantity}</span>
        )}
      </div>
    </div>
  );
};

export default ServiceVariantRow;
