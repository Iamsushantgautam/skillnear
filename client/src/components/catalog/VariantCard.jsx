import React from 'react';
import { Clock, Star } from 'lucide-react';
import { formatMoney, toBulletPoints } from '../../utils/serviceOptions';
import ServiceItemImage from '../ui/ServiceItemImage';
import AddButton from '../ui/AddButton';

const VariantCard = ({
  variant,
  quantity = 0,
  disabled = false,
  compact = false,
  onAdd,
  onIncrement,
  onDecrement,
  extraAction = null,
}) => {
  const unavailable = variant.isAvailable === false || variant.price === null;
  const hasRating = Number(variant.numReviews) > 0 && Number(variant.rating) > 0;

  return (
    <article className={`cat-variant-card${compact ? ' cat-variant-card--compact' : ''}`}>
      <ServiceItemImage
        item={variant}
        alt={variant.title}
        width={compact ? 176 : 240}
        height={compact ? 112 : 180}
        className="cat-variant-card__img"
        render={(imgNode) => <div className="cat-variant-card__media">{imgNode}</div>}
      />

      <div className="cat-variant-card__body">
        <h3 className="cat-variant-card__title">{variant.title}</h3>
        <div className="cat-variant-card__meta-row">
          <p className="cat-variant-card__price">
            {variant.price !== null
              ? formatMoney(variant.price, variant.currency || 'INR')
              : 'Unavailable'}
          </p>
          {hasRating && (
            <span className="cat-variant-card__rating">
              <Star size={11} fill="#111111" color="#111111" aria-hidden="true" />
              {Number(variant.rating).toFixed(1)}
              {!compact && ` (${variant.numReviews})`}
            </span>
          )}
        </div>
        {!compact && variant.duration && (
          <span className="cat-variant-card__meta" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={12} aria-hidden="true" /> {variant.duration}
          </span>
        )}
        {!compact && toBulletPoints(variant.description).length > 0 && (
          <ul className="cat-sub-row__bullets" style={{ marginTop: 4 }}>
            {toBulletPoints(variant.description).map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        )}
        <div className="cat-variant-card__action">
          <AddButton
            size="sm"
            quantity={quantity}
            max={variant.maxQuantity || 10}
            disabled={disabled}
            unavailable={unavailable}
            itemLabel={variant.title}
            onAdd={onAdd}
            onIncrement={onIncrement}
            onDecrement={onDecrement}
          />
        </div>
        {extraAction}
      </div>
    </article>
  );
};

export default VariantCard;
