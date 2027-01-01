import React, { useEffect, useState, useCallback, useMemo, useRef, useId } from 'react';
import {
  X,
  Save,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Star,
  RotateCcw,
  ImagePlus,
  Clock,
  CheckCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  BadgeCheck,
  ShieldCheck,
  Check,
  Wrench,
  Sparkles,
  Lock,
  Wallet,
  Images,
  GripVertical,
  Upload,
} from 'lucide-react';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import { formatDateOnly } from '../../utils/istTime';
import { confirmAction, showToast } from '../DialogProvider';
import Button from '../Button';
import Dropdown from '../Dropdown';
import StatusBadge from '../StatusBadge';
import CatalogMediaField from './CatalogMediaField';
import { ErrorBanner, NoticeBanner } from '../Feedback';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../Skeleton';

const ICON_OPTIONS = [
  { value: 'shield', label: 'Shield' },
  { value: 'check', label: 'Checkmark' },
  { value: 'clock', label: 'Clock' },
  { value: 'badge', label: 'Verified Badge' },
  { value: 'wrench', label: 'Tools' },
  { value: 'sparkles', label: 'Quality' },
  { value: 'lock', label: 'Security' },
  { value: 'wallet', label: 'Pricing' },
];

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

const toBulletPoints = (text = '') =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);

const formatMoney = (amount, currency = 'INR') => {
  const num = Number(amount || 0);
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
};

const moveItem = (list, index, dir) => {
  const nextIdx = index + dir;
  if (nextIdx < 0 || nextIdx >= list.length) return list;
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIdx, 0, moved);
  return copy.map((entry, idx) => ({ ...entry, displayOrder: idx }));
};

const MAX_COVER_SLIDES = 10;
const MAX_PROCESS_SLIDES = 10;

const isSafeUrl = (raw = '') => {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.startsWith('/') && !val.startsWith('//')) return !val.includes('..');
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const reorderList = (list, fromIdx, toIdx) => {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= list.length || toIdx >= list.length) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy.map((entry, idx) => ({ ...entry, displayOrder: idx }));
};

const emptyDetails = () => ({
  displayDescription: '',
  galleryImages: [],
  coverBanner: {
    enabled: false,
    images: [],
  },
  howItWorks: {
    visible: true,
    title: 'Our process',
    displayOrder: 1,
    image: '',
    imagesEnabled: true,
    images: [],
    steps: [],
  },
  topTechnicians: {
    visible: true,
    title: 'Top technicians',
    displayOrder: 2,
    image: '',
    headline: '',
    description: '',
    showEligibleProviders: false,
  },
  ourPromises: {
    visible: true,
    title: 'Our promises',
    displayOrder: 3,
    image: '',
    items: [],
  },
  faqs: {
    visible: true,
    title: 'Frequently asked questions',
    displayOrder: 4,
    image: '',
    items: [],
  },
  reviews: {
    visible: true,
    title: 'Customer reviews',
    displayOrder: 5,
  },
});

const normalizeDetails = (loaded = {}) => {
  const base = emptyDetails();
  const rawProcessImages = Array.isArray(loaded.howItWorks?.images)
    ? loaded.howItWorks.images
    : [];
  const legacyProcessImg = String(loaded.howItWorks?.image || '').trim();
  const processImages =
    rawProcessImages.length > 0
      ? rawProcessImages
      : legacyProcessImg
        ? [{ url: legacyProcessImg, alt: '', title: '', description: '', displayOrder: 0 }]
        : [];
  return {
    displayDescription: loaded.displayDescription || '',
    galleryImages: Array.isArray(loaded.galleryImages) ? loaded.galleryImages : [],
    coverBanner: {
      enabled: Boolean(loaded.coverBanner?.enabled),
      images: Array.isArray(loaded.coverBanner?.images) ? loaded.coverBanner.images : [],
    },
    howItWorks: {
      ...base.howItWorks,
      ...(loaded.howItWorks || {}),
      imagesEnabled: loaded.howItWorks?.imagesEnabled !== false,
      images: processImages,
      steps: Array.isArray(loaded.howItWorks?.steps) ? loaded.howItWorks.steps : [],
    },
    topTechnicians: {
      ...base.topTechnicians,
      ...(loaded.topTechnicians || {}),
    },
    ourPromises: {
      ...base.ourPromises,
      ...(loaded.ourPromises || {}),
      items: Array.isArray(loaded.ourPromises?.items) ? loaded.ourPromises.items : [],
    },
    faqs: {
      ...base.faqs,
      ...(loaded.faqs || {}),
      items: Array.isArray(loaded.faqs?.items) ? loaded.faqs.items : [],
    },
    reviews: {
      ...base.reviews,
      ...(loaded.reviews || {}),
    },
  };
};

const buildDraftGallery = (galleryImages = [], item = null) => {
  const custom = Array.isArray(galleryImages)
    ? galleryImages.filter((g) => String(g?.url || '').trim())
    : [];
  if (custom.length > 0) {
    const sorted = [...custom].sort((a, b) => {
      if (Boolean(a.isCover) !== Boolean(b.isCover)) return a.isCover ? -1 : 1;
      return Number(a.displayOrder || 0) - Number(b.displayOrder || 0);
    });
    return sorted.map((g, idx) => ({
      url: String(g.url).trim(),
      alt: String(g.alt || item?.title || '').trim(),
      isCover: idx === 0,
    }));
  }
  const candidates = [item?.secondaryImage, item?.image]
    .map((u) => String(u || '').trim())
    .filter(Boolean);
  return [...new Set(candidates)].map((url, idx) => ({
    url,
    alt: String(item?.title || '').trim(),
    isCover: idx === 0,
  }));
};

