import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Clock,
  CheckCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Star,
  BadgeCheck,
  ShieldCheck,
  Check,
  Wrench,
  Sparkles,
  Lock,
  Wallet,
  Images,
} from 'lucide-react';
import api from '../../utils/api';
import { formatMoney, toBulletPoints } from '../../utils/serviceOptions';
import { formatDateOnly } from '../../utils/bookingTime';
import useCartStore, { getLineKey } from '../../store/useCartStore';
import VariantCard from './VariantCard';
import Button from '../ui/Button';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../ui/Skeleton';

const PROMISE_ICONS = {
  shield: ShieldCheck,
  check: Check,
  clock: Clock,
  badge: BadgeCheck,
  wrench: Wrench,
  sparkles: Sparkles,
  lock: Lock,
  wallet: Wallet,
};

const ImageGallerySlider = ({ images = [], fallbackTitle = '' }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState([]);
  const touchStartXRef = useRef(null);

  const visibleImages = images.filter((img) => img?.url && !brokenUrls.includes(img.url));
  if (visibleImages.length === 0) return null;

  const safeIndex = Math.min(activeIndex, visibleImages.length - 1);
  const isSlider = visibleImages.length > 1;

  const goPrev = () => setActiveIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % visibleImages.length);

  const handleTouchStart = (e) => {
    if (!isSlider) return;
    touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (!isSlider || touchStartXRef.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX;
    if (typeof endX === 'number') {
      const delta = endX - touchStartXRef.current;
      if (Math.abs(delta) > 42) {
        if (delta < 0) goNext();
        else goPrev();
      }
    }
    touchStartXRef.current = null;
  };

  return (
    <div
      className="sdm-slider"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      tabIndex={isSlider ? 0 : undefined}
      onKeyDown={
        isSlider
          ? (e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goPrev();
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                goNext();
              }
            }
          : undefined
      }
      aria-label={isSlider ? `Image gallery, ${visibleImages.length} images` : undefined}
    >
      <div
        className="sdm-slider__track"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {visibleImages.map((img, idx) => (
          <div key={`${img.url}-${idx}`} className="sdm-slider__slide">
            <img
              src={img.url}
              alt={img.alt || fallbackTitle}
              className="sdm-slider__img"
              loading={idx === 0 ? 'eager' : 'lazy'}
              onError={() =>
                setBrokenUrls((prev) => (prev.includes(img.url) ? prev : [...prev, img.url]))
              }
            />
          </div>
        ))}
      </div>

      {isSlider && (
        <>
          <button
            type="button"
            className="sdm-slider__nav sdm-slider__nav--prev"
            aria-label="Previous image"
            onClick={goPrev}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdm-slider__nav sdm-slider__nav--next"
            aria-label="Next image"
            onClick={goNext}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <div className="sdm-slider__dots" role="tablist" aria-label="Gallery slides">
            {visibleImages.map((img, idx) => (
              <button
                key={`dot-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeIndex}
                aria-label={`View image ${idx + 1} of ${visibleImages.length}`}
                className={`sdm-slider__dot${idx === safeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const LandscapeBannerCarousel = ({
  images = [],
  fallbackTitle = '',
  eagerFirst = false,
  className = '',
  ariaLabel = 'Banner carousel',
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState([]);
  const touchStartXRef = useRef(null);

  const visibleImages = images.filter((img) => img?.url && !brokenUrls.includes(img.url));
  if (visibleImages.length === 0) return null;

  const safeIndex = Math.min(activeIndex, visibleImages.length - 1);
  const isSlider = visibleImages.length > 1;
  const goPrev = () => setActiveIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % visibleImages.length);

  const handleTouchStart = (e) => {
    if (!isSlider) return;
    touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (!isSlider || touchStartXRef.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX;
    if (typeof endX === 'number') {
      const delta = endX - touchStartXRef.current;
      if (Math.abs(delta) > 36) {
        if (delta < 0) goNext();
        else goPrev();
      }
    }
    touchStartXRef.current = null;
  };

  return (
    <div
      className={`sdm-banner-carousel${className ? ` ${className}` : ''}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      tabIndex={isSlider ? 0 : undefined}
      onKeyDown={
        isSlider
          ? (e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goPrev();
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                goNext();
              }
            }
          : undefined
      }
      role={isSlider ? 'region' : undefined}
      aria-roledescription={isSlider ? 'carousel' : undefined}
      aria-label={isSlider ? `${ariaLabel}, ${visibleImages.length} slides` : undefined}
    >
      <div
        className="sdm-banner-carousel__track"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {visibleImages.map((img, idx) => {
          const hasCaption = Boolean(String(img.title || '').trim() || String(img.description || '').trim());
          return (
            <div key={`${img.url}-${idx}`} className="sdm-banner-carousel__slide">
              <img
                src={img.url}
                alt={img.alt || img.title || fallbackTitle}
                className="sdm-banner-carousel__img"
                loading={eagerFirst && idx === 0 ? 'eager' : 'lazy'}
                onError={() =>
                  setBrokenUrls((prev) => (prev.includes(img.url) ? prev : [...prev, img.url]))
                }
              />
              {hasCaption && (
                <div className="sdm-banner-carousel__caption">
                  {img.title && <strong className="sdm-banner-carousel__caption-title">{img.title}</strong>}
                  {img.description && <p className="sdm-banner-carousel__caption-desc">{img.description}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isSlider && (
        <>
          <button
            type="button"
            className="sdm-banner-carousel__nav sdm-banner-carousel__nav--prev"
            aria-label="Previous slide"
            onClick={goPrev}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdm-banner-carousel__nav sdm-banner-carousel__nav--next"
            aria-label="Next slide"
            onClick={goNext}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <div className="sdm-banner-carousel__dots" role="tablist" aria-label="Banner slides">
            {visibleImages.map((_, idx) => (
              <button
                key={`bdot-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeIndex}
                aria-label={`Slide ${idx + 1} of ${visibleImages.length}`}
                className={`sdm-banner-carousel__dot${idx === safeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const FaqAccordionItem = ({ item, idPrefix, isOpen, onToggle }) => (
  <div className="sdm-faq__item">
    <button
      type="button"
      className="sdm-faq__trigger"
      aria-expanded={isOpen}
      aria-controls={`${idPrefix}-panel`}
      onClick={onToggle}
    >
      <span>{item.question}</span>
      {isOpen ? (
        <ChevronUp size={16} aria-hidden="true" />
      ) : (
        <ChevronDown size={16} aria-hidden="true" />
      )}
    </button>
    {isOpen && (
      <div id={`${idPrefix}-panel`} className="sdm-faq__panel">
        <p>{item.answer}</p>
      </div>
    )}
  </div>
);

const ServiceDetailsDialog = ({
  subService,
  serviceGroup,
  cartItems = [],
  onAddVariant,
  onIncrement,
  onDecrement,
  onClose,
  onPrimaryAction,
}) => {
  const closeBtnRef = useRef(null);
  const cartLocked = useCartStore((s) => s.cartLocked);
  const [openFaqKey, setOpenFaqKey] = useState(null);
  const [galleryOpenKey, setGalleryOpenKey] = useState('');
  const [brokenState, setBrokenState] = useState({ key: '', thumbs: [], tech: [] });
  const [payload, setPayload] = useState({ key: '', data: null, error: '' });

  const serviceGroupId = serviceGroup?.serviceGroupId || serviceGroup?._id || '';
  const subServiceId = subService?.subServiceId || 'base';
  const requestKey = subService && serviceGroupId ? `${serviceGroupId}:${subServiceId}` : '';

  const galleryOpen = Boolean(requestKey) && galleryOpenKey === requestKey;
  const brokenThumbs = brokenState.key === requestKey ? brokenState.thumbs : [];
  const brokenTechUrls = brokenState.key === requestKey ? brokenState.tech : [];

  useEffect(() => {
    if (!requestKey) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (galleryOpen) setGalleryOpenKey('');
        else onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [requestKey, galleryOpen, onClose]);

  useEffect(() => {
    if (!requestKey) return undefined;
    const controller = new AbortController();
    api
      .get(
        `/api/catalog/services/${encodeURIComponent(serviceGroupId)}/items/${encodeURIComponent(subServiceId)}/details`,
        { signal: controller.signal }
      )
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setPayload({ key: requestKey, data, error: '' });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setPayload({
          key: requestKey,
          data: null,
          error: err?.response?.data?.message || 'Unable to load extra service details right now.',
        });
      });

    return () => controller.abort();
  }, [requestKey, serviceGroupId, subServiceId]);

  if (!subService || !serviceGroup) return null;

  const isLoading = payload.key !== requestKey;
  const serverData = !isLoading ? payload.data : null;
  const fetchError = !isLoading ? payload.error : '';

  const resolvedItem = serverData?.item || subService;
  const resolvedGroup = serverData?.serviceGroup || serviceGroup;
  const gallery = Array.isArray(serverData?.gallery) ? serverData.gallery : [];
  const variants = Array.isArray(serverData?.variants)
    ? serverData.variants
    : Array.isArray(subService.variants)
      ? subService.variants
      : [];
  const sections = Array.isArray(serverData?.sections) ? serverData.sections : [];
  const reviewData = serverData?.reviews || { summary: { count: 0, averageRating: null }, items: [] };

  const inclusions = Array.isArray(resolvedItem.inclusions) ? resolvedItem.inclusions : [];
  const exclusions = Array.isArray(resolvedItem.exclusions) ? resolvedItem.exclusions : [];
  const isConsultation = Boolean(resolvedItem.isConsultation || resolvedGroup.isConsultation);
  const feeCovers = String(
    resolvedItem.consultationFeeCovers || resolvedGroup.consultationFeeCovers || ''
  ).trim();
  const hasVariants = variants.length > 0;
  const hasRating = Number(reviewData.summary?.count) > 0 && Number(reviewData.summary?.averageRating) > 0;

  const displayPrice = resolvedItem.isHourlyOnly && resolvedItem.hourlyOffering
    ? `${formatMoney(resolvedItem.hourlyOffering.hourlyRate, resolvedItem.currency || 'INR')}/hr`
    : hasVariants
      ? resolvedItem.startingPrice !== null && resolvedItem.startingPrice !== undefined
        ? `Starts at ${formatMoney(resolvedItem.startingPrice, resolvedItem.currency || 'INR')}`
        : 'See options'
      : resolvedItem.price !== null && resolvedItem.price !== undefined
        ? isConsultation && Number(resolvedItem.price) === 0
          ? 'Free'
          : formatMoney(resolvedItem.price, resolvedItem.currency || 'INR')
        : 'Price on request';

  const canHandleVariantCart = typeof onAddVariant === 'function';
  const showBottomCta =
    !hasVariants &&
    (resolvedItem.isAvailable !== false || (resolvedItem.isHourlyOnly && resolvedItem.hourlyOffering));

  const validGallery = gallery.filter((img) => img?.url && !brokenThumbs.includes(img.url));
  const fallbackThumbCandidates = [resolvedItem.secondaryImage, resolvedItem.image]
    .map((u) => String(u || '').trim())
    .filter((u) => u && !brokenThumbs.includes(u));
  const compactThumbUrl = validGallery[0]?.url || fallbackThumbCandidates[0] || '';
  const descriptionBullets = toBulletPoints(resolvedItem.description);

  const rawCoverSlides =
    serverData?.coverBanner?.enabled && Array.isArray(serverData?.coverBanner?.images)
      ? serverData.coverBanner.images.filter((s) => String(s?.url || '').trim())
      : [];
  const hasCoverBanner = !isLoading && rawCoverSlides.length > 0;

  return (
    <>
      <div
        className="cat-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={`Details for ${resolvedItem.title}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className={`cat-modal sdm-modal${hasCoverBanner ? ' sdm-modal--has-cover' : ''}`}>
          {hasCoverBanner ? (
            <div className="sdm-cover-header">
              <div className="sdm-cover-header__banner-wrap">
                <LandscapeBannerCarousel
                  images={rawCoverSlides}
                  fallbackTitle={resolvedItem.title}
                  eagerFirst
                  className="sdm-banner-carousel--cover"
                  ariaLabel={`${resolvedItem.title} cover banner`}
                />
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="sdm-cover-close-btn"
                  aria-label="Close service details"
                  onClick={onClose}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <div className="sdm-cover-info">
                <div className="sdm-cover-info__text">
                  <p className="sdm-hero__eyebrow">
                    {isConsultation ? 'Book a consultation' : resolvedGroup.title}
                  </p>
                  <h2 className="cat-modal__title sdm-hero__title">{resolvedItem.title}</h2>
                  <div className="sdm-price-row">
                    <strong className="sdm-price">{displayPrice}</strong>
                    {resolvedItem.duration && (
                      <span className="sdm-meta-chip">
                        <Clock size={13} aria-hidden="true" /> {resolvedItem.duration}
                      </span>
                    )}
                    {hasRating && (
                      <span className="sdm-meta-chip sdm-meta-chip--strong">
                        <Star size={13} fill="currentColor" aria-hidden="true" />
                        {Number(reviewData.summary.averageRating).toFixed(1)} ({reviewData.summary.count})
                      </span>
                    )}
                  </div>
                  {descriptionBullets.length > 0 && (
                    <p className="sdm-hero__summary">{descriptionBullets[0]}</p>
                  )}
                </div>

                {showBottomCta && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!resolvedItem.isHourlyOnly && cartLocked}
                    onClick={() => {
                      onClose();
                      onPrimaryAction?.(resolvedGroup, resolvedItem);
                    }}
                  >
                    {resolvedItem.isHourlyOnly ? 'Select hourly' : 'Add'}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="cat-modal__head sdm-head">
              <div className="sdm-hero">
                <div className="sdm-hero__info">
                  <p className="sdm-hero__eyebrow">
                    {isConsultation ? 'Book a consultation' : resolvedGroup.title}
                  </p>
                  <h2 className="cat-modal__title sdm-hero__title">{resolvedItem.title}</h2>
                  <div className="sdm-price-row">
                    <strong className="sdm-price">{displayPrice}</strong>
                    {resolvedItem.duration && (
                      <span className="sdm-meta-chip">
                        <Clock size={13} aria-hidden="true" /> {resolvedItem.duration}
                      </span>
                    )}
                    {hasRating && (
                      <span className="sdm-meta-chip sdm-meta-chip--strong">
                        <Star size={13} fill="currentColor" aria-hidden="true" />
                        {Number(reviewData.summary.averageRating).toFixed(1)} ({reviewData.summary.count})
                      </span>
                    )}
                  </div>
                  {descriptionBullets.length > 0 && (
                    <p className="sdm-hero__summary">{descriptionBullets[0]}</p>
                  )}
                </div>

                {!isLoading && compactThumbUrl && (
                  <button
                    type="button"
                    className={`sdm-hero__thumb-btn${validGallery.length > 1 ? ' is-multi' : ''}`}
                    aria-label={
                      validGallery.length > 1
                        ? `Open gallery (${validGallery.length} photos)`
                        : `View photo for ${resolvedItem.title}`
                    }
                    onClick={() => {
                      if (validGallery.length > 0) setGalleryOpenKey(requestKey);
                    }}
                  >
                    <img
                      src={compactThumbUrl}
                      alt={resolvedItem.title}
                      className="sdm-hero__thumb"
                      onError={() =>
                        setBrokenState((prev) => {
                          const base = prev.key === requestKey ? prev : { key: requestKey, thumbs: [], tech: [] };
                          return base.thumbs.includes(compactThumbUrl)
                            ? base
                            : { ...base, thumbs: [...base.thumbs, compactThumbUrl] };
                        })
                      }
                    />
                    {validGallery.length > 1 && (
                      <span className="sdm-hero__badge" aria-hidden="true">
                        <Images size={11} /> {validGallery.length}
                      </span>
                    )}
                  </button>
                )}

                {isLoading && (
                  <SkeletonMedia loading width={88} height={88} radius={14} className="sdm-hero__skel-thumb" />
                )}
              </div>

              <button
                ref={closeBtnRef}
                type="button"
                className="cat-modal__close sdm-close-btn"
                aria-label="Close service details"
                onClick={onClose}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="cat-modal__body sdm-body">
            {isLoading ? (
              <LoadingBoundary loading label="Loading service details" className="sdm-loading">
                <div className="sdm-variant-strip" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="sdm-skel-variant">
                      <SkeletonMedia loading width="100%" height={92} radius={10} />
                      <SkeletonText loading width="78%" height={13} />
                      <SkeletonText loading width="46%" height={12} />
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <SkeletonText loading width="36%" height={16} />
                  <SkeletonText loading lines={2} width="88%" lastLineWidth="56%" height={13} gap={8} />
                </div>
              </LoadingBoundary>
            ) : (
              <>
                {fetchError && (
                  <p className="sdm-inline-note" role="status">
                    {fetchError}
                  </p>
                )}

                {/* Compact horizontally scrollable Variants / Available options */}
                {hasVariants && (
                  <section className="sdm-section" aria-label="Available options">
                    <h3 className="sdm-section__title">Available options</h3>
                    <div className="sdm-variant-strip">
                      {variants.map((variant) => {
                        const lineKey = getLineKey(
                          resolvedGroup.serviceGroupId,
                          variant.variantId,
                          resolvedItem.subServiceId
                        );
                        const entry = cartItems.find(
                          (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
                        );
                        return (
                          <VariantCard
                            key={variant.variantId}
                            variant={variant}
                            compact
                            quantity={entry?.quantity || 0}
                            disabled={cartLocked}
                            onAdd={() => {
                              if (canHandleVariantCart) {
                                onAddVariant(resolvedGroup, resolvedItem, variant);
                              } else {
                                onClose();
                                onPrimaryAction?.(resolvedGroup, resolvedItem);
                              }
                            }}
                            onIncrement={() => onIncrement?.(lineKey)}
                            onDecrement={() => onDecrement?.(lineKey)}
                          />
                        );
                      })}
                    </div>
                  </section>
                )}

                {isConsultation && (
                  <p className="cat-sub-row__note" style={{ marginTop: 0 }}>
                    The professional will assess your requirement and explain any additional work and quote before it begins.
                  </p>
                )}

                {isConsultation && feeCovers && (
                  <p className="cat-sub-row__note" style={{ marginTop: 0 }}>
                    <strong>Fee covers:</strong> {feeCovers}
                  </p>
                )}

                {descriptionBullets.length > 1 && (
                  <ul className="cat-sub-row__bullets sdm-desc-list">
                    {descriptionBullets.slice(1).map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                )}

                {inclusions.length > 0 && (
                  <section className="sdm-section">
                    <h3 className="sdm-section__title">What is included</h3>
                    <ul className="cat-detail-list">
                      {inclusions.map((inc, idx) => (
                        <li key={idx}>
                          <CheckCircle size={15} color="var(--color-success)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                          <span>{inc}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {exclusions.length > 0 && (
                  <section className="sdm-section">
                    <h3 className="sdm-section__title">What is excluded</h3>
                    <ul className="cat-detail-list">
                      {exclusions.map((exc, idx) => (
                        <li key={idx}>
                          <Ban size={15} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                          <span>{exc}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Dynamic DB-configured sections in admin display order */}
                {sections.map((section) => {
                  if (section.key === 'howItWorks') {
                    const hasSteps = Array.isArray(section.steps) && section.steps.length > 0;
                    const processImages =
                      section.imagesEnabled !== false && Array.isArray(section.images)
                        ? section.images
                        : section.image
                          ? [{ url: section.image, alt: section.title }]
                          : [];
                    if (!hasSteps && processImages.length === 0) return null;
                    return (
                      <section key={section.key} className="sdm-section">
                        <h3 className="sdm-section__title">{section.title}</h3>
                        {hasSteps && (
                          <ol className="sdm-steps sdm-timeline">
                            {section.steps.map((step, idx) => (
                              <li key={step._id || idx} className="sdm-step">
                                <span className="sdm-step__num" aria-hidden="true">{idx + 1}</span>
                                <div className="sdm-step__content">
                                  <strong className="sdm-step__title">{step.title}</strong>
                                  {step.description && <p className="sdm-step__desc">{step.description}</p>}
                                  {step.image && (
                                    <img
                                      src={step.image}
                                      alt={step.title}
                                      className="sdm-step__img"
                                      loading="lazy"
                                    />
                                  )}
                                </div>
                              </li>
                            ))}
                          </ol>
                        )}
                        {processImages.length > 0 && (
                          <LandscapeBannerCarousel
                            images={processImages}
                            fallbackTitle={section.title || 'Working process'}
                            className="sdm-banner-carousel--process"
                            ariaLabel={`${section.title || 'Working process'} gallery`}
                          />
                        )}
                      </section>
                    );
                  }

                  if (section.key === 'topTechnicians') {
                    const techImg = String(section.image || '').trim();
                    if (!techImg || brokenTechUrls.includes(techImg)) return null;
                    return (
                      <section key={section.key} className="sdm-section">
                        {section.title && <h3 className="sdm-section__title">{section.title}</h3>}
                        <div className="sdm-tech-banner">
                          <img
                            src={techImg}
                            alt={section.title || 'Top technicians'}
                            className="sdm-tech-banner__img"
                            loading="lazy"
                            onError={() =>
                              setBrokenState((prev) => {
                                const base = prev.key === requestKey ? prev : { key: requestKey, thumbs: [], tech: [] };
                                return base.tech.includes(techImg)
                                  ? base
                                  : { ...base, tech: [...base.tech, techImg] };
                              })
                            }
                          />
                        </div>
                      </section>
                    );
                  }

                  if (section.key === 'ourPromises') {
                    return (
                      <section key={section.key} className="sdm-section">
                        <h3 className="sdm-section__title">{section.title}</h3>
                        {section.image && (
                          <img src={section.image} alt={section.title} className="sdm-section__img" loading="lazy" />
                        )}
                        <ul className="sdm-promises">
                          {section.items.map((item, idx) => {
                            const IconComp = PROMISE_ICONS[item.icon] || ShieldCheck;
                            return (
                              <li key={item._id || idx} className="sdm-promise">
                                {item.image ? (
                                  <img src={item.image} alt="" className="sdm-promise__img" loading="lazy" />
                                ) : (
                                  <span className="sdm-promise__icon" aria-hidden="true">
                                    <IconComp size={16} strokeWidth={1.9} />
                                  </span>
                                )}
                                <div>
                                  <strong className="sdm-promise__title">{item.title}</strong>
                                  {item.description && <p className="sdm-promise__desc">{item.description}</p>}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  }

                  if (section.key === 'faqs') {
                    return (
                      <section key={section.key} className="sdm-section">
                        <h3 className="sdm-section__title">{section.title}</h3>
                        {section.image && (
                          <img src={section.image} alt={section.title} className="sdm-section__img" loading="lazy" />
                        )}
                        <div className="sdm-faq">
                          {section.items.map((faq, idx) => {
                            const faqKey = `${requestKey}-${faq._id || idx}`;
                            return (
                              <FaqAccordionItem
                                key={faqKey}
                                item={faq}
                                idPrefix={`sdm-faq-${idx}`}
                                isOpen={openFaqKey === faqKey}
                                onToggle={() => setOpenFaqKey((prev) => (prev === faqKey ? null : faqKey))}
                              />
                            );
                          })}
                        </div>
                      </section>
                    );
                  }

                  if (section.key === 'reviews' && reviewData.items.length > 0) {
                    return (
                      <section key={section.key} className="sdm-section">
                        <div className="sdm-reviews-head">
                          <h3 className="sdm-section__title">{section.title}</h3>
                          {hasRating && (
                            <span className="sdm-meta-chip sdm-meta-chip--strong">
                              <Star size={13} fill="currentColor" aria-hidden="true" />
                              {Number(reviewData.summary.averageRating).toFixed(1)} · {reviewData.summary.count} {reviewData.summary.count === 1 ? 'review' : 'reviews'}
                            </span>
                          )}
                        </div>
                        <div className="sdm-reviews">
                          {reviewData.items.map((rev) => (
                            <article key={rev._id} className="sdm-review">
                              <div className="sdm-review__head">
                                <strong className="sdm-review__name">{rev.reviewerName}</strong>
                                <span className="sdm-review__rating">
                                  <Star size={12} fill="currentColor" aria-hidden="true" /> {rev.rating}
                                </span>
                              </div>
                              <p className="sdm-review__text">{rev.comment}</p>
                              {rev.createdAt && (
                                <span className="sdm-review__date">{formatDateOnly(rev.createdAt)}</span>
                              )}
                            </article>
                          ))}
                        </div>
                      </section>
                    );
                  }

                  return null;
                })}
              </>
            )}
          </div>

          <div className="cat-modal__foot">
            <Button variant="outline" size="sm" onClick={onClose}>
              {hasVariants ? 'Done' : 'Close'}
            </Button>
            {showBottomCta && !hasCoverBanner && (
              <Button
                variant="primary"
                size="sm"
                disabled={!resolvedItem.isHourlyOnly && cartLocked}
                onClick={() => {
                  onClose();
                  onPrimaryAction?.(resolvedGroup, resolvedItem);
                }}
              >
                {resolvedItem.isHourlyOnly ? 'Select hourly' : 'Add to cart'}
              </Button>
            )}
          </div>
        </div>
      </div>

      {galleryOpen && validGallery.length > 0 && (
        <div
          className="sdm-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Photos for ${resolvedItem.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setGalleryOpenKey('');
          }}
        >
          <div className="sdm-lightbox__inner">
            <button
              type="button"
              className="sdm-lightbox__close"
              aria-label="Close photo gallery"
              onClick={() => setGalleryOpenKey('')}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <ImageGallerySlider
              key={`${requestKey}-lb`}
              images={validGallery}
              fallbackTitle={resolvedItem.title}
            />
          </div>
        </div>
      )}
    </>
  );
};

export default ServiceDetailsDialog;
