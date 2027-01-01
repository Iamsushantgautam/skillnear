import React from 'react';
import { Clock, Star, Navigation, ChevronDown, ChevronUp } from 'lucide-react';
import { formatMoney, toBulletPoints } from '../../utils/serviceOptions';
import { openExternalUrl } from '../../utils/url';
import ServiceItemImage from '../ui/ServiceItemImage';
import AddButton from '../ui/AddButton';
import { SkeletonButton, SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const SubServiceRow = ({
  subService = null,
  serviceGroup = null,
  quantity = 0,
  cartLocked = false,
  onAddDirect,
  onOpenVariants,
  onIncrement,
  onDecrement,
  onOpenDetails,
  reviewsOpen = false,
  onToggleReviews,
  hideAddButton = false,
  showInlineVariants = true,
  actionSlot = null,
  extraActions = null,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);

  if (isLoading || !subService) {
    return (
      <article className="cat-sub-row sn-skel-card--loading" aria-hidden="true">
        <div className="cat-sub-row__info" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SkeletonText loading width="58%" height={16} />
          <div className="cat-sub-row__price-line">
            <SkeletonText loading width={72} height={14} />
            <SkeletonText loading width={54} height={12} />
          </div>
          <SkeletonText loading lines={2} width="88%" lastLineWidth="54%" height={12} gap={6} />
          <SkeletonText loading width={84} height={12} />
        </div>
        <div className="cat-sub-row__media-col">
          <div className="cat-sub-row__thumb-wrap">
            <SkeletonMedia loading width={118} height={108} radius={12} className="cat-sub-row__img" />
            <div className="cat-sub-row__add-slot">
              <SkeletonButton loading width={72} height={32} />
            </div>
          </div>
        </div>
      </article>
    );
  }

  const hasVariants = Boolean(subService.hasVariants && subService.variants?.length > 0);
  const unavailable = subService.isAvailable === false;
  const isConsultation = Boolean(subService.isConsultation || serviceGroup?.isConsultation);
  const feeCovers = String(
    subService.consultationFeeCovers || serviceGroup?.consultationFeeCovers || ''
  ).trim();
  const hasRating = Number(subService.numReviews) > 0 && Number(subService.rating) > 0;

  const priceText = subService.isHourlyOnly && subService.hourlyOffering
    ? `${formatMoney(subService.hourlyOffering.hourlyRate, subService.currency || 'INR')}/hr`
    : hasVariants
    ? (subService.startingPrice !== null
        ? `Starts at ${formatMoney(subService.startingPrice, subService.currency)}`
        : 'Options available')
    : (subService.price !== null
        ? (isConsultation && Number(subService.price) === 0
            ? 'Free'
            : formatMoney(subService.price, subService.currency))
        : 'Unavailable');

  const handleCardClick = (e) => {
    if (!onOpenDetails) return;
    if (e.target.closest('button, a, input, [role="group"]')) return;
    onOpenDetails(serviceGroup, subService);
  };

  return (
    <article
      id={serviceGroup?.serviceGroupId ? `sub-service-${serviceGroup.serviceGroupId}-${subService.subServiceId}` : undefined}
      className={`cat-sub-row${onOpenDetails ? ' cat-sub-row--interactive' : ''}`}
      onClick={onOpenDetails ? handleCardClick : undefined}
    >
      <div className="cat-sub-row__info">
        <h3 className="cat-sub-row__title">{subService.title}</h3>

        <div className="cat-sub-row__meta-block">
          {hasRating && (
            <p className="cat-sub-row__rating">
              <Star size={12} fill="var(--color-accent)" color="var(--color-accent)" aria-hidden="true" />
              <span>{Number(subService.rating).toFixed(1)}</span>
              <span>({subService.numReviews} reviews)</span>
            </p>
          )}

          <div className="cat-sub-row__price-line">
            <span className="cat-sub-row__price">{priceText}</span>
            {subService.duration && (
              <span className="cat-sub-row__duration">
                <span aria-hidden="true">·</span>
                <Clock size={12} aria-hidden="true" /> {subService.duration}
              </span>
            )}
          </div>
        </div>

        {isConsultation && (
          <p className="cat-sub-row__note">
            The professional will assess your requirement and explain any additional work and quote before it begins.
          </p>
        )}

        {isConsultation && feeCovers && (
          <p className="cat-sub-row__note">
            <strong>Fee covers:</strong> {feeCovers}
          </p>
        )}

        {toBulletPoints(subService.description).length > 0 && (
          <ul className="cat-sub-row__bullets">
            {toBulletPoints(subService.description).map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        )}

        {hasVariants && showInlineVariants && (
          <div className="cat-sub-variants-strip" aria-label={`Options for ${subService.title}`}>
            {subService.variants.map((variant) => (
              <button
                key={variant.variantId}
                type="button"
                className="cat-sub-variant-chip"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenVariants(serviceGroup, subService);
                }}
              >
                <ServiceItemImage
                  item={variant}
                  alt=""
                  width="36"
                  height="36"
                  className="cat-sub-variant-chip__img"
                />
                <span className="cat-sub-variant-chip__text">
                  <span className="cat-sub-variant-chip__title">{variant.title}</span>
                  <span className="cat-sub-variant-chip__price">
                    {variant.price !== null
                      ? formatMoney(variant.price, variant.currency || subService.currency)
                      : 'Unavailable'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {(onOpenDetails || (subService.isShop && subService.directionsUrl) || onToggleReviews) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
            {onOpenDetails && (
              <button
                type="button"
                className="cat-sub-row__details-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetails(serviceGroup, subService);
                }}
              >
                View details
              </button>
            )}

            {subService.isShop && subService.directionsUrl && (
              <button
                type="button"
                className="cat-sub-row__reviews-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  openExternalUrl(subService.directionsUrl);
                }}
              >
                <Navigation size={12} aria-hidden="true" /> Directions
              </button>
            )}

            {onToggleReviews && (
              <button
                type="button"
                className="cat-sub-row__reviews-btn"
                aria-expanded={reviewsOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleReviews(serviceGroup.serviceGroupId);
                }}
              >
                Reviews {hasRating ? `(${subService.numReviews})` : ''}
                {reviewsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            )}
          </div>
        )}

        {extraActions}

        {children}
      </div>

      <ServiceItemImage
        item={subService}
        alt={subService.title}
        width="118"
        height="108"
        className="cat-sub-row__img"
        render={(imgNode) => (
          <div className="cat-sub-row__media-col" onClick={(e) => e.stopPropagation()}>
            <div className="cat-sub-row__thumb-wrap">
              {imgNode}
              {actionSlot ? (
                <div className="cat-sub-row__add-slot">{actionSlot}</div>
              ) : (
                !hideAddButton && (
                  <div className="cat-sub-row__add-slot">
                    <AddButton
                      overlay
                      size="sm"
                      quantity={hasVariants ? 0 : quantity}
                      max={subService.maxQuantity || 10}
                      hasVariants={hasVariants}
                      unavailable={unavailable}
                      disabled={!hasVariants && cartLocked}
                      itemLabel={subService.title}
                      onAdd={() =>
                        hasVariants
                          ? onOpenVariants(serviceGroup, subService)
                          : onAddDirect(serviceGroup, subService)
                      }
                      onIncrement={onIncrement}
                      onDecrement={onDecrement}
                    />
                  </div>
                )
              )}
            </div>
            {hasVariants && (
              <span className="cat-sub-row__options-hint">
                {subService.optionCount} {subService.optionCount === 1 ? 'option' : 'options'}
              </span>
            )}
          </div>
        )}
        renderEmpty={() =>
          Boolean(actionSlot) || !hideAddButton ? (
            <div
              className="cat-sub-row__media-col cat-sub-row__media-col--no-img"
              onClick={(e) => e.stopPropagation()}
            >
              {actionSlot ? (
                <div className="cat-sub-row__add-slot cat-sub-row__add-slot--static">
                  {actionSlot}
                </div>
              ) : (
                <div className="cat-sub-row__add-slot cat-sub-row__add-slot--static">
                  <AddButton
                    size="sm"
                    quantity={hasVariants ? 0 : quantity}
                    max={subService.maxQuantity || 10}
                    hasVariants={hasVariants}
                    unavailable={unavailable}
                    disabled={!hasVariants && cartLocked}
                    itemLabel={subService.title}
                    onAdd={() =>
                      hasVariants
                        ? onOpenVariants(serviceGroup, subService)
                        : onAddDirect(serviceGroup, subService)
                    }
                    onIncrement={onIncrement}
                    onDecrement={onDecrement}
                  />
                </div>
              )}
              {hasVariants && (
                <span className="cat-sub-row__options-hint">
                  {subService.optionCount} {subService.optionCount === 1 ? 'option' : 'options'}
                </span>
              )}
            </div>
          ) : null
        }
      />
    </article>
  );
};

export default SubServiceRow;
