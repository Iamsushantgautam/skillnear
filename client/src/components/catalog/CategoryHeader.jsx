import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { formatMoney } from '../../utils/serviceOptions';
import { SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const CategoryHeader = ({ category = null, activeCity, activePincode, loading }) => {
  const isLoading = useSkeleton(loading);
  const [failedSrc, setFailedSrc] = useState('');

  if (isLoading) {
    return (
      <header className="cat-header sn-skel-card--loading" aria-hidden="true">
        <div className="cat-header__top">
          <SkeletonMedia loading width={52} height={52} radius={10} className="cat-header__thumb" />
          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <SkeletonText loading width="68%" height={24} />
            <SkeletonText loading width="42%" height={14} />
          </div>
        </div>
        <div className="cat-header__meta">
          <SkeletonText loading width="78%" height={13} />
        </div>
      </header>
    );
  }

  if (!category) return null;
  const hasRealRating = Number(category.numReviews) > 0 && Number(category.rating) > 0;
  const showImage = Boolean(category.image && failedSrc !== category.image);
  const hasPositivePrice =
    category.startingPrice !== null &&
    category.startingPrice !== undefined &&
    Number(category.startingPrice) > 0;

  return (
    <header className="cat-header">
      <div className="cat-header__top">
        {showImage && (
          <img
            src={category.image}
            alt={category.name || category.title}
            width="52"
            height="52"
            className="cat-header__thumb"
            onError={() => setFailedSrc(category.image)}
          />
        )}
        <div style={{ minWidth: 0 }}>
          <h1 className="cat-header__title">{category.name || category.title}</h1>
          {hasRealRating && (
            <p className="cat-header__rating">
              <Star size={14} fill="#111111" color="#111111" aria-hidden="true" />
              <span>{Number(category.rating).toFixed(1)}</span>
              <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
                ({category.numReviews})
              </span>
            </p>
          )}
        </div>
      </div>
      <p className="cat-header__meta">
        {category.serviceCount} {category.serviceCount === 1 ? 'service' : 'services'}
        {hasPositivePrice &&
          ` · Starts at ${formatMoney(category.startingPrice, category.currency)}`}
        {activeCity ? ` · ${activeCity}` : activePincode ? ` · ${activePincode}` : ''}
      </p>
    </header>
  );
};

export default CategoryHeader;
