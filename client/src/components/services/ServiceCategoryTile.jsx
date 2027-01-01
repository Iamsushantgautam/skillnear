import React from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const ServiceCategoryTile = ({
  name,
  image,
  isIcon = false,
  to,
  isAllServices = false,
  className = '',
  loading,
}) => {
  const isLoading = useSkeleton(loading);
  if (isLoading) {
    return (
      <span className={`sn-cat-tile sn-skel-card--loading ${className}`} aria-hidden="true">
        <span className="sn-cat-tile-media">
          <SkeletonMedia loading width="100%" height="100%" radius={10} />
        </span>
        <span className="sn-cat-tile-label" style={{ width: '100%', display: 'flex', justifyContent: 'center' }}>
          <SkeletonText loading width="72%" height={12} />
        </span>
      </span>
    );
  }

  const fallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    name || 'C'
  )}&background=f5f6f7&color=000000&size=120`;

  return (
    <Link to={to} className={`sn-cat-tile ${className}`}>
      <span className="sn-cat-tile-media">
        {isAllServices ? (
          <LayoutGrid size={26} strokeWidth={1.8} className="sn-cat-all-icon" aria-hidden="true" />
        ) : (
          <img
            src={image || fallback}
            alt=""
            width="64"
            height="64"
            className={isIcon ? 'sn-cat-tile-img sn-cat-tile-img--icon' : 'sn-cat-tile-img'}
            loading="lazy"
            onError={(e) => {
              e.currentTarget.classList.remove('sn-cat-tile-img--icon');
              e.currentTarget.src = fallback;
            }}
          />
        )}
      </span>
      <span className="sn-cat-tile-label">{name}</span>
    </Link>
  );
};

export default ServiceCategoryTile;
