import React, { useState } from 'react';
import { resolvePreferredServiceImage } from '../../utils/serviceImages';
import { SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const ServiceGroupTile = ({ group = null, isActive, onSelect, loading }) => {
  const isLoading = useSkeleton(loading);
  const [failedImages, setFailedImages] = useState([]);

  if (isLoading || !group) {
    return (
      <span className="cat-group-tile sn-skel-card--loading" aria-hidden="true">
        <span className="cat-group-tile__media">
          <SkeletonMedia loading width="100%" height="100%" radius={10} />
        </span>
        <span className="cat-group-tile__label" style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <SkeletonText loading width="78%" height={11} />
        </span>
      </span>
    );
  }

  const tileLabel = group.isConsultation ? 'Book a consultation' : group.title;
  const imgSrc = resolvePreferredServiceImage(group, failedImages);

  return (
    <button
      type="button"
      onClick={() => onSelect(group.serviceGroupId)}
      aria-current={isActive ? 'true' : undefined}
      className={`cat-group-tile${isActive ? ' is-active' : ''}`}
    >
      {imgSrc && (
        <span className="cat-group-tile__media">
          <img
            src={imgSrc}
            alt=""
            width="84"
            height="84"
            loading="lazy"
            className="cat-group-tile__img"
            onError={() =>
              setFailedImages((prev) => (prev.includes(imgSrc) ? prev : [...prev, imgSrc]))
            }
          />
        </span>
      )}
      <span className="cat-group-tile__label" title={tileLabel}>{tileLabel}</span>
    </button>
  );
};

export default ServiceGroupTile;
