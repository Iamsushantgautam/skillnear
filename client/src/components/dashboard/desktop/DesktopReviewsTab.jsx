import React from 'react';
import { Star, Pencil, Trash2 } from 'lucide-react';
import Button from '../../ui/Button';
import EmptyState from '../../ui/EmptyState';
import { LoadingBoundary, SkeletonButton, SkeletonText } from '../../ui/Skeleton';
import StatusBadge from '../shared/StatusBadge';
import { getCategoryPath } from '../../../utils/catalog';
import { formatDateTime } from '../../../utils/bookingTime';

const DesktopReviewsTab = ({
  myReviews = [],
  myReviewsLoading,
  role,
  navigate,
  editingReviewId,
  setEditingReviewId,
  editRating,
  setEditRating,
  editComment,
  setEditComment,
  handleUpdateReview,
  handleDeleteReview,
  handleEditReview,
}) => {
  if (myReviewsLoading) {
    return (
      <LoadingBoundary loading label="Loading reviews" className="dash-grid-2">
        {[1, 2].map((i) => (
          <article key={i} className="dash-review-card sn-skel-card--loading" aria-hidden="true">
            <div className="dash-review-card__head">
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <SkeletonText loading width="52%" height={16} />
                <SkeletonText loading width="38%" height={12} />
              </div>
              <SkeletonButton loading width={52} height={24} />
            </div>
            <SkeletonText loading lines={2} width="94%" lastLineWidth="62%" height={13} gap={6} />
          </article>
        ))}
      </LoadingBoundary>
    );
  }

  if (myReviews.length === 0) {
    return (
      <EmptyState
        title="No reviews yet"
        description={
          role === 'provider'
            ? 'Customer reviews for completed jobs will appear here.'
            : 'Reviews you submit after completed bookings will appear here.'
        }
      />
    );
  }

  return (
    <div className="dash-grid-2">
      {myReviews.map((review) => {
        const displayName =
          role === 'provider'
            ? review.user?.name || 'Customer'
            : review.provider?.name || 'Service provider';
        const isEditing = editingReviewId === review._id;

        return (
          <article key={review._id} className="dash-review-card">
            <div className="dash-review-card__head">
              <div style={{ minWidth: 0 }}>
                <h3 className="dash-section-title">{displayName}</h3>
                {review.service && (
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() =>
                      navigate(
                        review.service.category
                          ? getCategoryPath(review.service.category, review.service._id)
                          : '/'
                      )
                    }
                  >
                    {review.service.title}
                  </Button>
                )}
              </div>
              <StatusBadge status="warning" label={`${review.rating} / 5`} />
            </div>

            {isEditing ? (
              <div className="dash-stack" style={{ gap: 'var(--space-3)' }}>
                <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`${star} stars`}
                      onClick={() => setEditRating(star)}
                      style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer' }}
                    >
                      <Star
                        size={20}
                        fill={star <= editRating ? '#92400e' : 'none'}
                        color={star <= editRating ? '#92400e' : '#9ca3af'}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  className="dash-textarea"
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  placeholder="Update your review…"
                />
                <div className="dash-page-actions">
                  <Button variant="primary" size="sm" onClick={() => handleUpdateReview(review._id)}>
                    Save
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setEditingReviewId(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p className="dash-review-card__text">&ldquo;{review.comment}&rdquo;</p>
                <div className="dash-review-card__foot">
                  <span>
                    {review.createdAt ? formatDateTime(review.createdAt) : ''}
                  </span>
                  {role === 'customer' && (
                    <div className="dash-page-actions">
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={<Pencil size={13} aria-hidden="true" />}
                        onClick={() => handleEditReview(review)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        icon={<Trash2 size={13} aria-hidden="true" />}
                        onClick={() => handleDeleteReview(review._id)}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              </>
            )}
          </article>
        );
      })}
    </div>
  );
};

export default DesktopReviewsTab;