const PreviewBannerCarousel = ({
  images = [],
  fallbackTitle = '',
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

  return (
    <div
      className={`sdm-pv-banner${className ? ` ${className}` : ''}`}
      onTouchStart={(e) => {
        if (!isSlider) return;
        touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (!isSlider || touchStartXRef.current === null) return;
        const endX = e.changedTouches?.[0]?.clientX;
        if (typeof endX === 'number' && Math.abs(endX - touchStartXRef.current) > 36) {
          if (endX - touchStartXRef.current < 0) goNext();
          else goPrev();
        }
        touchStartXRef.current = null;
      }}
      aria-label={isSlider ? `${ariaLabel}, ${visibleImages.length} slides` : undefined}
    >
      <div
        className="sdm-pv-banner__track"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {visibleImages.map((img, idx) => {
          const hasCaption = Boolean(String(img.title || '').trim() || String(img.description || '').trim());
          return (
            <div key={`${img.url}-${idx}`} className="sdm-pv-banner__slide">
              <img
                src={img.url}
                alt={img.alt || img.title || fallbackTitle}
                className="sdm-pv-banner__img"
                onError={() =>
                  setBrokenUrls((prev) => (prev.includes(img.url) ? prev : [...prev, img.url]))
                }
              />
              {hasCaption && (
                <div className="sdm-pv-banner__caption">
                  {img.title && <strong className="sdm-pv-banner__caption-title">{img.title}</strong>}
                  {img.description && <p className="sdm-pv-banner__caption-desc">{img.description}</p>}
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
            className="sdm-pv-banner__nav sdm-pv-banner__nav--prev"
            aria-label="Previous slide"
            onClick={goPrev}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdm-pv-banner__nav sdm-pv-banner__nav--next"
            aria-label="Next slide"
            onClick={goNext}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <div className="sdm-pv-banner__dots" role="tablist" aria-label="Banner slides">
            {visibleImages.map((_, idx) => (
              <button
                key={`pbdot-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeIndex}
                aria-label={`Slide ${idx + 1} of ${visibleImages.length}`}
                className={`sdm-pv-banner__dot${idx === safeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const BannerSlidesEditor = ({
  idPrefix,
  title,
  description,
  enabled,
  onToggleEnabled,
  images,
  onChangeImages,
  maxImages = 10,
  onUpload,
  onError,
  defaultAlt = '',
}) => {
  const [uploadingLabel, setUploadingLabel] = useState('');
  const [dragIdx, setDragIdx] = useState(null);
  const [overIdx, setOverIdx] = useState(null);
  const [replaceBusyIdx, setReplaceBusyIdx] = useState(null);

  const handleMultiUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    e.target.value = '';
    const remaining = Math.max(0, maxImages - images.length);
    if (remaining === 0) {
      onError?.(`${title} supports at most ${maxImages} images.`);
      return;
    }
    const batch = files.slice(0, remaining);
    for (let i = 0; i < batch.length; i += 1) {
      const file = batch[i];
      if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
        onError?.(`"${file.name}" must be a PNG, JPEG, or WebP image.`);
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        onError?.(`"${file.name}" exceeds the 5 MB image limit.`);
        continue;
      }
      setUploadingLabel(`Uploading ${i + 1}/${batch.length}…`);
      try {
        const url = await onUpload(file);
        if (!url) continue;
        onChangeImages((prev) => [
          ...prev,
          {
            url,
            alt: defaultAlt,
            title: '',
            description: '',
            displayOrder: prev.length,
          },
        ]);
      } catch (err) {
        onError?.(formatAdminApiError(err, `Failed to upload "${file.name}".`));
      }
    }
    setUploadingLabel('');
  };

  const handleReplaceUpload = async (idx, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      onError?.(`"${file.name}" must be a PNG, JPEG, or WebP image.`);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onError?.(`"${file.name}" exceeds the 5 MB image limit.`);
      return;
    }
    setReplaceBusyIdx(idx);
    try {
      const url = await onUpload(file);
      if (url) {
        onChangeImages((prev) =>
          prev.map((slide, i) => (i === idx ? { ...slide, url } : slide))
        );
      }
    } catch (err) {
      onError?.(formatAdminApiError(err, 'Failed to replace image.'));
    } finally {
      setReplaceBusyIdx(null);
    }
  };

  return (
    <div className="sde-banner-editor">
      <div className="sub-section-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <h3 className="cat-editor__section-title">
            {title} ({images.length}/{maxImages})
          </h3>
          <p className="cat-editor__section-desc">{description}</p>
        </div>

        <label className="checkbox-row" style={{ flexShrink: 0 }}>
          <input
            type="checkbox"
            checked={Boolean(enabled)}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          <span>Enabled</span>
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label
          className={`sn-btn sn-btn--secondary sn-btn--sm${images.length >= maxImages ? ' is-disabled' : ''}`}
          style={{ cursor: images.length >= maxImages ? 'not-allowed' : 'pointer' }}
        >
          <ImagePlus size={14} aria-hidden="true" />
          <span>{uploadingLabel || 'Upload images'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            disabled={images.length >= maxImages || Boolean(uploadingLabel)}
            onChange={handleMultiUpload}
          />
        </label>

        <Button
          size="sm"
          variant="secondary"
          disabled={images.length >= maxImages}
          icon={<Plus size={14} />}
          onClick={() =>
            onChangeImages((prev) => [
              ...prev,
              {
                url: '',
                alt: defaultAlt,
                title: '',
                description: '',
                displayOrder: prev.length,
              },
            ])
          }
        >
          Add URL
        </Button>

        {images.length > 1 && (
          <span className="sde-banner-hint">Drag handle or use arrows to reorder slides</span>
        )}
      </div>

      {images.length === 0 ? (
        <div className="sub-empty">
          No {title.toLowerCase()} added yet. Upload landscape photos or add image URLs.
        </div>
      ) : (
        <div className="sde-list">
          {images.map((slide, idx) => {
            const urlInvalid = Boolean(slide.url) && !isSafeUrl(slide.url);
            return (
              <div
                key={slide._id || `${idPrefix}-${idx}`}
                className={`sde-card sde-slide-card${overIdx === idx && dragIdx !== idx ? ' is-drag-over' : ''}`}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (overIdx !== idx) setOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (overIdx === idx) setOverIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIdx !== null && dragIdx !== idx) {
                    onChangeImages((prev) => reorderList(prev, dragIdx, idx));
                  }
                  setDragIdx(null);
                  setOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setOverIdx(null);
                }}
              >
                <div className="sde-slide-card__row">
                  <span className="sde-slide-card__drag" aria-hidden="true" title="Drag to reorder">
                    <GripVertical size={15} />
                  </span>

                  <div className="sde-slide-card__thumb-wrap">
                    {slide.url && !urlInvalid ? (
                      <img src={slide.url} alt={slide.alt || `Slide ${idx + 1}`} className="sde-slide-card__thumb" />
                    ) : (
                      <span className="sde-slide-card__thumb-empty">#{idx + 1}</span>
                    )}
                  </div>

                  <div className="sde-card__fields">
                    <div className="form-field">
                      <label htmlFor={`${idPrefix}-url-${idx}`} className="form-label">
                        Slide #{idx + 1} image URL
                      </label>
                      <input
                        id={`${idPrefix}-url-${idx}`}
                        className={`input-field${urlInvalid ? ' is-invalid' : ''}`}
                        placeholder="https://... or /images/banner.webp"
                        value={slide.url || ''}
                        onChange={(e) =>
                          onChangeImages((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, url: e.target.value } : s))
                          )
                        }
                      />
                      {urlInvalid && (
                        <span className="sde-field-error">
                          Use a valid https:// URL or relative path starting with /.
                        </span>
                      )}
                    </div>

                    <div className="form-grid-2">
                      <input
                        className="input-field"
                        maxLength={120}
                        placeholder="Optional slide title"
                        aria-label={`Slide ${idx + 1} title`}
                        value={slide.title || ''}
                        onChange={(e) =>
                          onChangeImages((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                          )
                        }
                      />
                      <input
                        className="input-field"
                        maxLength={160}
                        placeholder="Alt text (accessibility)"
                        aria-label={`Slide ${idx + 1} alt text`}
                        value={slide.alt || ''}
                        onChange={(e) =>
                          onChangeImages((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, alt: e.target.value } : s))
                          )
                        }
                      />
                    </div>

                    <input
                      className="input-field"
                      maxLength={280}
                      placeholder="Optional slide description"
                      aria-label={`Slide ${idx + 1} description`}
                      value={slide.description || ''}
                      onChange={(e) =>
                        onChangeImages((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, description: e.target.value } : s))
                        )
                      }
                    />
                  </div>

                  <div className="sde-card__actions sde-slide-card__actions">
                    <label
                      className="sn-btn sn-btn--icon"
                      title="Replace image"
                      aria-label={`Replace slide ${idx + 1} image`}
                      style={{ cursor: 'pointer' }}
                    >
                      <Upload size={14} aria-hidden="true" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        hidden
                        disabled={replaceBusyIdx === idx}
                        onChange={(e) => handleReplaceUpload(idx, e)}
                      />
                    </label>
                    <Button
                      variant="icon"
                      title="Move up"
                      disabled={idx === 0}
                      icon={<ArrowUp size={14} />}
                      onClick={() => onChangeImages((prev) => moveItem(prev, idx, -1))}
                    />
                    <Button
                      variant="icon"
                      title="Move down"
                      disabled={idx === images.length - 1}
                      icon={<ArrowDown size={14} />}
                      onClick={() => onChangeImages((prev) => moveItem(prev, idx, 1))}
                    />
                    <Button
                      variant="icon"
                      className="sn-btn--icon-danger"
                      title="Remove slide"
                      icon={<Trash2 size={14} />}
                      onClick={() =>
                        onChangeImages((prev) =>
                          prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, displayOrder: i }))
                        )
                      }
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const PreviewGallerySlider = ({ images = [], fallbackTitle = '' }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [brokenUrls, setBrokenUrls] = useState([]);

  const visibleImages = images.filter((img) => img?.url && !brokenUrls.includes(img.url));
  if (visibleImages.length === 0) return null;

  const safeIndex = Math.min(activeIndex, visibleImages.length - 1);
  const isSlider = visibleImages.length > 1;
  const goPrev = () => setActiveIndex((prev) => (prev - 1 + visibleImages.length) % visibleImages.length);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % visibleImages.length);

  return (
    <div className="sdm-pv-slider" aria-label={`Image gallery, ${visibleImages.length} images`}>
      <div
        className="sdm-pv-slider__track"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {visibleImages.map((img, idx) => (
          <div key={`${img.url}-${idx}`} className="sdm-pv-slider__slide">
            <img
              src={img.url}
              alt={img.alt || fallbackTitle}
              className="sdm-pv-slider__img"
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
            className="sdm-pv-slider__nav sdm-pv-slider__nav--prev"
            aria-label="Previous image"
            onClick={goPrev}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="sdm-pv-slider__nav sdm-pv-slider__nav--next"
            aria-label="Next image"
            onClick={goNext}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <div className="sdm-pv-slider__dots" role="tablist" aria-label="Gallery slides">
            {visibleImages.map((_, idx) => (
              <button
                key={`dot-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeIndex}
                aria-label={`View image ${idx + 1} of ${visibleImages.length}`}
                className={`sdm-pv-slider__dot${idx === safeIndex ? ' is-active' : ''}`}
                onClick={() => setActiveIndex(idx)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const PreviewVariantCard = ({ variant, onPreviewAdd }) => {
  const [failedUrls, setFailedUrls] = useState([]);
  const candidates = [variant?.secondaryImage, variant?.image]
    .map((u) => String(u || '').trim())
    .filter((u) => u && !failedUrls.includes(u));
  const imgSrc = candidates[0] || '';
  const unavailable = variant?.isAvailable === false || variant?.price === null || variant?.price === undefined;
  const hasRating = Number(variant?.numReviews) > 0 && Number(variant?.rating) > 0;

  return (
    <article className="sdm-pv-variant-card">
      {imgSrc && (
        <div className="sdm-pv-variant-card__media">
          <img
            src={imgSrc}
            alt={variant.title}
            className="sdm-pv-variant-card__img"
            onError={() =>
              setFailedUrls((prev) => (prev.includes(imgSrc) ? prev : [...prev, imgSrc]))
            }
          />
        </div>
      )}
      <div className="sdm-pv-variant-card__body">
        <h4 className="sdm-pv-variant-card__title">{variant.title}</h4>
        <div className="sdm-pv-variant-card__meta-row">
          <p className="sdm-pv-variant-card__price">
            {!unavailable ? formatMoney(variant.price, variant.currency || 'INR') : 'Unavailable'}
          </p>
          {hasRating && (
            <span className="sdm-pv-variant-card__rating">
              <Star size={11} fill="#111111" color="#111111" aria-hidden="true" />
              {Number(variant.rating).toFixed(1)}
            </span>
          )}
        </div>
        <div className="sdm-pv-variant-card__action">
          <button
            type="button"
            className={`sdm-pv-add-btn${unavailable ? ' is-disabled' : ''}`}
            disabled={unavailable}
            onClick={onPreviewAdd}
          >
            {unavailable ? 'Unavailable' : 'Add'}
          </button>
        </div>
      </div>
    </article>
  );
};

const CustomerModalPreview = ({
  serviceGroup,
  item,
  draft,
  reviews,
  onOpenGallery,
}) => {
  const [openFaqKey, setOpenFaqKey] = useState(null);
  const [brokenThumbs, setBrokenThumbs] = useState([]);
  const [brokenTechUrls, setBrokenTechUrls] = useState([]);
  const [previewNotice, setPreviewNotice] = useState('');

  if (!item) {
    return (
      <div className="sdm-pv-empty">
        <p>Preview unavailable until a valid service item loads.</p>
      </div>
    );
  }

  const gallery = buildDraftGallery(draft.galleryImages, item);
  const validGallery = gallery.filter((img) => img?.url && !brokenThumbs.includes(img.url));
  const fallbackThumbs = [item.secondaryImage, item.image]
    .map((u) => String(u || '').trim())
    .filter((u) => u && !brokenThumbs.includes(u));
  const compactThumbUrl = validGallery[0]?.url || fallbackThumbs[0] || '';

  const variants = Array.isArray(item.variants) ? item.variants : [];
  const hasVariants = variants.length > 0;
  const inclusions = Array.isArray(item.inclusions) ? item.inclusions : [];
  const exclusions = Array.isArray(item.exclusions) ? item.exclusions : [];
  const isConsultation = Boolean(item.isConsultation || serviceGroup?.isConsultation);
  const feeCovers = String(
    item.consultationFeeCovers || serviceGroup?.consultationFeeCovers || ''
  ).trim();

  const publishedReviews = (Array.isArray(reviews) ? reviews : []).filter(
    (r) => r.moderationStatus !== 'hidden' && r.moderationStatus !== 'pending'
  );
  const reviewCount = publishedReviews.length;
  const averageRating =
    reviewCount > 0
      ? Math.round(
          (publishedReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / reviewCount) * 10
        ) / 10
      : null;
  const hasRating = reviewCount > 0 && averageRating > 0;

  const displayPrice =
    item.isHourlyOnly && item.hourlyOffering
      ? `${formatMoney(item.hourlyOffering.hourlyRate, item.currency || 'INR')}/hr`
      : hasVariants
        ? item.startingPrice !== null && item.startingPrice !== undefined
          ? `Starts at ${formatMoney(item.startingPrice, item.currency || 'INR')}`
          : 'See options'
        : item.price !== null && item.price !== undefined
          ? isConsultation && Number(item.price) === 0
            ? 'Free'
            : formatMoney(item.price, item.currency || 'INR')
          : 'Price on request';

  const descriptionText = String(draft.displayDescription || '').trim() || item.description || '';
  const descriptionBullets = toBulletPoints(descriptionText);

  const orderedSections = [
    { key: 'howItWorks', order: Number(draft.howItWorks?.displayOrder ?? 1), cfg: draft.howItWorks },
    { key: 'topTechnicians', order: Number(draft.topTechnicians?.displayOrder ?? 2), cfg: draft.topTechnicians },
    { key: 'ourPromises', order: Number(draft.ourPromises?.displayOrder ?? 3), cfg: draft.ourPromises },
    { key: 'faqs', order: Number(draft.faqs?.displayOrder ?? 4), cfg: draft.faqs },
    { key: 'reviews', order: Number(draft.reviews?.displayOrder ?? 5), cfg: draft.reviews },
  ]
    .filter((s) => s.cfg?.visible !== false)
    .sort((a, b) => a.order - b.order);

  const notifyPreviewOnly = () => {
    setPreviewNotice('Preview only — booking and cart actions are disabled.');
  };

  const coverSlides =
    draft.coverBanner?.enabled && Array.isArray(draft.coverBanner?.images)
      ? draft.coverBanner.images.filter((s) => String(s?.url || '').trim())
      : [];
  const hasCoverBanner = coverSlides.length > 0;
  const showDirectAdd = !hasVariants && (item.isAvailable !== false || (item.isHourlyOnly && item.hourlyOffering));

  return (
    <div className="sdm-pv-modal" aria-label="Live customer modal preview">
      {hasCoverBanner ? (
        <div className="sdm-pv-cover-header">
          <div className="sdm-pv-cover-header__banner-wrap">
            <PreviewBannerCarousel
              images={coverSlides}
              fallbackTitle={item.title}
              ariaLabel={`${item.title} cover banner`}
            />
            <span className="sdm-pv-cover-close-dummy" aria-hidden="true">
              <X size={16} />
            </span>
          </div>

          <div className="sdm-pv-cover-info">
            <div className="sdm-pv-cover-info__text">
              <p className="sdm-pv-hero__eyebrow">
                {isConsultation ? 'Book a consultation' : serviceGroup?.title || 'Service'}
              </p>
              <h3 className="sdm-pv-hero__title">{item.title}</h3>
              <div className="sdm-pv-price-row">
                <strong className="sdm-pv-price">{displayPrice}</strong>
                {item.duration && (
                  <span className="sdm-pv-meta-chip">
                    <Clock size={13} aria-hidden="true" /> {item.duration}
                  </span>
                )}
                {hasRating && (
                  <span className="sdm-pv-meta-chip sdm-pv-meta-chip--strong">
                    <Star size={13} fill="currentColor" aria-hidden="true" />
                    {averageRating.toFixed(1)} ({reviewCount})
                  </span>
                )}
              </div>
              {descriptionBullets.length > 0 && (
                <p className="sdm-pv-hero__summary">{descriptionBullets[0]}</p>
              )}
            </div>

            {showDirectAdd && (
              <button type="button" className="sdm-pv-btn-primary" onClick={notifyPreviewOnly}>
                {item.isHourlyOnly ? 'Select hourly' : 'Add'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="sdm-pv-head">
          <div className="sdm-pv-hero">
            <div className="sdm-pv-hero__info">
              <p className="sdm-pv-hero__eyebrow">
                {isConsultation ? 'Book a consultation' : serviceGroup?.title || 'Service'}
              </p>
              <h3 className="sdm-pv-hero__title">{item.title}</h3>
              <div className="sdm-pv-price-row">
                <strong className="sdm-pv-price">{displayPrice}</strong>
                {item.duration && (
                  <span className="sdm-pv-meta-chip">
                    <Clock size={13} aria-hidden="true" /> {item.duration}
                  </span>
                )}
                {hasRating && (
                  <span className="sdm-pv-meta-chip sdm-pv-meta-chip--strong">
                    <Star size={13} fill="currentColor" aria-hidden="true" />
                    {averageRating.toFixed(1)} ({reviewCount})
                  </span>
                )}
              </div>
              {descriptionBullets.length > 0 && (
                <p className="sdm-pv-hero__summary">{descriptionBullets[0]}</p>
              )}
            </div>

            {compactThumbUrl && (
              <button
                type="button"
                className="sdm-pv-hero__thumb-btn"
                aria-label={
                  validGallery.length > 1
                    ? `Open gallery (${validGallery.length} photos)`
                    : `View photo for ${item.title}`
                }
                onClick={() => {
                  if (validGallery.length > 0) onOpenGallery(validGallery);
                }}
              >
                <img
                  src={compactThumbUrl}
                  alt={item.title}
                  className="sdm-pv-hero__thumb"
                  onError={() =>
                    setBrokenThumbs((prev) =>
                      prev.includes(compactThumbUrl) ? prev : [...prev, compactThumbUrl]
                    )
                  }
                />
                {validGallery.length > 1 && (
                  <span className="sdm-pv-hero__badge" aria-hidden="true">
                    <Images size={11} /> {validGallery.length}
                  </span>
                )}
              </button>
            )}
          </div>

          <span className="sdm-pv-close-dummy" aria-hidden="true">
            <X size={18} />
          </span>
        </div>
      )}

      <div className="sdm-pv-body">
        {previewNotice && (
          <p className="sdm-pv-inline-note" role="status">
            {previewNotice}
          </p>
        )}

        {hasVariants && (
          <section className="sdm-pv-section" aria-label="Available options">
            <h4 className="sdm-pv-section__title">Available options</h4>
            <div className="sdm-pv-variant-strip">
              {variants.map((variant, idx) => (
                <PreviewVariantCard
                  key={variant.variantId || idx}
                  variant={variant}
                  onPreviewAdd={notifyPreviewOnly}
                />
              ))}
            </div>
          </section>
        )}

        {isConsultation && (
          <p className="sdm-pv-note-text">
            The professional will assess your requirement and explain any additional work and quote before it begins.
          </p>
        )}

        {isConsultation && feeCovers && (
          <p className="sdm-pv-note-text">
            <strong>Fee covers:</strong> {feeCovers}
          </p>
        )}

        {descriptionBullets.length > 1 && (
          <ul className="sdm-pv-bullets">
            {descriptionBullets.slice(1).map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        )}

        {inclusions.length > 0 && (
          <section className="sdm-pv-section">
            <h4 className="sdm-pv-section__title">What is included</h4>
            <ul className="sdm-pv-detail-list">
              {inclusions.map((inc, idx) => (
                <li key={idx}>
                  <CheckCircle size={15} color="#166534" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>{inc}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {exclusions.length > 0 && (
          <section className="sdm-pv-section">
            <h4 className="sdm-pv-section__title">What is excluded</h4>
            <ul className="sdm-pv-detail-list">
              {exclusions.map((exc, idx) => (
                <li key={idx}>
                  <Ban size={15} color="#666970" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <span>{exc}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {orderedSections.map((section) => {
          if (section.key === 'howItWorks') {
            const steps = (section.cfg.steps || []).filter(
              (st) => String(st?.title || '').trim() || String(st?.description || '').trim()
            );
            const processImages =
              section.cfg.imagesEnabled !== false && Array.isArray(section.cfg.images)
                ? section.cfg.images.filter((s) => String(s?.url || '').trim())
                : [];
            if (steps.length === 0 && processImages.length === 0) return null;
            return (
              <section key={section.key} className="sdm-pv-section">
                <h4 className="sdm-pv-section__title">{section.cfg.title || 'Our process'}</h4>
                {steps.length > 0 && (
                  <ol className="sdm-pv-steps">
                    {steps.map((step, idx) => (
                      <li key={step._id || idx} className="sdm-pv-step">
                        <span className="sdm-pv-step__num" aria-hidden="true">{idx + 1}</span>
                        <div className="sdm-pv-step__content">
                          <strong className="sdm-pv-step__title">{step.title || `Step ${idx + 1}`}</strong>
                          {step.description && <p className="sdm-pv-step__desc">{step.description}</p>}
                          {String(step.image || '').trim() && (
                            <img src={step.image} alt={step.title || `Step ${idx + 1}`} className="sdm-pv-step__img" />
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                {processImages.length > 0 && (
                  <PreviewBannerCarousel
                    images={processImages}
                    fallbackTitle={section.cfg.title || 'Working process'}
                    className="sdm-pv-banner--process"
                    ariaLabel={`${section.cfg.title || 'Working process'} gallery`}
                  />
                )}
              </section>
            );
          }

          if (section.key === 'topTechnicians') {
            const techImg = String(section.cfg.image || '').trim();
            if (!techImg || brokenTechUrls.includes(techImg)) return null;
            return (
              <section key={section.key} className="sdm-pv-section">
                {section.cfg.title && <h4 className="sdm-pv-section__title">{section.cfg.title}</h4>}
                <div className="sdm-pv-tech-banner">
                  <img
                    src={techImg}
                    alt={section.cfg.title || 'Top technicians'}
                    className="sdm-pv-tech-banner__img"
                    onError={() =>
                      setBrokenTechUrls((prev) => (prev.includes(techImg) ? prev : [...prev, techImg]))
                    }
                  />
                </div>
              </section>
            );
          }

          if (section.key === 'ourPromises') {
            const items = (section.cfg.items || []).filter(
              (it) => String(it?.title || '').trim() || String(it?.description || '').trim()
            );
            if (items.length === 0) return null;
            return (
              <section key={section.key} className="sdm-pv-section">
                <h4 className="sdm-pv-section__title">{section.cfg.title || 'Our promises'}</h4>
                {String(section.cfg.image || '').trim() && (
                  <img src={section.cfg.image} alt={section.cfg.title || 'Our promises'} className="sdm-pv-section__img" />
                )}
                <ul className="sdm-pv-promises">
                  {items.map((promise, idx) => {
                    const IconComp = PROMISE_ICONS[promise.icon] || ShieldCheck;
                    return (
                      <li key={promise._id || idx} className="sdm-pv-promise">
                        {String(promise.image || '').trim() ? (
                          <img src={promise.image} alt="" className="sdm-pv-promise__img" />
                        ) : (
                          <span className="sdm-pv-promise__icon" aria-hidden="true">
                            <IconComp size={16} strokeWidth={1.9} />
                          </span>
                        )}
                        <div>
                          <strong className="sdm-pv-promise__title">{promise.title || 'Promise'}</strong>
                          {promise.description && <p className="sdm-pv-promise__desc">{promise.description}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          }

          if (section.key === 'faqs') {
            const items = (section.cfg.items || []).filter(
              (fq) => String(fq?.question || '').trim() && String(fq?.answer || '').trim()
            );
            if (items.length === 0) return null;
            return (
              <section key={section.key} className="sdm-pv-section">
                <h4 className="sdm-pv-section__title">{section.cfg.title || 'Frequently asked questions'}</h4>
                {String(section.cfg.image || '').trim() && (
                  <img src={section.cfg.image} alt={section.cfg.title || 'FAQs'} className="sdm-pv-section__img" />
                )}
                <div className="sdm-pv-faq">
                  {items.map((faq, idx) => {
                    const key = faq._id || `faq-${idx}`;
                    const isOpen = openFaqKey === key;
                    return (
                      <div key={key} className="sdm-pv-faq__item">
                        <button
                          type="button"
                          className="sdm-pv-faq__trigger"
                          aria-expanded={isOpen}
                          onClick={() => setOpenFaqKey((prev) => (prev === key ? null : key))}
                        >
                          <span>{faq.question}</span>
                          {isOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                        </button>
                        {isOpen && (
                          <div className="sdm-pv-faq__panel">
                            <p>{faq.answer}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }

          if (section.key === 'reviews' && publishedReviews.length > 0) {
            return (
              <section key={section.key} className="sdm-pv-section">
                <div className="sdm-pv-reviews-head">
                  <h4 className="sdm-pv-section__title">{section.cfg.title || 'Customer reviews'}</h4>
                  {hasRating && (
                    <span className="sdm-pv-meta-chip sdm-pv-meta-chip--strong">
                      <Star size={13} fill="currentColor" aria-hidden="true" />
                      {averageRating.toFixed(1)} · {reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}
                    </span>
                  )}
                </div>
                <div className="sdm-pv-reviews">
                  {publishedReviews.map((rev) => (
                    <article key={rev._id} className="sdm-pv-review">
                      <div className="sdm-pv-review__head">
                        <strong className="sdm-pv-review__name">{rev.reviewerName}</strong>
                        <span className="sdm-pv-review__rating">
                          <Star size={12} fill="currentColor" aria-hidden="true" /> {rev.rating}
                        </span>
                      </div>
                      <p className="sdm-pv-review__text">{rev.comment}</p>
                      {rev.createdAt && (
                        <span className="sdm-pv-review__date">{formatDateOnly(rev.createdAt)}</span>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            );
          }

          return null;
        })}
      </div>

      <div className="sdm-pv-foot">
        <button type="button" className="sdm-pv-btn-outline" onClick={notifyPreviewOnly}>
          {hasVariants ? 'Done' : 'Close'}
        </button>
        {showDirectAdd && !hasCoverBanner && (
          <button type="button" className="sdm-pv-btn-primary" onClick={notifyPreviewOnly}>
            {item.isHourlyOnly ? 'Select hourly' : 'Add to cart'}
          </button>
        )}
      </div>
    </div>
  );
};

const ServiceDetailsEditor = ({
  serviceId,
  subServiceId = '',
  onBack,
  onEditServiceVariants,
  onUpload,
}) => {
  const titleId = useId();
  const closeBtnRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileTab, setMobileTab] = useState('edit'); // 'edit' | 'preview'
  const [lightboxImages, setLightboxImages] = useState(null);

  const [meta, setMeta] = useState({ serviceGroup: null, item: null });
  const [form, setForm] = useState(emptyDetails);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(emptyDetails()));
  const [hasCustomDetails, setHasCustomDetails] = useState(false);
  const [reviews, setReviews] = useState([]);
  const [modBusyId, setModBusyId] = useState('');

  const hasValidTarget = Boolean(serviceId && subServiceId);
  const endpoint = hasValidTarget
    ? `/api/admin/catalog/services/${encodeURIComponent(serviceId)}/items/${encodeURIComponent(subServiceId)}/details`
    : '';

  const isDirty = useMemo(
    () => Boolean(meta.item) && JSON.stringify(form) !== savedSnapshot,
    [meta.item, form, savedSnapshot]
  );

  const requestClose = useCallback(
    async (afterClose) => {
      if (isDirty) {
        const ok = await confirmAction({
          title: 'Discard unsaved changes?',
          message: 'Your edits to this service item details popup have not been saved yet.',
          confirmLabel: 'Discard changes',
          tone: 'danger',
        });
        if (!ok) return;
      }
      if (typeof afterClose === 'function') afterClose();
      else onBack?.();
    },
    [isDirty, onBack]
  );

  const loadDetails = useCallback(async () => {
    if (!hasValidTarget) {
      setLoading(false);
      setMeta({ serviceGroup: null, item: null });
      setError('Invalid service or sub-service reference. Open Manage Details from Edit Service.');
      return;
    }
    setLoading(true);
    setError('');
    setMeta({ serviceGroup: null, item: null });
    try {
      const { data } = await api.get(endpoint);
      if (!data?.item) {
        setError('Service item could not be resolved.');
        return;
      }
      setMeta({ serviceGroup: data.serviceGroup || null, item: data.item });
      const normalized = normalizeDetails(data.details || {});
      setForm(normalized);
      setSavedSnapshot(JSON.stringify(normalized));
      setHasCustomDetails(Boolean(data.hasCustomDetails));
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Unable to load service item details.'));
    } finally {
      setLoading(false);
    }
  }, [endpoint, hasValidTarget]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (lightboxImages) {
          e.preventDefault();
          setLightboxImages(null);
          return;
        }
        // Let nested confirm dialog handle Escape when open
        if (document.querySelector('.sn-dlg-backdrop')) return;
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxImages, requestClose]);

  const handleSave = async () => {
    if (!hasValidTarget || !meta.item || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(endpoint, form);
      setHasCustomDetails(true);
      const saved = normalizeDetails(data.details || form);
      setForm(saved);
      setSavedSnapshot(JSON.stringify(saved));
      setNotice('Service details saved and published.');
      showToast({ message: 'Service details saved.', tone: 'success' });
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not save service details.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!hasValidTarget || !meta.item) return;
    const ok = await confirmAction({
      title: 'Reset custom service details?',
      message:
        'This clears custom gallery images, steps, promises, and FAQs for this item only. Existing service, variants, reviews, and bookings are preserved.',
      confirmLabel: 'Reset details',
      tone: 'danger',
    });
    if (!ok) return;
    setResetting(true);
    setError('');
    try {
      await api.delete(endpoint);
      const defaults = emptyDetails();
      setForm(defaults);
      setSavedSnapshot(JSON.stringify(defaults));
      setHasCustomDetails(false);
      setNotice('Custom details reset to default item information.');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not reset service details.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setResetting(false);
    }
  };

  const handleGalleryUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    e.target.value = '';
    setError('');
    const remaining = Math.max(0, 12 - form.galleryImages.length);
    const batch = files.slice(0, remaining);
    for (const file of batch) {
      try {
        const url = await onUpload(file);
        if (!url) continue;
        setForm((prev) => ({
          ...prev,
          galleryImages: [
            ...prev.galleryImages,
            {
              url,
              alt: meta.item?.title || '',
              isCover: prev.galleryImages.length === 0,
              displayOrder: prev.galleryImages.length,
            },
          ],
        }));
      } catch (err) {
        const msg = formatAdminApiError(err, 'Image upload failed.');
        setError(msg);
        showToast({ message: msg, tone: 'error' });
      }
    }
  };

  const setCoverImage = (idx) => {
    setForm((prev) => ({
      ...prev,
      galleryImages: prev.galleryImages.map((g, i) => ({ ...g, isCover: i === idx })),
    }));
  };

  const handleModerateReview = async (rev) => {
    const nextStatus = rev.moderationStatus === 'hidden' ? 'published' : 'hidden';
    setModBusyId(rev._id);
    setError('');
    try {
      await api.patch(`/api/admin/reviews/${rev._id}/moderation`, {
        moderationStatus: nextStatus,
      });
      setReviews((prev) =>
        prev.map((r) => (r._id === rev._id ? { ...r, moderationStatus: nextStatus } : r))
      );
      setNotice(nextStatus === 'hidden' ? 'Review hidden from customers.' : 'Review published.');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Unable to update review visibility.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setModBusyId('');
    }
  };

  const variants = Array.isArray(meta.item?.variants) ? meta.item.variants : [];
  const canSave = hasValidTarget && Boolean(meta.item) && !loading && !saving && !resetting;

  return (
    <>
      <div
        className="sde-modal-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div className="sde-modal">
          {/* Header */}
          <header className="sde-modal__head">
            <div className="sde-modal__head-info">
              <div className="sde-modal__title-row">
                <h2 id={titleId} className="sde-modal__title">
                  {meta.item?.title ? `Manage Details · ${meta.item.title}` : 'Manage Service Details'}
                </h2>
                {isDirty && <StatusBadge status="pending" label="Unsaved changes" />}
              </div>
              <p className="sde-modal__subtitle">
                {meta.serviceGroup?.categoryName || 'Category'} · {meta.serviceGroup?.title || 'Service'}
                {meta.serviceGroup?.isConsultation ? ' · Consultation' : ''}
                {meta.item?.isActive === false ? ' · Inactive item' : ''}
                {meta.item
                  ? hasCustomDetails
                    ? ' · Custom details active'
                    : ' · Using default item info'
                  : ''}
              </p>
            </div>

            <div className="sde-modal__head-actions">
              {hasCustomDetails && meta.item && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={resetting}
                  icon={<RotateCcw size={14} />}
                  onClick={handleReset}
                >
                  Reset
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => requestClose()}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saving}
                disabled={!canSave}
                icon={<Save size={14} />}
                onClick={handleSave}
              >
                Save details
              </Button>
              <button
                ref={closeBtnRef}
                type="button"
                className="sn-btn sn-btn--icon"
                title="Close"
                aria-label="Close Manage Service Details"
                onClick={() => requestClose()}
              >
                <X size={18} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Narrow-screen Edit / Preview switcher */}
          <div className="sde-modal__mobile-tabs" role="tablist" aria-label="Editor view">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'edit'}
              className={`sde-modal__mobile-tab${mobileTab === 'edit' ? ' is-active' : ''}`}
              onClick={() => setMobileTab('edit')}
            >
              Edit
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'preview'}
              className={`sde-modal__mobile-tab${mobileTab === 'preview' ? ' is-active' : ''}`}
              onClick={() => setMobileTab('preview')}
            >
              Live Preview
            </button>
          </div>

          {/* Two-column body */}
          <div className={`sde-modal__body is-tab-${mobileTab}`}>
            {/* LEFT: Live customer-facing preview */}
            <aside className="sde-modal__preview-pane" aria-label="Live customer preview">
              <div className="sde-modal__pane-label">
                <span>Live customer preview</span>
                <span className="sde-modal__pane-hint">Updates as you edit</span>
              </div>

              {loading ? (
                <LoadingBoundary loading label="Loading preview" className="sdm-pv-modal sdm-pv-modal--loading">
                  <SkeletonMedia loading width="100%" height={96} radius={12} />
                  <SkeletonText loading width="48%" height={18} />
                  <SkeletonText loading lines={3} width="92%" lastLineWidth="58%" height={13} gap={8} />
                </LoadingBoundary>
              ) : (
                <CustomerModalPreview
                  serviceGroup={meta.serviceGroup}
                  item={meta.item}
                  draft={form}
                  reviews={reviews}
                  onOpenGallery={(imgs) => setLightboxImages(imgs)}
                />
              )}
            </aside>

            {/* RIGHT: Editable fields */}
            <div className="sde-modal__editor-pane">
              {error && (
                <ErrorBanner
                  message={error}
                  onRetry={hasValidTarget ? loadDetails : undefined}
                />
              )}
              {notice && (
                <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />
              )}

              {loading ? (
                <LoadingBoundary loading label="Loading service item details" className="cat-editor__section">
                  <SkeletonMedia loading width="100%" height={140} radius={12} />
                  <SkeletonText loading width="42%" height={18} />
                  <SkeletonText loading lines={3} width="88%" lastLineWidth="52%" height={13} gap={10} />
                </LoadingBoundary>
              ) : !meta.item ? (
                <div className="sub-empty">
                  Unable to edit details because the selected service item could not be resolved. Close this popup and select a persisted item inside Edit Service.
                </div>
              ) : (
                <div className="sde-editor-stack">
                  {/* 0. Top Cover Banner (independent landscape carousel) */}
                  <section className="sde-editor-section">
                    <BannerSlidesEditor
                      idPrefix="cover-banner"
                      title="Cover Banner"
                      description="Wide landscape carousel displayed at the top above item details. Turn off or leave empty to keep the compact thumbnail header."
                      enabled={Boolean(form.coverBanner?.enabled)}
                      onToggleEnabled={(checked) =>
                        setForm((p) => ({
                          ...p,
                          coverBanner: { ...p.coverBanner, enabled: checked },
                        }))
                      }
                      images={Array.isArray(form.coverBanner?.images) ? form.coverBanner.images : []}
                      onChangeImages={(updater) =>
                        setForm((p) => {
                          const prevImgs = Array.isArray(p.coverBanner?.images) ? p.coverBanner.images : [];
                          const nextImgs = typeof updater === 'function' ? updater(prevImgs) : updater;
                          return {
                            ...p,
                            coverBanner: { ...p.coverBanner, images: nextImgs },
                          };
                        })
                      }
                      maxImages={MAX_COVER_SLIDES}
                      onUpload={onUpload}
                      onError={setError}
                      defaultAlt={meta.item?.title || ''}
                    />
                  </section>

                  {/* 1. Compact fallback Gallery */}
                  <section className="sde-editor-section">
                    <div className="sub-section-head">
                      <div>
                        <h3 className="cat-editor__section-title">
                          Compact fallback gallery ({form.galleryImages.length}/12)
                        </h3>
                        <p className="cat-editor__section-desc">
                          Used for the compact thumbnail header and lightbox when Cover Banner is disabled or empty.
                        </p>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <label className="sn-btn sn-btn--secondary sn-btn--sm" style={{ cursor: 'pointer' }}>
                          <ImagePlus size={14} aria-hidden="true" />
                          <span>Upload</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            hidden
                            disabled={form.galleryImages.length >= 12}
                            onChange={handleGalleryUpload}
                          />
                        </label>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={form.galleryImages.length >= 12}
                          icon={<Plus size={14} />}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              galleryImages: [
                                ...prev.galleryImages,
                                {
                                  url: '',
                                  alt: meta.item?.title || '',
                                  isCover: prev.galleryImages.length === 0,
                                  displayOrder: prev.galleryImages.length,
                                },
                              ],
                            }))
                          }
                        >
                          Add URL
                        </Button>
                      </div>
                    </div>

                    {form.galleryImages.length === 0 ? (
                      <div className="sub-empty">
                        No custom gallery images added yet. Falling back to the item’s catalog image.
                      </div>
                    ) : (
                      <div className="sde-list">
                        {form.galleryImages.map((img, idx) => (
                          <div key={img._id || `gal-${idx}`} className="sde-card">
                            <div className="sde-card__row">
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <CatalogMediaField
                                  fieldId={`gal-url-${idx}`}
                                  label={img.isCover ? `Image #${idx + 1} (Cover)` : `Image #${idx + 1}`}
                                  value={img.url}
                                  onChange={(url) =>
                                    setForm((prev) => ({
                                      ...prev,
                                      galleryImages: prev.galleryImages.map((g, i) =>
                                        i === idx ? { ...g, url } : g
                                      ),
                                    }))
                                  }
                                  onUpload={onUpload}
                                  onError={setError}
                                />
                                <input
                                  className="input-field"
                                  style={{ marginTop: 8 }}
                                  placeholder="Alt text (optional)"
                                  value={img.alt || ''}
                                  onChange={(e) =>
                                    setForm((prev) => ({
                                      ...prev,
                                      galleryImages: prev.galleryImages.map((g, i) =>
                                        i === idx ? { ...g, alt: e.target.value } : g
                                      ),
                                    }))
                                  }
                                />
                              </div>
                              <div className="sde-card__actions">
                                <Button
                                  size="sm"
                                  variant={img.isCover ? 'primary' : 'secondary'}
                                  icon={<Star size={13} />}
                                  onClick={() => setCoverImage(idx)}
                                >
                                  {img.isCover ? 'Cover' : 'Set cover'}
                                </Button>
                                <Button
                                  variant="icon"
                                  title="Move up"
                                  disabled={idx === 0}
                                  icon={<ArrowUp size={14} />}
                                  onClick={() =>
                                    setForm((p) => ({
                                      ...p,
                                      galleryImages: moveItem(p.galleryImages, idx, -1),
                                    }))
                                  }
                                />
                                <Button
                                  variant="icon"
                                  title="Move down"
                                  disabled={idx === form.galleryImages.length - 1}
                                  icon={<ArrowDown size={14} />}
                                  onClick={() =>
                                    setForm((p) => ({
                                      ...p,
                                      galleryImages: moveItem(p.galleryImages, idx, 1),
                                    }))
                                  }
                                />
                                <Button
                                  variant="icon"
                                  className="sn-btn--icon-danger"
                                  title="Remove image"
                                  icon={<Trash2 size={14} />}
                                  onClick={() =>
                                    setForm((p) => ({
                                      ...p,
                                      galleryImages: p.galleryImages.filter((_, i) => i !== idx),
                                    }))
                                  }
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="form-field">
                      <label htmlFor="sde-display-desc" className="form-label">
                        Modal display description (optional override)
                      </label>
                      <textarea
                        id="sde-display-desc"
                        rows={3}
                        className="input-field catalog-textarea"
                        placeholder="Leave blank to reuse the item's saved catalog description."
                        value={form.displayDescription}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, displayDescription: e.target.value }))
                        }
                      />
                    </div>
                  </section>

                  {/* 2. Variants (read-only single source of truth) */}
                  <section className="sde-editor-section">
                    <div className="sub-section-head">
                      <div>
                        <h3 className="cat-editor__section-title">
                          Catalog variants ({variants.length})
                        </h3>
                        <p className="cat-editor__section-desc">
                          Loaded automatically from the catalog service editor (single source of truth).
                        </p>
                      </div>
                      {onEditServiceVariants && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => requestClose(onEditServiceVariants)}
                        >
                          Edit variants
                        </Button>
                      )}
                    </div>
                    {variants.length === 0 ? (
                      <div className="sub-empty">
                        No variants under this item. The modal shows its direct price and Add action.
                      </div>
                    ) : (
                      <div className="sde-variants-summary">
                        {variants.map((v) => (
                          <div key={v.variantId} className="sde-variant-pill">
                            <span>{v.title}</span>
                            <strong className="num">
                              {v.price !== null && v.price !== undefined
                                ? formatMoney(v.price, v.currency || 'INR')
                                : '—'}
                            </strong>
                            <StatusBadge
                              status={v.isAvailable !== false ? 'active' : 'hidden'}
                              label={v.isAvailable !== false ? 'Active' : 'Off'}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 3. Working Process */}
                  <section className="sde-editor-section">
                    <div className="sub-section-head">
                      <div className="sde-section-head-fields">
                        <input
                          className="input-field"
                          aria-label="Working Process section title"
                          value={form.howItWorks.title}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              howItWorks: { ...p.howItWorks, title: e.target.value },
                            }))
                          }
                        />
                        <input
                          type="number"
                          className="input-field num sde-order-input"
                          aria-label="Working Process display order"
                          value={form.howItWorks.displayOrder}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              howItWorks: { ...p.howItWorks, displayOrder: Number(e.target.value) },
                            }))
                          }
                        />
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={Boolean(form.howItWorks.visible)}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                howItWorks: { ...p.howItWorks, visible: e.target.checked },
                              }))
                            }
                          />
                          <span>Visible</span>
                        </label>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Plus size={14} />}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            howItWorks: {
                              ...p.howItWorks,
                              steps: [
                                ...p.howItWorks.steps,
                                {
                                  title: '',
                                  description: '',
                                  image: '',
                                  displayOrder: p.howItWorks.steps.length,
                                },
                              ],
                            },
                          }))
                        }
                      >
                        Add step
                      </Button>
                    </div>

                    {form.howItWorks.steps.map((st, idx) => (
                      <div key={st._id || `step-${idx}`} className="sde-card">
                        <div className="sde-card__row">
                          <div className="sde-card__fields">
                            <input
                              className="input-field"
                              placeholder={`Step ${idx + 1} title`}
                              value={st.title}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: p.howItWorks.steps.map((item, i) =>
                                      i === idx ? { ...item, title: e.target.value } : item
                                    ),
                                  },
                                }))
                              }
                            />
                            <textarea
                              rows={2}
                              className="input-field catalog-textarea"
                              placeholder="Step description"
                              value={st.description || ''}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: p.howItWorks.steps.map((item, i) =>
                                      i === idx ? { ...item, description: e.target.value } : item
                                    ),
                                  },
                                }))
                              }
                            />
                            <CatalogMediaField
                              fieldId={`sde-step-img-${idx}`}
                              label="Optional step image"
                              value={st.image || ''}
                              onChange={(image) =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: p.howItWorks.steps.map((item, i) =>
                                      i === idx ? { ...item, image } : item
                                    ),
                                  },
                                }))
                              }
                              onUpload={onUpload}
                              onError={setError}
                            />
                          </div>
                          <div className="sde-card__actions">
                            <Button
                              variant="icon"
                              title="Move up"
                              disabled={idx === 0}
                              icon={<ArrowUp size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: moveItem(p.howItWorks.steps, idx, -1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              title="Move down"
                              disabled={idx === form.howItWorks.steps.length - 1}
                              icon={<ArrowDown size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: moveItem(p.howItWorks.steps, idx, 1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              className="sn-btn--icon-danger"
                              title="Remove step"
                              icon={<Trash2 size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  howItWorks: {
                                    ...p.howItWorks,
                                    steps: p.howItWorks.steps.filter((_, i) => i !== idx),
                                  },
                                }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    ))}

                    <div style={{ marginTop: 6 }}>
                      <BannerSlidesEditor
                        idPrefix="process-banner"
                        title="How It Works Images"
                        description="Landscape gallery shown directly below the Working Process steps. Independent from the top Cover Banner."
                        enabled={form.howItWorks.imagesEnabled !== false}
                        onToggleEnabled={(checked) =>
                          setForm((p) => ({
                            ...p,
                            howItWorks: { ...p.howItWorks, imagesEnabled: checked },
                          }))
                        }
                        images={Array.isArray(form.howItWorks.images) ? form.howItWorks.images : []}
                        onChangeImages={(updater) =>
                          setForm((p) => {
                            const prevImgs = Array.isArray(p.howItWorks?.images) ? p.howItWorks.images : [];
                            const nextImgs = typeof updater === 'function' ? updater(prevImgs) : updater;
                            return {
                              ...p,
                              howItWorks: {
                                ...p.howItWorks,
                                images: nextImgs,
                                image: nextImgs[0]?.url || '',
                              },
                            };
                          })
                        }
                        maxImages={MAX_PROCESS_SLIDES}
                        onUpload={onUpload}
                        onError={setError}
                        defaultAlt={form.howItWorks.title || 'Working process'}
                      />
                    </div>
                  </section>

                  {/* 4. Top Technicians (single image only) */}
                  <section className="sde-editor-section">
                    <div className="sde-section-head-fields">
                      <input
                        className="input-field"
                        aria-label="Top Technicians section title"
                        value={form.topTechnicians.title}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            topTechnicians: { ...p.topTechnicians, title: e.target.value },
                          }))
                        }
                      />
                      <input
                        type="number"
                        className="input-field num sde-order-input"
                        aria-label="Top Technicians display order"
                        value={form.topTechnicians.displayOrder}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            topTechnicians: {
                              ...p.topTechnicians,
                              displayOrder: Number(e.target.value),
                            },
                          }))
                        }
                      />
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={Boolean(form.topTechnicians.visible)}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              topTechnicians: { ...p.topTechnicians, visible: e.target.checked },
                            }))
                          }
                        />
                        <span>Visible</span>
                      </label>
                    </div>
                    <p className="cat-editor__section-desc">
                      Single uncropped graphic shown without individual technician cards. Hidden when empty or turned off.
                    </p>
                    <CatalogMediaField
                      fieldId="sde-tech-img"
                      label="Top Technicians image"
                      value={form.topTechnicians.image}
                      onChange={(image) =>
                        setForm((p) => ({
                          ...p,
                          topTechnicians: {
                            ...p.topTechnicians,
                            image,
                            showEligibleProviders: false,
                          },
                        }))
                      }
                      onUpload={onUpload}
                      onError={setError}
                    />
                  </section>

                  {/* 5. Our Promises */}
                  <section className="sde-editor-section">
                    <div className="sub-section-head">
                      <div className="sde-section-head-fields">
                        <input
                          className="input-field"
                          aria-label="Our Promises section title"
                          value={form.ourPromises.title}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              ourPromises: { ...p.ourPromises, title: e.target.value },
                            }))
                          }
                        />
                        <input
                          type="number"
                          className="input-field num sde-order-input"
                          aria-label="Our Promises display order"
                          value={form.ourPromises.displayOrder}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              ourPromises: {
                                ...p.ourPromises,
                                displayOrder: Number(e.target.value),
                              },
                            }))
                          }
                        />
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={Boolean(form.ourPromises.visible)}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                ourPromises: { ...p.ourPromises, visible: e.target.checked },
                              }))
                            }
                          />
                          <span>Visible</span>
                        </label>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Plus size={14} />}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            ourPromises: {
                              ...p.ourPromises,
                              items: [
                                ...p.ourPromises.items,
                                {
                                  title: '',
                                  description: '',
                                  icon: 'shield',
                                  image: '',
                                  displayOrder: p.ourPromises.items.length,
                                },
                              ],
                            },
                          }))
                        }
                      >
                        Add promise
                      </Button>
                    </div>

                    {form.ourPromises.items.map((item, idx) => (
                      <div key={item._id || `pr-${idx}`} className="sde-card">
                        <div className="sde-card__row">
                          <div className="sde-card__fields">
                            <div className="form-grid-2">
                              <input
                                className="input-field"
                                placeholder="Promise title"
                                value={item.title}
                                onChange={(e) =>
                                  setForm((p) => ({
                                    ...p,
                                    ourPromises: {
                                      ...p.ourPromises,
                                      items: p.ourPromises.items.map((it, i) =>
                                        i === idx ? { ...it, title: e.target.value } : it
                                      ),
                                    },
                                  }))
                                }
                              />
                              <Dropdown
                                ariaLabel="Icon"
                                value={item.icon || 'shield'}
                                onChange={(val) =>
                                  setForm((p) => ({
                                    ...p,
                                    ourPromises: {
                                      ...p.ourPromises,
                                      items: p.ourPromises.items.map((it, i) =>
                                        i === idx ? { ...it, icon: val } : it
                                      ),
                                    },
                                  }))
                                }
                                options={ICON_OPTIONS}
                              />
                            </div>
                            <input
                              className="input-field"
                              placeholder="Short supporting line (optional)"
                              value={item.description || ''}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  ourPromises: {
                                    ...p.ourPromises,
                                    items: p.ourPromises.items.map((it, i) =>
                                      i === idx ? { ...it, description: e.target.value } : it
                                    ),
                                  },
                                }))
                              }
                            />
                            <CatalogMediaField
                              fieldId={`sde-pr-img-${idx}`}
                              label="Optional image/icon"
                              value={item.image || ''}
                              onChange={(image) =>
                                setForm((p) => ({
                                  ...p,
                                  ourPromises: {
                                    ...p.ourPromises,
                                    items: p.ourPromises.items.map((it, i) =>
                                      i === idx ? { ...it, image } : it
                                    ),
                                  },
                                }))
                              }
                              onUpload={onUpload}
                              onError={setError}
                            />
                          </div>
                          <div className="sde-card__actions">
                            <Button
                              variant="icon"
                              title="Move up"
                              disabled={idx === 0}
                              icon={<ArrowUp size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  ourPromises: {
                                    ...p.ourPromises,
                                    items: moveItem(p.ourPromises.items, idx, -1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              title="Move down"
                              disabled={idx === form.ourPromises.items.length - 1}
                              icon={<ArrowDown size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  ourPromises: {
                                    ...p.ourPromises,
                                    items: moveItem(p.ourPromises.items, idx, 1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              className="sn-btn--icon-danger"
                              title="Remove promise"
                              icon={<Trash2 size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  ourPromises: {
                                    ...p.ourPromises,
                                    items: p.ourPromises.items.filter((_, i) => i !== idx),
                                  },
                                }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </section>

                  {/* 6. FAQs */}
                  <section className="sde-editor-section">
                    <div className="sub-section-head">
                      <div className="sde-section-head-fields">
                        <input
                          className="input-field"
                          aria-label="FAQs section title"
                          value={form.faqs.title}
                          onChange={(e) =>
                            setForm((p) => ({ ...p, faqs: { ...p.faqs, title: e.target.value } }))
                          }
                        />
                        <input
                          type="number"
                          className="input-field num sde-order-input"
                          aria-label="FAQs display order"
                          value={form.faqs.displayOrder}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              faqs: { ...p.faqs, displayOrder: Number(e.target.value) },
                            }))
                          }
                        />
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            checked={Boolean(form.faqs.visible)}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                faqs: { ...p.faqs, visible: e.target.checked },
                              }))
                            }
                          />
                          <span>Visible</span>
                        </label>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Plus size={14} />}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            faqs: {
                              ...p.faqs,
                              items: [
                                ...p.faqs.items,
                                { question: '', answer: '', displayOrder: p.faqs.items.length },
                              ],
                            },
                          }))
                        }
                      >
                        Add FAQ
                      </Button>
                    </div>

                    {form.faqs.items.map((faq, idx) => (
                      <div key={faq._id || `faq-${idx}`} className="sde-card">
                        <div className="sde-card__row">
                          <div className="sde-card__fields">
                            <input
                              className="input-field"
                              placeholder="Question"
                              value={faq.question}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  faqs: {
                                    ...p.faqs,
                                    items: p.faqs.items.map((it, i) =>
                                      i === idx ? { ...it, question: e.target.value } : it
                                    ),
                                  },
                                }))
                              }
                            />
                            <textarea
                              rows={2}
                              className="input-field catalog-textarea"
                              placeholder="Answer"
                              value={faq.answer}
                              onChange={(e) =>
                                setForm((p) => ({
                                  ...p,
                                  faqs: {
                                    ...p.faqs,
                                    items: p.faqs.items.map((it, i) =>
                                      i === idx ? { ...it, answer: e.target.value } : it
                                    ),
                                  },
                                }))
                              }
                            />
                          </div>
                          <div className="sde-card__actions">
                            <Button
                              variant="icon"
                              title="Move up"
                              disabled={idx === 0}
                              icon={<ArrowUp size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  faqs: {
                                    ...p.faqs,
                                    items: moveItem(p.faqs.items, idx, -1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              title="Move down"
                              disabled={idx === form.faqs.items.length - 1}
                              icon={<ArrowDown size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  faqs: {
                                    ...p.faqs,
                                    items: moveItem(p.faqs.items, idx, 1),
                                  },
                                }))
                              }
                            />
                            <Button
                              variant="icon"
                              className="sn-btn--icon-danger"
                              title="Remove FAQ"
                              icon={<Trash2 size={14} />}
                              onClick={() =>
                                setForm((p) => ({
                                  ...p,
                                  faqs: {
                                    ...p.faqs,
                                    items: p.faqs.items.filter((_, i) => i !== idx),
                                  },
                                }))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </section>

                  {/* 7. Customer Reviews (moderation only) */}
                  <section className="sde-editor-section">
                    <div className="sde-section-head-fields">
                      <input
                        className="input-field"
                        aria-label="Customer Reviews section title"
                        value={form.reviews.title}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            reviews: { ...p.reviews, title: e.target.value },
                          }))
                        }
                      />
                      <input
                        type="number"
                        className="input-field num sde-order-input"
                        aria-label="Customer Reviews display order"
                        value={form.reviews.displayOrder}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            reviews: { ...p.reviews, displayOrder: Number(e.target.value) },
                          }))
                        }
                      />
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={Boolean(form.reviews.visible)}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              reviews: { ...p.reviews, visible: e.target.checked },
                            }))
                          }
                        />
                        <span>Visible</span>
                      </label>
                    </div>
                    <p className="cat-editor__section-desc">
                      Genuine verified customer reviews only. Toggle visibility to hide or publish.
                    </p>
                    {reviews.length === 0 ? (
                      <div className="sub-empty">No customer reviews submitted for this service yet.</div>
                    ) : (
                      <div className="sde-list">
                        {reviews.map((rev) => (
                          <div key={rev._id} className="sde-card">
                            <div className="sde-card__row">
                              <div className="sde-card__fields">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                  <strong>{rev.reviewerName}</strong>
                                  <span className="num">{rev.rating}/5</span>
                                  <StatusBadge
                                    status={rev.moderationStatus === 'hidden' ? 'hidden' : 'active'}
                                    label={rev.moderationStatus === 'hidden' ? 'Hidden' : 'Published'}
                                  />
                                </div>
                                <p className="cat-editor__section-desc" style={{ margin: 0 }}>
                                  {rev.comment}
                                </p>
                              </div>
                              <div className="sde-card__actions">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={modBusyId === rev._id}
                                  onClick={() => handleModerateReview(rev)}
                                >
                                  {rev.moderationStatus === 'hidden' ? 'Publish' : 'Hide'}
                                </Button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {lightboxImages && lightboxImages.length > 0 && (
        <div
          className="sdm-pv-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Photos for ${meta.item?.title || 'service item'}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxImages(null);
          }}
        >
          <div className="sdm-pv-lightbox__inner">
            <button
              type="button"
              className="sdm-pv-lightbox__close"
              aria-label="Close photo gallery"
              onClick={() => setLightboxImages(null)}
            >
              <X size={20} aria-hidden="true" />
            </button>
            <PreviewGallerySlider
              images={lightboxImages}
              fallbackTitle={meta.item?.title || ''}
            />
          </div>
        </div>
      )}
    </>
  );
};

export default ServiceDetailsEditor;
