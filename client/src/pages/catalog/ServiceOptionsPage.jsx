import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Star, Edit3, Trash2, Check, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import useCartStore, { getLineKey } from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import { buildItemImagePayload } from '../../utils/serviceImages';
import { stripLocationQueryParams } from '../../utils/catalog';
import CategoryHeader from '../../components/catalog/CategoryHeader';
import ServiceGroupSelector from '../../components/catalog/ServiceGroupSelector';
import MobileServiceMenu from '../../components/catalog/MobileServiceMenu';
import ServiceGroupSection from '../../components/catalog/ServiceGroupSection';
import ServiceDetailsDialog from '../../components/catalog/ServiceDetailsDialog';
import VariantSelector from '../../components/catalog/VariantSelector';
import CartSummary from '../../components/cart/CartSummary';
import MobileCartBar from '../../components/cart/MobileCartBar';
import { formatDateOnly } from '../../utils/bookingTime';
import { usePullRefreshHandler } from '../../utils/pullRefresh';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBoundary, SkeletonText } from '../../components/ui/Skeleton';
import Button from '../../components/ui/Button';
import '../../styles/ProductPages.css';
import '../../styles/CategoryCatalog.css';

const ServiceReviewsPanel = ({ serviceId, onRatingChanged }) => {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isEligible, setIsEligible] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [userReview, setUserReview] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/api/reviews/service/${serviceId}`);
      const list = Array.isArray(data) ? data : [];
      setReviews(list);
      try {
        const { data: elig } = await api.get(`/api/reviews/check-eligibility/${serviceId}`);
        setIsEligible(Boolean(elig.isEligible));
        setAlreadyReviewed(Boolean(elig.alreadyReviewed));
        if (elig.alreadyReviewed) {
          const mine = list.find((r) => r._id === elig.reviewId);
          if (mine) {
            setUserReview(mine);
            setReviewForm({ rating: mine.rating, comment: mine.comment });
          }
        }
      } catch {
        setIsEligible(false);
      }
    } catch {
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }, [serviceId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if ((isEditing || alreadyReviewed) && userReview?._id) {
        await api.put(`/api/reviews/${userReview._id}`, reviewForm);
        toast.success('Review updated');
      } else {
        await api.post('/api/reviews', { ...reviewForm, serviceId });
        toast.success('Review posted');
      }
      setIsEditing(false);
      await load();
      onRatingChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save review');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (reviewId) => {
    if (!window.confirm('Delete your review?')) return;
    try {
      await api.delete(`/api/reviews/${reviewId}`);
      toast.success('Review deleted');
      setUserReview(null);
      setAlreadyReviewed(false);
      setReviewForm({ rating: 5, comment: '' });
      await load();
      onRatingChanged?.();
    } catch {
      toast.error('Could not delete review');
    }
  };

  if (loading) return <p className="text-small" style={{ paddingTop: 10 }}>Loading reviews…</p>;

  return (
    <div className="sop-reviews">
      {isEligible && !alreadyReviewed && (
        <form onSubmit={handleSubmit} className="sop-review-form">
          <div className="sop-review-stars">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`Rate ${star} stars`}
                onClick={() => setReviewForm((f) => ({ ...f, rating: star }))}
              >
                <Star
                  size={18}
                  color={star <= reviewForm.rating ? '#111111' : '#d1d5db'}
                  fill={star <= reviewForm.rating ? '#111111' : 'none'}
                />
              </button>
            ))}
          </div>
          <textarea
            className="input-field"
            rows={2}
            placeholder="Share your feedback"
            value={reviewForm.comment}
            onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))}
            required
            style={{ marginBottom: 8 }}
          />
          <Button type="submit" size="sm" variant="primary" loading={submitting}>
            Post review
          </Button>
        </form>
      )}

      {reviews.length === 0 ? (
        <p className="text-small">No reviews yet.</p>
      ) : (
        reviews.map((review) => (
          <div key={review._id} className="sop-review-item">
            <div className="sop-review-head">
              <strong className="sop-review-author">{review.user?.name || 'Customer'}</strong>
              <div className="sop-review-meta">
                <span className="sn-rating-inline" style={{ fontSize: 'var(--text-xs)' }}>
                  <Star size={12} fill="#111111" color="#111111" aria-hidden="true" />
                  {review.rating}
                </span>
                <span className="text-small">
                  {formatDateOnly(review.createdAt, '')}
                </span>
                {alreadyReviewed && userReview?._id === review._id && (
                  <>
                    <button type="button" aria-label="Edit review" onClick={() => setIsEditing(true)}>
                      <Edit3 size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete review"
                      onClick={() => handleDelete(review._id)}
                      style={{ color: 'var(--color-error)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>
            {isEditing && userReview?._id === review._id ? (
              <form onSubmit={handleSubmit} style={{ marginTop: 8 }}>
                <textarea
                  className="input-field"
                  rows={2}
                  value={reviewForm.comment}
                  onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))}
                  required
                  style={{ marginBottom: 8 }}
                />
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button type="submit" size="sm" variant="primary" loading={submitting}>Save</Button>
                  <Button size="sm" variant="outline" onClick={() => setIsEditing(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <p className="text-small sop-review-comment">{review.comment}</p>
            )}
          </div>
        ))
      )}
    </div>
  );
};

const ServiceOptionsPage = () => {
  const { categoryId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userLocation } = useAuthStore();
  const { items: cartItems, cartLocked, addItem, incrementItem, decrementItem } = useCartStore();

  const targetServiceId = searchParams.get('service') || '';
  const targetSubServiceId = searchParams.get('subService') || '';

  // Normalize older bookmarked URLs containing PIN/city/coordinate params while keeping
  // unrelated supported query parameters (such as ?service=...) intact.
  useEffect(() => {
    const { next, changed } = stripLocationQueryParams(searchParams);
    if (changed) {
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const [category, setCategory] = useState(null);
  const [serviceGroups, setServiceGroups] = useState([]);
  const [activeGroupId, setActiveGroupId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFoundMessage, setNotFoundMessage] = useState('');
  const [categoryDisabled, setCategoryDisabled] = useState(false);
  const [openReviews, setOpenReviews] = useState({});
  const [detailsModal, setDetailsModal] = useState(null);
  const [variantModal, setVariantModal] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [pendingScrollGroupId, setPendingScrollGroupId] = useState('');

  const activeCity =
    userLocation?.city && userLocation.city !== 'All of India'
      ? userLocation.city
      : 'Lucknow';
  const activePincode = userLocation?.pincode || '';

  const triggerRetry = useCallback(() => setReloadTick((t) => t + 1), []);

  usePullRefreshHandler(async () => {
    try {
      const { data } = await api.get(`/api/categories/${encodeURIComponent(categoryId)}/services`);
      const groups = (Array.isArray(data?.serviceGroups) ? data.serviceGroups : []).filter(
        (g) => g && g.businessType !== 'shop'
      );
      setCategory(data?.category || null);
      setServiceGroups(groups);
      setError('');
      setNotFoundMessage('');
      setCategoryDisabled(false);
    } catch (err) {
      const status = err.response?.status;
      const code = err.response?.data?.code;
      const message = err.response?.data?.message || '';
      if (status === 404 && (code === 'CATEGORY_NOT_FOUND' || code === 'CATEGORY_DISABLED')) {
        setNotFoundMessage(message);
        setCategoryDisabled(code === 'CATEGORY_DISABLED');
      } else {
        setError(message || 'Unable to load options for this category.');
      }
    }
  });

  useEffect(() => {
    setDetailsModal(null);
    setVariantModal(null);
  }, [categoryId]);

  useEffect(() => {
    const controller = new AbortController();
    const fetchCategory = async () => {
      setLoading(true);
      setError('');
      setNotFoundMessage('');
      setCategoryDisabled(false);
      try {
        const { data } = await api.get(
          `/api/categories/${encodeURIComponent(categoryId)}/services`,
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const groups = (Array.isArray(data?.serviceGroups) ? data.serviceGroups : []).filter(
          (g) => g && g.businessType !== 'shop'
        );
        setCategory(data?.category || null);
        setServiceGroups(groups);
        setActiveGroupId(targetServiceId || groups[0]?.serviceGroupId || '');
      } catch (err) {
        if (controller.signal.aborted || err.code === 'ERR_CANCELED') return;
        const status = err.response?.status;
        const code = err.response?.data?.code;
        const message = err.response?.data?.message || '';
        setCategory(null);
        setServiceGroups([]);
        if (status === 404 && (code === 'CATEGORY_NOT_FOUND' || code === 'CATEGORY_DISABLED')) {
          setNotFoundMessage(message);
          setCategoryDisabled(code === 'CATEGORY_DISABLED');
        } else {
          setError(
            status === 404 && message.toLowerCase().includes('api route not found')
              ? 'Catalog API endpoint is unavailable on the running server. Restart or deploy the latest backend.'
              : (message || 'Unable to load options for this category.')
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    fetchCategory();
    return () => controller.abort();
  }, [categoryId, reloadTick, targetServiceId]);

  // Smooth-scroll to linked service group when arriving with ?service=<id>
  useEffect(() => {
    if (!loading && targetServiceId) {
      const el = (targetSubServiceId && document.getElementById(`sub-service-${targetServiceId}-${targetSubServiceId}`)) || document.getElementById(`service-group-${targetServiceId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveGroupId(targetServiceId);
      }
    }
  }, [loading, targetServiceId, targetSubServiceId, serviceGroups.length]);

  const scrollToGroupSection = useCallback((groupId) => {
    const el = document.getElementById(`service-group-${groupId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    }
    return false;
  }, []);

  const handleSelectGroup = useCallback(
    (groupId) => {
      setActiveGroupId(groupId);
      if (!scrollToGroupSection(groupId)) {
        setPendingScrollGroupId(groupId);
      }
    },
    [scrollToGroupSection]
  );

  // If the target section is not mounted yet, scroll smoothly once it renders.
  useEffect(() => {
    if (!pendingScrollGroupId) return;
    const raf = window.requestAnimationFrame(() => {
      if (scrollToGroupSection(pendingScrollGroupId)) {
        setPendingScrollGroupId('');
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pendingScrollGroupId, serviceGroups, scrollToGroupSection]);

  const handleCartResult = (result, label) => {
    if (result?.error === 'CART_LOCKED') {
      toast.error(result.message || CART_LOCKED_MESSAGE);
    } else if (result?.error === 'DIFFERENT_CATEGORY') {
      /* ReplaceCartModal opens automatically from useCartStore */
    } else if (result?.error === 'DIFFERENT_PROVIDER') {
      toast.error('Your cart has items from another provider. Finish or clear your cart first.');
    } else if (result?.error === 'MAX_QUANTITY') {
      toast.error(`Maximum ${result.maxQuantity} units allowed for ${label}.`);
    } else if (result?.error === 'UNAVAILABLE') {
      toast.error('This option is currently unavailable.');
    }
  };

  const handleAddDirect = (group, sub) => {
    if (sub.hasVariants && Array.isArray(sub.variants) && sub.variants.length > 0) {
      setVariantModal({ group, sub });
      return;
    }
    if (sub.price === null || sub.price === undefined || !Number.isFinite(Number(sub.price))) {
      toast.error('This option is currently unavailable.');
      return;
    }
    const leafTitle = String(sub.title || '').trim();
    const result = addItem({
      categoryId: group.categoryId || category?.categoryRefId || category?.slug,
      serviceGroupId: group.serviceGroupId,
      serviceId: group.serviceGroupId,
      subServiceId: sub.subServiceId,
      serviceTitle: group.title,
      subServiceTitle: leafTitle,
      variantTitle: '',
      leafName: leafTitle,
      ...buildItemImagePayload(sub),
      category: group.categoryName || category?.name || '',
      selectedLocation: activeCity,
      providerId: sub.providerId || '',
      providerName: sub.providerName || '',
      variantId: 'base',
      variantName: leafTitle,
      unitPrice: Number(sub.price),
      currency: sub.currency || 'INR',
      duration: sub.duration || '',
      isConsultation: Boolean(group.isConsultation || sub.isConsultation),
      pricingBasis: group.isConsultation || sub.isConsultation ? 'per visit' : '',
      maxQuantity: sub.maxQuantity || 10,
      isAvailable: sub.isAvailable !== false,
      quantity: 1,
    });
    handleCartResult(result, leafTitle);
  };

  const handleAddVariant = (group, sub, variant) => {
    const leafTitle = String(variant.title || '').trim();
    const result = addItem({
      categoryId: group.categoryId || category?.categoryRefId || category?.slug,
      serviceGroupId: group.serviceGroupId,
      serviceId: group.serviceGroupId,
      subServiceId: sub.subServiceId,
      serviceTitle: group.title,
      subServiceTitle: String(sub.title || '').trim(),
      variantTitle: leafTitle,
      leafName: leafTitle,
      ...buildItemImagePayload(variant),
      category: group.categoryName || category?.name || '',
      selectedLocation: activeCity,
      providerId: sub.providerId || '',
      providerName: sub.providerName || '',
      variantId: variant.variantId,
      variantName: leafTitle,
      unitPrice: Number(variant.price || 0),
      currency: variant.currency || sub.currency || 'INR',
      duration: variant.duration || sub.duration || '',
      isConsultation: Boolean(group.isConsultation || sub.isConsultation),
      pricingBasis: group.isConsultation || sub.isConsultation ? 'per visit' : '',
      maxQuantity: variant.maxQuantity || 10,
      isAvailable: variant.isAvailable !== false,
      quantity: 1,
    });
    handleCartResult(result, leafTitle);
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading category" className="cat-page">
        <div className="cat-breadcrumb" aria-hidden="true">
          <SkeletonText loading width={46} height={13} />
          <span aria-hidden="true">/</span>
          <SkeletonText loading width={96} height={13} />
        </div>
        <div className="cat-layout">
          <aside className="cat-left">
            <CategoryHeader loading />
            <ServiceGroupSelector loading placeholderCount={6} />
          </aside>
          <div className="cat-center">
            <ServiceGroupSection loading placeholderRows={3} />
            <ServiceGroupSection loading placeholderRows={2} />
          </div>
          <aside className="cat-right">
            <div className="cat-promise-card" aria-label="SkillNear Promise">
              <div className="cat-promise-card__head">
                <div>
                  <h2 className="cat-promise-card__title">SkillNear Promise</h2>
                </div>
                <span className="cat-promise-card__badge" aria-hidden="true">
                  <ShieldCheck size={24} strokeWidth={1.75} />
                </span>
              </div>
            </div>
          </aside>
        </div>
      </LoadingBoundary>
    );
  }

  if (error) {
    return (
      <div className="cat-page">
        <ErrorState title="Could not load category" message={error} onRetry={triggerRetry} />
      </div>
    );
  }

  if (!category || serviceGroups.length === 0) {
    return (
      <div className="cat-page">
        <EmptyState
          title={categoryDisabled ? 'Category unavailable' : 'No options available here yet'}
          description={
            notFoundMessage ||
            'No active services are published in this category yet.'
          }
          action={
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Link to="/" className="sn-btn sn-btn--outline">
                Back to home
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="cat-page">
      <nav aria-label="Breadcrumb" className="cat-breadcrumb">
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span className="cat-breadcrumb__current">{category.name}</span>
      </nav>

      <div className="cat-layout">
        {/* LEFT PANEL */}
        <aside className="cat-left">
          <CategoryHeader
            category={category}
            activeCity={activeCity}
            activePincode={activePincode}
          />
          <div className="cat-selector-desktop-only">
            <ServiceGroupSelector
              groups={serviceGroups}
              activeGroupId={activeGroupId}
              onSelect={handleSelectGroup}
            />
          </div>
        </aside>

        {/* CENTER PANEL */}
        <div className="cat-center">
          {serviceGroups.map((group) => (
            <ServiceGroupSection
              key={group.serviceGroupId}
              group={group}
              showInlineVariants={false}
              isActive={activeGroupId === group.serviceGroupId}
              cartItems={cartItems}
              cartLocked={cartLocked}
              onAddDirect={handleAddDirect}
              onOpenVariants={(grp, sub) => setVariantModal({ group: grp, sub })}
              onIncrement={incrementItem}
              onDecrement={decrementItem}
              onOpenDetails={(grp, sub) => setDetailsModal({ group: grp, sub })}
              openReviews={openReviews}
              onToggleReviews={(gid) =>
                setOpenReviews((prev) => ({ ...prev, [gid]: !prev[gid] }))
              }
              renderReviews={(gid) => (
                <ServiceReviewsPanel serviceId={gid} onRatingChanged={triggerRetry} />
              )}
            />
          ))}
        </div>

        {/* RIGHT PANEL */}
        <aside className="cat-right">
          <div className="cat-promise-card" aria-label="SkillNear Promise">
            <div className="cat-promise-card__head">
              <div>
                <h2 className="cat-promise-card__title">SkillNear Promise</h2>
              </div>
              <span className="cat-promise-card__badge" aria-hidden="true">
                <ShieldCheck size={24} strokeWidth={1.75} />
              </span>
            </div>
            <ul className="cat-promise-list">
              <li>
                <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>Verified local professionals</span>
              </li>
              <li>
                <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>Transparent INR pricing</span>
              </li>
              <li>
                <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                <span>OTP-verified service start</span>
              </li>
            </ul>
          </div>

          <CartSummary ctaLabel="Proceed to checkout" ctaTo="/checkout" />
        </aside>
      </div>

      <ServiceDetailsDialog
        serviceGroup={detailsModal?.group}
        subService={detailsModal?.sub}
        cartItems={cartItems}
        onAddVariant={handleAddVariant}
        onIncrement={(key) => incrementItem(key || getLineKey('', 'base'))}
        onDecrement={decrementItem}
        onClose={() => setDetailsModal(null)}
        onPrimaryAction={(grp, sub) =>
          sub.hasVariants ? setVariantModal({ group: grp, sub }) : handleAddDirect(grp, sub)
        }
      />

      <VariantSelector
        carousel
        serviceGroup={variantModal?.group}
        subService={variantModal?.sub}
        cartItems={cartItems}
        onAddVariant={handleAddVariant}
        onIncrement={(key) => incrementItem(key || getLineKey('', 'base'))}
        onDecrement={decrementItem}
        onClose={() => setVariantModal(null)}
      />

      <MobileServiceMenu
        groups={serviceGroups}
        activeGroupId={activeGroupId}
        categoryName={category?.name || ''}
        hasCartBar={cartItems.length > 0}
        onSelectGroup={handleSelectGroup}
      />

      <MobileCartBar ctaLabel="View cart" />
    </div>
  );
};

export default ServiceOptionsPage;
