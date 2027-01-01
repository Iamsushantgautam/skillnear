import React from 'react';
import SubServiceRow from './SubServiceRow';
import { getLineKey } from '../../store/useCartStore';
import { SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const ServiceGroupSection = ({
  group = null,
  isActive,
  cartItems = [],
  cartLocked = false,
  onAddDirect,
  onOpenVariants,
  onIncrement,
  onDecrement,
  onOpenDetails,
  openReviews,
  onToggleReviews,
  renderReviews,
  renderSubExtra = null,
  showInlineVariants = true,
  loading,
  placeholderRows = 3,
}) => {
  const isLoading = useSkeleton(loading);
  if (isLoading) {
    return (
      <section className="cat-group-section sn-skel-card--loading" aria-hidden="true">
        <div className="cat-group-section__head">
          <SkeletonText loading width="34%" height={20} />
        </div>
        {Array.from({ length: placeholderRows }).map((_, idx) => (
          <SubServiceRow key={idx} loading />
        ))}
      </section>
    );
  }

  const subs = Array.isArray(group?.subServices) ? group.subServices : [];
  if (subs.length === 0) return null;

  const headingText = group.isConsultation ? 'Book a consultation' : group.title;

  return (
    <section
      id={`service-group-${group.serviceGroupId}`}
      data-group-id={group.serviceGroupId}
      className={`cat-group-section${isActive ? ' is-active' : ''}`}
    >
      <div className="cat-group-section__head">
        <h2 className="cat-group-section__title">{headingText}</h2>
      </div>

      {subs.map((sub) => {
        const lineKey = getLineKey(group.serviceGroupId, 'base', sub.subServiceId);
        const cartEntry = !sub.hasVariants
          ? cartItems.find((i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey)
          : null;
        const reviewsOpen = Boolean(openReviews?.[group.serviceGroupId]);
        const isFirstLegacySub = sub.subServiceId === 'base';

        return (
          <SubServiceRow
            key={`${group.serviceGroupId}:${sub.subServiceId}`}
            subService={sub}
            showInlineVariants={showInlineVariants}
            serviceGroup={group}
            quantity={cartEntry?.quantity || 0}
            cartLocked={cartLocked}
            onAddDirect={onAddDirect}
            onOpenVariants={onOpenVariants}
            onIncrement={() => onIncrement(lineKey)}
            onDecrement={() => onDecrement(lineKey)}
            onOpenDetails={onOpenDetails}
            reviewsOpen={reviewsOpen}
            onToggleReviews={isFirstLegacySub ? onToggleReviews : undefined}
            hideAddButton={Boolean(sub.isHourlyOnly)}
            extraActions={renderSubExtra?.(group, sub)}
          >
            {isFirstLegacySub && reviewsOpen && renderReviews?.(group.serviceGroupId)}
          </SubServiceRow>
        );
      })}
    </section>
  );
};

export default ServiceGroupSection;
