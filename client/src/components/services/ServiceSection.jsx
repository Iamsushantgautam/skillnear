import React, { useState } from 'react';
import toast from 'react-hot-toast';
import useCartStore, { getLineKey } from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import { buildItemImagePayload } from '../../utils/serviceImages';
import ServiceItemImage from '../ui/ServiceItemImage';
import SectionHeader from '../ui/SectionHeader';
import Carousel from '../ui/Carousel';
import ServiceCard from './ServiceCard';
import AddButton from '../ui/AddButton';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import { LoadingBoundary } from '../ui/Skeleton';
import { formatMoney } from '../../utils/serviceOptions';

const ServiceSection = ({
  title,
  subtitle,
  items = [],
  services = [],
  actionLabel = 'See all',
  actionTo = '/',
  loading = false,
  error = '',
  onRetry = null,
  onSelectItem = null,
  resolveItemState = null,
  showCategoryLabel = false,
  hideTitle = false,
  visibleCardsDesktop = null,
  showArrows = true,
  autoplay = false,
  emptyMessage = '',
  carouselLabel,
}) => {
  const cartItems = useCartStore((s) => s.items);
  const cartLocked = useCartStore((s) => s.cartLocked);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);
  const [failedExplicitImages, setFailedExplicitImages] = useState({});

  const hasShowcaseItems = Array.isArray(items) && items.length > 0;
  const hasLiveServices = Array.isArray(services) && services.length > 0;

  if (!loading && !error && !hasShowcaseItems && !hasLiveServices && !emptyMessage) {
    return null;
  }

  return (
    <section className="hp-section" aria-label={title}>
      {!hideTitle && (
        <SectionHeader
          title={title}
          subtitle={subtitle}
          actionLabel={actionLabel}
          actionTo={actionTo}
        />
      )}

      {loading && !hasShowcaseItems ? (
        <LoadingBoundary loading label={`Loading ${title}`} className="sn-shelf-skeleton-row">
          {Array.from({ length: 5 }).map((_, idx) => (
            <ServiceCard key={idx} variant="shelf" loading />
          ))}
        </LoadingBoundary>
      ) : error && !hasShowcaseItems ? (
        <ErrorState title={`Could not load ${title}`} message={error} onRetry={onRetry} />
      ) : hasShowcaseItems ? (
        <Carousel
          variant="cards"
          ariaLabel={carouselLabel || title}
          showArrows={showArrows}
          autoplay={autoplay}
          className={
            visibleCardsDesktop
              ? `sn-carousel--cols-${visibleCardsDesktop}`
              : items.length === 4
              ? 'sn-carousel--count-4'
              : ''
          }
        >
          {items.map((item) => {
            const state = item.catalogState || (resolveItemState ? resolveItemState(item) : null);
            const realPrice = item.priceInfo ?? state?.priceInfo ?? null;
            const isBookable = item.isBookable !== undefined ? item.isBookable : Boolean(realPrice);
            const optionCount = item.optionCount ?? state?.subServices?.length ?? 0;
            const optionNoun =
              item.optionNoun || (optionCount === 1 ? 'option' : 'options');
            const cRef = item.directCartRef || item.directVariantRef || null;
            const vKey = cRef
              ? getLineKey(cRef.service._id, cRef.variantId, cRef.subServiceId)
              : '';
            const vCartEntry = vKey
              ? cartItems.find(
                  (ci) => getLineKey(ci.serviceId, ci.variantId, ci.subServiceId) === vKey
                )
              : null;
            const vQty = vCartEntry?.quantity || 0;

            const handleDirectCartAdd = () => {
              if (!cRef) return;
              const srv = cRef.service;
              const result = addItem({
                categoryId: srv.categoryId?._id || srv.categoryId || '',
                serviceGroupId: srv._id,
                serviceId: srv._id,
                subServiceId: cRef.subServiceId,
                serviceTitle: srv.title,
                subServiceTitle: cRef.subServiceTitle || '',
                variantTitle: cRef.variantTitle || '',
                leafName: cRef.title,
                ...buildItemImagePayload(cRef),
                category: srv.category || item.categoryName || '',
                providerId: srv.provider?._id || srv.provider || '',
                providerName: srv.provider?.name || '',
                variantId: cRef.variantId,
                variantName: cRef.title,
                unitPrice: cRef.price,
                currency: cRef.currency || 'INR',
                duration: '',
                maxQuantity: cRef.maxQuantity || 10,
                isAvailable: true,
                quantity: 1,
              });
              if (result?.error === 'CART_LOCKED') {
                toast.error(result.message || CART_LOCKED_MESSAGE);
              } else if (result?.error === 'DIFFERENT_CATEGORY') {
                /* ReplaceCartModal opens automatically from useCartStore */
              } else if (result?.error === 'DIFFERENT_PROVIDER') {
                toast.error('Your cart has items from another provider. Clear your cart first.');
              } else if (result?.error === 'MAX_QUANTITY') {
                toast.error(`Maximum ${result.maxQuantity} units allowed.`);
              }
            };

            const addSlotNode = (
              <div className="sn-shelf-add-slot">
                <AddButton
                  overlay
                  size="sm"
                  quantity={cRef ? vQty : 0}
                  max={cRef?.maxQuantity || 10}
                  hasVariants={!cRef}
                  disabled={Boolean(cRef && cartLocked)}
                  label={cRef ? '' : item.buttonLabel || (isBookable ? 'View' : 'View')}
                  itemLabel={item.title}
                  onAdd={() => (cRef ? handleDirectCartAdd() : onSelectItem?.(item, state))}
                  onIncrement={() => vKey && incrementItem(vKey)}
                  onDecrement={() => vKey && decrementItem(vKey)}
                />
              </div>
            );

            const usesExplicitCarouselImage =
              item.itemType === 'category' || Boolean(item.useExplicitImage);
            const explicitFailed = failedExplicitImages[item.id] || [];
            const explicitCandidates = Array.isArray(item.explicitImageCandidates)
              ? item.explicitImageCandidates
              : item.image
              ? [item.image]
              : [];
            const explicitImgSrc = usesExplicitCarouselImage
              ? explicitCandidates.find((url) => url && !explicitFailed.includes(url)) || ''
              : '';

            return (
              <article key={item.id} className="sn-shelf-card">
                {usesExplicitCarouselImage ? (
                  <div className={`sn-shelf-media${explicitImgSrc ? '' : ' sn-shelf-media--empty'}`}>
                    {explicitImgSrc && (
                      <button
                        type="button"
                        className="sn-shelf-link sn-shelf-trigger"
                        aria-label={`View options for ${item.title}`}
                        onClick={() => onSelectItem?.(item, state)}
                      >
                        <img
                          src={explicitImgSrc}
                          alt={item.title}
                          width="320"
                          height="320"
                          loading="lazy"
                          className="sn-shelf-img"
                          onError={() =>
                            setFailedExplicitImages((prev) => ({
                              ...prev,
                              [item.id]: prev[item.id]?.includes(explicitImgSrc)
                                ? prev[item.id]
                                : [...(prev[item.id] || []), explicitImgSrc],
                            }))
                          }
                        />
                      </button>
                    )}
                    {addSlotNode}
                  </div>
                ) : (
                  <ServiceItemImage
                    item={item}
                    alt={item.title}
                    width="320"
                    height="320"
                    className="sn-shelf-img"
                    render={(imgNode) => (
                      <div className="sn-shelf-media">
                        <button
                          type="button"
                          className="sn-shelf-link sn-shelf-trigger"
                          aria-label={`View options for ${item.title}`}
                          onClick={() => onSelectItem?.(item, state)}
                        >
                          {imgNode}
                        </button>
                        {addSlotNode}
                      </div>
                    )}
                    renderEmpty={() => (
                      <div className="sn-shelf-media sn-shelf-media--empty">
                        {addSlotNode}
                      </div>
                    )}
                  />
                )}

                <div className="sn-shelf-copy">
                  <button
                    type="button"
                    className="sn-shelf-copy-btn"
                    onClick={() => onSelectItem?.(item, state)}
                  >
                    {showCategoryLabel && item.categoryName && (
                      <span className="sn-shelf-cat">{item.categoryName}</span>
                    )}
                    <h3 className="sn-shelf-title">{item.title}</h3>
                    <div className="sn-shelf-price">
                      {realPrice ? (
                        <>
                          {realPrice.isStartingAt && (
                            <span className="sn-shelf-price-prefix">From </span>
                          )}
                          {formatMoney(realPrice.price, item.currency || state?.exactService?.currency || 'INR')}
                        </>
                      ) : optionCount > 0 ? (
                        <span className="sn-shelf-price-prefix">
                          {optionCount} {optionNoun}
                        </span>
                      ) : (
                        <span className="sn-shelf-price-prefix">View options</span>
                      )}
                    </div>
                  </button>
                </div>
              </article>
            );
          })}
        </Carousel>
      ) : !hasLiveServices ? (
        <EmptyState title={emptyMessage} />
      ) : (
        <Carousel variant="cards" ariaLabel={carouselLabel || title} showArrows>
          {services.map((service) => (
            <ServiceCard key={service._id} service={service} variant="shelf" />
          ))}
        </Carousel>
      )}
    </section>
  );
};

export default ServiceSection;
