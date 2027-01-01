import React from 'react';
import { Star, MapPin } from 'lucide-react';
import Button from '../../ui/Button';
import EmptyState from '../../ui/EmptyState';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../../ui/Skeleton';
import { getCategoryPath } from '../../../utils/catalog';
import { formatMoney } from '../../../utils/serviceOptions';

const DesktopFavoritesTab = ({ favorites = [], favoritesLoading, navigate }) => {
  if (favoritesLoading) {
    return (
      <LoadingBoundary loading label="Loading saved services" className="dash-grid-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="dash-fav-card sn-skel-card--loading" aria-hidden="true">
            <SkeletonMedia loading className="dash-fav-card__img" radius={0} />
            <div className="dash-fav-card__body" style={{ gap: 8 }}>
              <SkeletonText loading width="38%" height={12} />
              <SkeletonText loading width="78%" height={16} />
              <SkeletonText loading width="46%" height={12} />
              <SkeletonText loading width="30%" height={15} />
            </div>
          </div>
        ))}
      </LoadingBoundary>
    );
  }

  if (!favorites || favorites.length === 0) {
    return (
      <EmptyState
        title="No saved services yet"
        description="Bookmark services from any category page to keep them handy here."
        action={
          <Button variant="primary" size="sm" onClick={() => navigate('/')}>
            Browse services
          </Button>
        }
      />
    );
  }

  return (
    <div className="dash-grid-3">
      {favorites.map((srv) => {
        const image = srv.images?.[0]?.url || srv.images?.[0] || '';
        const hasRealRating = Number(srv.numReviews) > 0 && Number(srv.rating) > 0;
        const price = Number(srv.price || 0);

        return (
          <button
            key={srv._id}
            type="button"
            className="dash-fav-card"
            onClick={() => navigate(getCategoryPath(srv.category, srv._id))}
          >
            {image ? (
              <img src={image} alt={srv.title} className="dash-fav-card__img" loading="lazy" />
            ) : (
              <div className="dash-fav-card__img" aria-hidden="true" />
            )}

            <div className="dash-fav-card__body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                  {srv.category}
                </span>
                {hasRealRating && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                    <Star size={12} fill="currentColor" aria-hidden="true" />
                    {Number(srv.rating).toFixed(1)}
                  </span>
                )}
              </div>

              <h3 className="dash-section-title">{srv.title}</h3>

              {srv.address?.city && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>
                  <MapPin size={12} aria-hidden="true" />
                  {srv.address.city}
                </span>
              )}

              {price > 0 && (
                <div style={{ marginTop: 4, fontWeight: 700, fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums' }}>
                  {formatMoney(price, srv.currency || 'INR')}
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default DesktopFavoritesTab;
