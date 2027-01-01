import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Star, Heart, MapPin, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import useCartStore, { getLineKey } from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import {
  formatMoney,
  getServiceDisplayPrice,
  getSelectableOptions,
} from '../../utils/serviceOptions';
import { getCategoryPath, getServiceCategorySlug } from '../../utils/catalog';
import { buildItemImagePayload } from '../../utils/serviceImages';
import { openExternalUrl } from '../../utils/url';
import ServiceItemImage from '../ui/ServiceItemImage';
import AddButton from '../ui/AddButton';
import { SkeletonButton, SkeletonMedia, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const ServiceCard = ({
  service = null,
  variant = 'grid',
  isFavorite = false,
  onToggleFavorite,
  showAddButton = false,
  loading,
}) => {
  const navigate = useNavigate();
  const isLoading = useSkeleton(loading);
  const cartItems = useCartStore((s) => s.items);
  const cartLocked = useCartStore((s) => s.cartLocked);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);

  if (isLoading || !service) {
    if (variant === 'shelf') {
      return (
        <article className="sn-shelf-card sn-skel-card--loading" aria-hidden="true">
          <div className="sn-shelf-media">
            <SkeletonMedia loading width="100%" height="100%" radius={0} />
          </div>
          <div className="sn-shelf-copy">
            <SkeletonText loading width="82%" height={14} />
            <SkeletonText loading width="46%" height={12} style={{ marginTop: 6 }} />
            <SkeletonText loading width="36%" height={14} style={{ marginTop: 8 }} />
          </div>
        </article>
      );
    }

    return (
      <article className={`sn-srv-card sn-srv-card--${variant} sn-skel-card--loading`} aria-hidden="true">
        <div className="sn-srv-media-wrap">
          <SkeletonMedia loading className="sn-srv-media" width="100%" height="100%" radius={0} />
        </div>
        <div className="sn-srv-body">
          <div className="sn-srv-kicker">
            <SkeletonText loading width="38%" height={12} />
          </div>
          <SkeletonText loading width="88%" height={17} />
          <div className="sn-srv-meta">
            <SkeletonText loading width="52%" height={13} />
          </div>
          <div className="sn-srv-footer">
            <SkeletonText loading width="36%" height={18} />
            <SkeletonButton loading width={84} height={32} />
          </div>
        </div>
      </article>
    );
  }

  const isShop = service.businessType === 'shop';
  const { price, isStartingAt } = getServiceDisplayPrice(service);
  const currency = service.currency || 'INR';
  const hasRealReviews = Number(service.numReviews) > 0 && Number(service.rating) > 0;
  const options = getSelectableOptions(service);
  const hasVariants =
    options.length > 1 ||
    (Array.isArray(service.variants) && service.variants.length > 0) ||
    (Array.isArray(service.subServices) && service.subServices.length > 0);
  const primaryOption = options[0] || null;
  const lineKey = primaryOption ? getLineKey(service._id, primaryOption.variantId, primaryOption.subServiceId) : '';
  const cartEntry = !hasVariants && lineKey
    ? cartItems.find((i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey)
    : null;
  const qty = cartEntry?.quantity || 0;
  const optionsPath = getCategoryPath(getServiceCategorySlug(service), service._id);

  const handleAdd = () => {
    if (hasVariants || !primaryOption) {
      navigate(optionsPath);
      return;
    }
    const isGenericOption =
      !primaryOption.variantName ||
      primaryOption.variantName === 'Standard service' ||
      primaryOption.variantName === 'Standard service (per hr)';
    const leafName = isGenericOption ? service.title : primaryOption.variantName;
    const result = addItem({
      categoryId: service.categoryId?._id || service.categoryId || '',
      serviceGroupId: service._id,
      serviceId: service._id,
      serviceTitle: service.title,
      variantTitle: isGenericOption ? '' : primaryOption.variantName,
      leafName,
      ...buildItemImagePayload(service),
      category: service.category || '',
      providerId: service.provider?._id || service.provider || '',
      providerName: service.provider?.name || '',
      variantId: primaryOption.variantId,
      variantName: primaryOption.variantName,
      unitPrice: primaryOption.unitPrice,
      currency: primaryOption.currency,
      duration: primaryOption.duration,
      maxQuantity: primaryOption.maxQuantity,
      isAvailable: primaryOption.isAvailable !== false,
      quantity: 1,
    });

    if (result?.error === 'CART_LOCKED') {
      toast.error(result.message || CART_LOCKED_MESSAGE);
    } else if (result?.error === 'DIFFERENT_CATEGORY') {
      /* ReplaceCartModal opens automatically from useCartStore */
    } else if (result?.error === 'DIFFERENT_PROVIDER') {
      toast.error('Your cart has items from another provider. Finish or clear your cart first.');
    } else if (result?.error === 'MAX_QUANTITY') {
      toast.error(`Maximum ${result.maxQuantity} units allowed.`);
    } else if (result?.error === 'UNAVAILABLE') {
      toast.error('This service is currently unavailable.');
    }
  };

  if (variant === 'shelf') {
    const unavailable = !isShop && options.length > 0 && options.every((o) => o.isAvailable === false);
    return (
      <article className="sn-shelf-card">
        <ServiceItemImage
          item={service}
          alt={service.title}
          width="320"
          height="320"
          className="sn-shelf-img"
          render={(imgNode) => (
            <div className="sn-shelf-media">
              <Link to={optionsPath} aria-label={`View options for ${service.title}`} className="sn-shelf-link">
                {imgNode}
              </Link>
              {!isShop && (
                <div className="sn-shelf-add-slot">
                  <AddButton
                    overlay
                    size="sm"
                    quantity={qty}
                    max={primaryOption?.maxQuantity || 10}
                    hasVariants={hasVariants}
                    unavailable={unavailable || service.isActive === false}
                    disabled={!hasVariants && cartLocked}
                    itemLabel={service.title}
                    onAdd={handleAdd}
                    onIncrement={() => incrementItem(lineKey)}
                    onDecrement={() => decrementItem(lineKey)}
                  />
                </div>
              )}
            </div>
          )}
          renderEmpty={() => (
            <div className="sn-shelf-media sn-shelf-media--empty">
              {!isShop && (
                <div className="sn-shelf-add-slot">
                  <AddButton
                    overlay
                    size="sm"
                    quantity={qty}
                    max={primaryOption?.maxQuantity || 10}
                    hasVariants={hasVariants}
                    unavailable={unavailable || service.isActive === false}
                    disabled={!hasVariants && cartLocked}
                    itemLabel={service.title}
                    onAdd={handleAdd}
                    onIncrement={() => incrementItem(lineKey)}
                    onDecrement={() => decrementItem(lineKey)}
                  />
                </div>
              )}
            </div>
          )}
        />

        <Link to={optionsPath} className="sn-shelf-copy">
          <h3 className="sn-shelf-title">{service.title}</h3>
          {(hasRealReviews || service.duration) && (
            <div className="sn-shelf-meta">
              {hasRealReviews && (
                <span className="sn-rating-inline sn-shelf-rating">
                  <Star size={12} fill="currentColor" aria-hidden="true" />
                  {Number(service.rating).toFixed(2).replace(/\.00$/, '')}
                  <span className="sn-rating-count">({service.numReviews})</span>
                </span>
              )}
              {service.duration && (
                <span className="sn-shelf-duration">
                  {hasRealReviews ? '· ' : ''}
                  {service.duration}
                </span>
              )}
            </div>
          )}
          <div className="sn-shelf-price">
            {isStartingAt && <span className="sn-shelf-price-prefix">From </span>}
            {formatMoney(price, currency)}
            {service.priceType === 'hourly' && !hasVariants && (
              <span className="sn-srv-price-unit"> / hr</span>
            )}
          </div>
        </Link>
      </article>
    );
  }

  const variantCount = Array.isArray(service.variants) ? service.variants.length : 0;

  return (
    <article className={`sn-srv-card sn-srv-card--${variant}`}>
      <ServiceItemImage
        item={service}
        alt={service.title}
        width="360"
        height="225"
        className="sn-srv-media"
        render={(imgNode) => (
          <div className="sn-srv-media-wrap">
            <Link to={optionsPath} aria-label={`View options for ${service.title}`}>
              {imgNode}
            </Link>
            {variant === 'grid' && onToggleFavorite && (
              <button
                type="button"
                className="sn-srv-fav-btn"
                aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
                aria-pressed={isFavorite}
                onClick={(e) => {
                  e.preventDefault();
                  onToggleFavorite(service._id);
                }}
              >
                <Heart
                  size={16}
                  fill={isFavorite ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        )}
      />

      <div className="sn-srv-body">
        <div className="sn-srv-kicker">
          <span>{service.category}</span>
          {service.location?.city && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{service.location.city}</span>
            </>
          )}
        </div>

        <Link to={optionsPath} className="sn-srv-title">
          {service.title}
        </Link>

        <div className="sn-srv-meta">
          {hasRealReviews && (
            <span className="sn-rating-inline">
              <Star size={14} fill="#b45309" color="#b45309" aria-hidden="true" />
              {Number(service.rating).toFixed(1)}
              <span className="sn-rating-count">({service.numReviews})</span>
            </span>
          )}
          {service.duration && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={13} aria-hidden="true" />
              {service.duration}
            </span>
          )}
          {variantCount > 0 && (
            <span className="sn-rating-count">{variantCount} options</span>
          )}
        </div>

        <div className="sn-srv-footer">
          {isShop ? (
            <>
              <span className="sn-srv-price-label">
                {service.shopDetails?.isHomeService ? 'Home visit' : 'Local shop'}
              </span>
              <button
                type="button"
                className="sn-btn sn-btn--outline sn-btn--sm"
                onClick={() => {
                  const lat = service.geoCoordinates?.coordinates?.[1];
                  const lng = service.geoCoordinates?.coordinates?.[0];
                  const link =
                    service.shopDetails?.googleMapsLink ||
                    (lat && lng ? `https://www.google.com/maps?q=${lat},${lng}` : '');
                  openExternalUrl(link);
                }}
              >
                <MapPin size={14} aria-hidden="true" /> Directions
              </button>
            </>
          ) : (
            <>
              <div className="sn-srv-price">
                {isStartingAt && <span className="sn-srv-price-label">Starts at</span>}
                <span className="sn-srv-price-value">
                  {formatMoney(price, currency)}
                  {service.priceType === 'hourly' && variantCount === 0 && (
                    <span className="sn-srv-price-unit"> / hr</span>
                  )}
                </span>
              </div>
              {showAddButton ? (
                <AddButton
                  size="sm"
                  quantity={qty}
                  max={primaryOption?.maxQuantity || 10}
                  hasVariants={hasVariants}
                  disabled={!hasVariants && cartLocked}
                  itemLabel={service.title}
                  onAdd={handleAdd}
                  onIncrement={() => incrementItem(lineKey)}
                  onDecrement={() => decrementItem(lineKey)}
                />
              ) : (
                <Link
                  to={optionsPath}
                  className="sn-btn sn-btn--accent-outline sn-btn--sm"
                >
                  Select options
                </Link>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
};

export default ServiceCard;
