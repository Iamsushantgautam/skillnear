import React, { useState, useEffect } from 'react';
import { X, Star } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import Button from '../ui/Button';
import { FieldError } from '../ui/FormField';
import { getBookingItemImageSource } from '../../utils/serviceImages';
import ServiceItemImage from '../ui/ServiceItemImage';
import { clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../utils/formErrors';
import '../../styles/BookingDocuments.css';

const RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
};

const MAX_COMMENT_LENGTH = 1000;

const RateServiceModal = ({ isOpen, onClose, booking, onSubmitted }) => {
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !booking) return null;

  const serviceId =
    booking.service?._id ||
    (typeof booking.service === 'string' ? booking.service : '') ||
    booking.items?.[0]?.service ||
    '';
  const categoryObj =
    booking.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null;
  const displayTitle =
    categoryObj?.name ||
    booking.service?.category ||
    booking.service?.title ||
    booking.serviceTitleSnapshot ||
    'Service booking';
  const providerName =
    booking.provider?.fullName || booking.provider?.name || 'SkillNear professional';
  const thumbSource = getBookingItemImageSource(booking);

  const activeStar = hoverRating || rating;

  const handleClose = () => {
    if (submitting) return;
    setError('');
    setFieldErrors({});
    setHoverRating(0);
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!serviceId) {
      setError('Unable to identify the booked service for this review.');
      return;
    }
    const nextErrors = {};
    if (rating < 1 || rating > 5) {
      nextErrors.rating = 'Please select a rating between 1 and 5 stars.';
    }
    const cleanComment = comment.trim();
    if (!cleanComment) {
      nextErrors.comment = 'Please share a short comment about your experience.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(nextErrors, { comment: 'sn-rate-comment' });
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      await api.post('/api/reviews', {
        serviceId,
        bookingId: booking._id,
        rating,
        comment: cleanComment,
      });
      toast.success('Thank you! Your review has been submitted.');
      setComment('');
      setRating(5);
      onSubmitted?.(booking);
      onClose?.();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not submit your review right now.',
        messageMatchers: [
          { field: 'rating', pattern: /rating|star/i },
          { field: 'comment', pattern: /comment|review text|feedback/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, { comment: 'sn-rate-comment' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="sn-doc-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sn-rate-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <form className="sn-doc-modal sn-doc-modal--compact" onSubmit={handleSubmit} noValidate>
        <div className="sn-doc-modal__head">
          <div>
            <p className="sn-doc-modal__eyebrow">Completed booking</p>
            <h2 id="sn-rate-modal-title" className="sn-doc-modal__title">
              Rate your service
            </h2>
          </div>
          <button
            type="button"
            className="sn-doc-modal__close"
            aria-label="Close rating popup"
            onClick={handleClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="sn-doc-modal__body">
          {error && <p className="sn-field-error" role="alert">{error}</p>}
          <div className="sn-rate-target">
            <ServiceItemImage
              item={thumbSource}
              alt=""
              width={48}
              height={48}
              className="sn-rate-target__img"
            />
            <div style={{ minWidth: 0 }}>
              <div className="sn-doc-items__name">{displayTitle}</div>
              <div className="sn-doc-items__sub">With {providerName}</div>
            </div>
          </div>

          <div>
            <div className="sn-rate-stars" role="radiogroup" aria-label="Star rating">
              {[1, 2, 3, 4, 5].map((value) => {
                const filled = value <= activeStar;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={`${value} star${value > 1 ? 's' : ''}`}
                    className={`sn-rate-star-btn${filled ? ' is-active' : ''}`}
                    onMouseEnter={() => setHoverRating(value)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => {
                      setRating(value);
                      setFieldErrors((prev) => clearFieldError(prev, 'rating'));
                    }}
                  >
                    <Star
                      size={28}
                      strokeWidth={1.75}
                      fill={filled ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
            <div className="sn-rate-label">{RATING_LABELS[activeStar] || ''}</div>
            <FieldError id="sn-rate-rating-err" error={fieldErrors.rating} />
          </div>

          <div>
            <label
              htmlFor="sn-rate-comment"
              className="sn-doc-meta-label"
              style={{ display: 'block', marginBottom: 6 }}
            >
              Share your feedback *
            </label>
            <textarea
              id="sn-rate-comment"
              aria-invalid={Boolean(fieldErrors.comment)}
              aria-describedby={fieldErrors.comment ? 'sn-rate-comment-err' : undefined}
              className={`sn-rate-textarea${fieldErrors.comment ? ' is-invalid' : ''}`}
              placeholder="How was the work quality, punctuality, and professionalism?"
              maxLength={MAX_COMMENT_LENGTH}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
                setFieldErrors((prev) => clearFieldError(prev, 'comment'));
                if (error) setError('');
              }}
              disabled={submitting}
              required
            />
            <div className="sn-rate-meta">
              <span style={{ minWidth: 0, flex: 1 }}>
                {fieldErrors.comment ? (
                  <FieldError id="sn-rate-comment-err" error={fieldErrors.comment} />
                ) : (
                  'Your review helps neighbors choose trusted pros.'
                )}
              </span>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {comment.length}/{MAX_COMMENT_LENGTH}
              </span>
            </div>
          </div>
        </div>

        <div className="sn-doc-modal__foot">
          <Button variant="outline" size="sm" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" loading={submitting}>
            Submit review
          </Button>
        </div>
      </form>
    </div>
  );
};

export default RateServiceModal;
