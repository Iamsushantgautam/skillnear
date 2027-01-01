import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../utils/api';
import HomepageHero from '../../components/home/HomepageHero';
import PromotionalBanner from '../../components/home/PromotionalBanner';
import SectionHeader from '../../components/ui/SectionHeader';
import Carousel from '../../components/ui/Carousel';
import ServiceSection from '../../components/services/ServiceSection';
import ServiceCard from '../../components/services/ServiceCard';
import { LoadingBoundary } from '../../components/ui/Skeleton';
import ServiceDetailsDialog from '../../components/catalog/ServiceDetailsDialog';
import ErrorState from '../../components/ui/ErrorState';
import RevealOnScroll from '../../components/ui/RevealOnScroll';
import MobileCartBar from '../../components/cart/MobileCartBar';
import useCartStore from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import toast from 'react-hot-toast';
import { extractServiceHierarchy, normalizeAssetSrc } from '../../utils/homeCatalog';
import { buildItemImagePayload } from '../../utils/serviceImages';
import { usePullRefreshHandler } from '../../utils/pullRefresh';
import '../../styles/CategoryCatalog.css';

const resolveSectionAction = (seeAllLabel, seeAllTo) => {
  const cleanTo = String(seeAllTo || '').trim();
  if (!cleanTo || cleanTo === '/') {
    return { actionLabel: '', actionTo: '' };
  }
  return {
    actionLabel: String(seeAllLabel || 'See all').trim() || 'See all',
    actionTo: cleanTo,
  };
};

const fetchHomeData = async (signal) => {
  const [catResult, srvResult, homeSecResult, heroCfgResult] = await Promise.allSettled([
    api.get('/api/catalog/categories', { signal }),
    api.get('/api/services', { signal }),
    api.get('/api/catalog/home-sections', { signal }),
    api.get('/api/catalog/hero-config', { signal }),
  ]);

  const isCanceled = (res) => res.status === 'rejected' && res.reason?.code === 'ERR_CANCELED';
  if (
    signal?.aborted ||
    isCanceled(catResult) ||
    isCanceled(srvResult) ||
    isCanceled(homeSecResult) ||
    isCanceled(heroCfgResult)
  ) {
    return { canceled: true };
  }

  const categories =
    catResult.status === 'fulfilled' && Array.isArray(catResult.value.data?.categories)
      ? catResult.value.data.categories
      : [];
  const services =
    srvResult.status === 'fulfilled' && Array.isArray(srvResult.value.data)
      ? srvResult.value.data
      : [];
  const homeSections =
    homeSecResult.status === 'fulfilled' && Array.isArray(homeSecResult.value.data?.sections)
      ? homeSecResult.value.data.sections
      : [];
  const heroConfig =
    heroCfgResult.status === 'fulfilled' && heroCfgResult.value.data
      ? heroCfgResult.value.data
      : null;

  let error = '';
  if (homeSecResult.status === 'rejected') {
    error =
      homeSecResult.reason?.response?.data?.message ||
      'Unable to load homepage sections right now.';
  } else if (srvResult.status === 'rejected') {
    error =
      srvResult.reason?.response?.data?.message ||
      'Unable to reach the service catalog right now.';
  }

  return { canceled: false, categories, services, homeSections, heroConfig, error };
};

const Home = () => {
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [homeSections, setHomeSections] = useState([]);
  const [heroConfig, setHeroConfig] = useState(null);
  const [loadedQuery, setLoadedQuery] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [error, setError] = useState('');
  const [detailsModal, setDetailsModal] = useState(null);
  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);

  const loading = loadedQuery !== retryCount;

  useEffect(() => {
    const controller = new AbortController();
    fetchHomeData(controller.signal).then((result) => {
      if (result.canceled || controller.signal.aborted) return;
      setCategories(result.categories);
      setServices(result.services);
      setHomeSections(result.homeSections);
      setHeroConfig(result.heroConfig);
      setError(result.error);
      setLoadedQuery(retryCount);
    });
    return () => controller.abort();
  }, [retryCount]);

  const handleRetry = useCallback(() => {
    setError('');
    setRetryCount((c) => c + 1);
  }, []);

  usePullRefreshHandler(async () => {
    const result = await fetchHomeData();
    if (result.canceled) return;
    setCategories(result.categories);
    setServices(result.services);
    setHomeSections(result.homeSections);
    setHeroConfig(result.heroConfig);
    setError(result.error);
    setLoadedQuery(retryCount);
  });

  const serviceById = useMemo(
    () => new Map(services.map((s) => [String(s._id), s])),
    [services]
  );

  const activeSections = useMemo(
    () =>
      homeSections.map((sec) => {
        const { actionLabel, actionTo } = resolveSectionAction(sec.seeAllLabel, sec.seeAllTo);

        if (sec.sectionType === 'images') {
          return {
            key: sec._id,
            sectionType: 'images',
            hideTitle: Boolean(sec.hideTitle),
            title: sec.title,
            subtitle: sec.subtitle || '',
            actionLabel,
            actionTo,
            showArrows: sec.showArrows !== false,
            autoplay: Boolean(sec.autoplay),
            images: (Array.isArray(sec.images) ? sec.images : [])
              .map((slide) => ({
                ...slide,
                image: normalizeAssetSrc(slide.image),
              }))
              .filter((slide) => slide.image),
            items: [],
          };
        }

        return {
          key: sec._id,
          sectionType: 'cards',
          hideTitle: Boolean(sec.hideTitle),
          title: sec.title,
          subtitle: sec.subtitle || '',
          actionLabel,
          actionTo,
          visibleCardsDesktop: sec.visibleCardsDesktop || 5,
          showArrows: sec.showArrows !== false,
          autoplay: Boolean(sec.autoplay),
          showCategoryLabel: false,
          items: (Array.isArray(sec.cards) ? sec.cards : []).map((card) => {
            const liveSrv = card.serviceId ? serviceById.get(String(card.serviceId)) : null;
            const catSlug = card.categorySlug || '';
            const catPath = catSlug ? `/categories/${catSlug}` : '/';
            const hierarchy = liveSrv ? extractServiceHierarchy(liveSrv) : null;
            const liveSub =
              liveSrv && (card.itemType === 'subService' || card.itemType === 'variant') && card.subServiceId
                ? hierarchy.subServices.find(
                    (s) => s.subServiceId === card.subServiceId || s.slug === card.subServiceId
                  )
                : null;
            const subHasVariants = Boolean(
              card.hasVariants ||
                (liveSub && Array.isArray(liveSub.variants) && liveSub.variants.length > 0)
            );
            const isDirectVariant =
              card.itemType === 'variant' && card.isBookable && Boolean(liveSrv);
            const isDirectSubService =
              card.itemType === 'subService' && !subHasVariants && card.isBookable && Boolean(liveSrv);
            const isDirectCart = isDirectVariant || isDirectSubService;
            const priceInfo =
              card.price !== null && card.price !== undefined
                ? { price: card.price, isStartingAt: Boolean(card.isStartingAt) }
                : null;
            const normalizedImage = normalizeAssetSrc(card.image);
            const normalizedCustom = normalizeAssetSrc(card.customImage || '');
            const normalizedPrimary = normalizeAssetSrc(
              card.itemType === 'service'
                ? card.primaryImage || liveSrv?.images?.[0] || ''
                : card.itemType === 'subService'
                ? liveSub?.image ?? card.primaryImage ?? ''
                : card.itemType === 'variant'
                ? liveSub?.variants?.find(
                    (v) => v.variantId === card.variantId || v.slug === card.variantId
                  )?.image ?? card.primaryImage ?? ''
                : card.primaryImage || ''
            );
            const normalizedSecondary = normalizeAssetSrc(
              card.itemType === 'service'
                ? card.secondaryImage || liveSrv?.secondaryImage || liveSrv?.images?.[1] || ''
                : card.itemType === 'subService'
                ? liveSub?.secondaryImage ?? card.secondaryImage ?? ''
                : card.itemType === 'variant'
                ? liveSub?.variants?.find(
                    (v) => v.variantId === card.variantId || v.slug === card.variantId
                  )?.secondaryImage ?? card.secondaryImage ?? ''
                : card.secondaryImage || ''
            );
            const effectiveImagePref =
              card.effectiveImagePreference ||
              (card.imagePreference && card.imagePreference !== 'inherit'
                ? card.imagePreference
                : sec.imagePreference || 'primary');
            const explicitImageCandidates = normalizedCustom
              ? [normalizedCustom]
              : effectiveImagePref === 'secondary'
              ? normalizedSecondary
                ? [normalizedSecondary]
                : []
              : effectiveImagePref === 'auto'
              ? [...new Set([normalizedSecondary, normalizedPrimary].filter(Boolean))]
              : normalizedPrimary
              ? [normalizedPrimary]
              : [];
            const resolvedCardImage =
              card.itemType === 'category'
                ? normalizedImage
                : explicitImageCandidates[0] || '';

            const serviceGroupObj = liveSrv
              ? {
                  serviceGroupId: String(liveSrv._id),
                  categoryId: String(liveSrv.categoryId?._id || liveSrv.categoryId || ''),
                  categoryName: liveSrv.category || card.categoryName || sec.title,
                  title: liveSrv.title,
                  image: normalizeAssetSrc(liveSrv.images?.[0] || ''),
                  secondaryImage: normalizeAssetSrc(liveSrv.secondaryImage || liveSrv.images?.[1] || ''),
                  isConsultation: Boolean(liveSrv.isConsultation),
                  consultationFeeCovers: String(liveSrv.consultationFeeCovers || ''),
                }
              : null;

            const isStandaloneService =
              card.itemType === 'service' &&
              Boolean(liveSrv) &&
              hierarchy &&
              hierarchy.subServices.length === 0;

            let detailsTarget = null;
            if (serviceGroupObj && (card.itemType === 'subService' || card.itemType === 'variant') && liveSub) {
              detailsTarget = {
                serviceGroup: serviceGroupObj,
                subService: {
                  ...liveSub,
                  title: liveSub.title || card.title,
                  image: normalizeAssetSrc(liveSub.image || ''),
                  secondaryImage: normalizeAssetSrc(liveSub.secondaryImage || ''),
                  currency: liveSrv.currency || card.currency || 'INR',
                  providerId: String(liveSrv.provider?._id || liveSrv.provider || ''),
                  providerName: liveSrv.provider?.name || '',
                  isAvailable: liveSub.isBookable !== false || subHasVariants,
                  variants: (liveSub.variants || []).map((v) => ({
                    ...v,
                    currency: liveSrv.currency || 'INR',
                    isAvailable: v.isBookable,
                  })),
                },
              };
            } else if (serviceGroupObj && isStandaloneService) {
              detailsTarget = {
                serviceGroup: serviceGroupObj,
                subService: {
                  subServiceId: 'base',
                  title: liveSrv.title,
                  description: liveSrv.description || '',
                  image: normalizeAssetSrc(liveSrv.images?.[0] || ''),
                  secondaryImage: normalizeAssetSrc(liveSrv.secondaryImage || liveSrv.images?.[1] || ''),
                  price: card.price ?? liveSrv.price ?? null,
                  currency: liveSrv.currency || card.currency || 'INR',
                  duration: liveSrv.duration || '',
                  providerId: String(liveSrv.provider?._id || liveSrv.provider || ''),
                  providerName: liveSrv.provider?.name || '',
                  maxQuantity: 10,
                  isAvailable: liveSrv.isActive !== false && (card.price !== null || liveSrv.price !== null),
                  hasVariants: false,
                  variants: [],
                },
              };
            }

            return {
              id: card.cardId,
              itemType: card.itemType,
              title: card.title,
              image: resolvedCardImage,
              customImage: normalizedCustom,
              imagePreference: card.imagePreference || 'inherit',
              effectiveImagePreference: effectiveImagePref,
              useExplicitImage: true,
              explicitImageCandidates,
              primaryImage: normalizedPrimary,
              secondaryImage: normalizedSecondary,
              categoryName: card.categoryName || '',
              actionMode:
                card.itemType === 'category'
                  ? 'navigate'
                  : detailsTarget
                  ? 'details'
                  : 'navigate',
              to: card.to || catPath,
              currency: card.currency || 'INR',
              isBookable: isDirectCart,
              // Direct-add: Variant cards & Sub-service cards without variants.
              // Card click on any item (service/sub-service/variant) opens ServiceDetailsDialog for that exact item.
              buttonLabel: isDirectCart ? '' : card.itemType === 'subService' && subHasVariants ? 'Add +' : 'View',
              directCartRef: isDirectCart
                ? {
                    service: liveSrv,
                    subServiceId: card.subServiceId || '',
                    variantId: isDirectVariant ? card.variantId || '' : 'base',
                    title: card.title,
                    price: Number(card.price || 0),
                    currency: card.currency || 'INR',
                    image: normalizedPrimary,
                    primaryImage: normalizedPrimary,
                    secondaryImage: normalizedSecondary,
                    maxQuantity: liveSub?.maxQuantity || 10,
                  }
                : null,
              detailsTarget,
              priceInfo,
            };
          }),
        };
      }),
    [homeSections, serviceById]
  );

  const handleOpenCarouselItem = useCallback(
    (item) => {
      if (item?.actionMode === 'details' && item?.detailsTarget) {
        setDetailsModal(item.detailsTarget);
        return;
      }
      if (item?.to) {
        navigate(item.to);
      }
    },
    [navigate]
  );

  const handleCloseDetailsModal = useCallback(() => {
    setDetailsModal(null);
  }, []);

  const handleAddDirectFromModal = useCallback(
    (serviceGroup, subService) => {
      if (!serviceGroup || !subService) return;
      if (subService.price === null || subService.price === undefined || !Number.isFinite(Number(subService.price))) {
        toast.error('This option is currently unavailable.');
        return;
      }
      const leafTitle = String(subService.title || serviceGroup.title || '').trim();
      const result = addItem({
        categoryId: serviceGroup.categoryId || '',
        serviceGroupId: serviceGroup.serviceGroupId,
        serviceId: serviceGroup.serviceGroupId,
        subServiceId: subService.subServiceId || '',
        serviceTitle: serviceGroup.title,
        subServiceTitle: leafTitle,
        variantTitle: '',
        leafName: leafTitle,
        ...buildItemImagePayload(subService),
        category: serviceGroup.categoryName || '',
        providerId: subService.providerId || '',
        providerName: subService.providerName || '',
        variantId: 'base',
        variantName: leafTitle,
        unitPrice: Number(subService.price),
        currency: subService.currency || 'INR',
        duration: subService.duration || '',
        isConsultation: Boolean(serviceGroup.isConsultation || subService.isConsultation),
        pricingBasis: serviceGroup.isConsultation || subService.isConsultation ? 'per visit' : '',
        maxQuantity: subService.maxQuantity || 10,
        isAvailable: subService.isAvailable !== false,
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
      } else if (result?.error === 'UNAVAILABLE') {
        toast.error('This option is currently unavailable.');
      }
    },
    [addItem]
  );

  const handleAddVariantFromModal = useCallback(
    (serviceGroup, subService, variant) => {
      const leafTitle = String(variant.title || '').trim();
      const result = addItem({
        categoryId: serviceGroup.categoryId || '',
        serviceGroupId: serviceGroup.serviceGroupId,
        serviceId: serviceGroup.serviceGroupId,
        subServiceId: subService.subServiceId,
        serviceTitle: serviceGroup.title,
        subServiceTitle: String(subService.title || '').trim(),
        variantTitle: leafTitle,
        leafName: leafTitle,
        ...buildItemImagePayload(variant),
        category: serviceGroup.categoryName || '',
        providerId: subService.providerId || '',
        providerName: subService.providerName || '',
        variantId: variant.variantId,
        variantName: leafTitle,
        unitPrice: Number(variant.price || 0),
        currency: variant.currency || subService.currency || 'INR',
        duration: variant.duration || '',
        maxQuantity: variant.maxQuantity || 10,
        isAvailable: variant.isAvailable !== false,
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
    },
    [addItem]
  );

  return (
    <div style={{ backgroundColor: 'var(--surface-primary)' }}>
      <HomepageHero
        categories={categories}
        heroConfig={heroConfig}
        loading={loading}
      />

      {loading && activeSections.length === 0 && !error && (
        <section className="hp-section" aria-label="Loading homepage sections">
          <LoadingBoundary loading label="Loading homepage sections" className="sn-shelf-skeleton-row">
            {Array.from({ length: 5 }).map((_, idx) => (
              <ServiceCard key={idx} variant="shelf" loading />
            ))}
          </LoadingBoundary>
        </section>
      )}

      {error && !loading && (
        <section className="hp-section" aria-label="Catalog error">
          <ErrorState
            title="Could not load homepage sections"
            message={error}
            onRetry={handleRetry}
          />
        </section>
      )}

      {/* Admin-configured Home Carousels & image sections only */}
      {activeSections.map((section, sectionIdx) => {
        if (section.sectionType === 'images' && section.images?.length > 0) {
          const isSingle = section.images.length === 1;
          const isFirstSection = sectionIdx === 0;
          return (
            <RevealOnScroll key={section.key} immediate={isFirstSection} delay={Math.min(sectionIdx * 40, 120)}>
              <section className="hp-section" aria-label={section.title}>
                {!section.hideTitle && (
                  <SectionHeader
                    title={section.title}
                    subtitle={section.subtitle}
                    actionLabel={section.actionLabel}
                    actionTo={section.actionTo}
                  />
                )}

                {isSingle ? (
                  <div className="sn-home-single-image-wrap">
                    {section.images[0].linkTo ? (
                      <Link
                        to={section.images[0].linkTo}
                        className="sn-home-single-image-link"
                        aria-label={section.images[0].alt || section.title}
                      >
                        <img
                          src={section.images[0].image}
                          alt={section.images[0].alt || section.title}
                          className="sn-home-single-image"
                          loading={isFirstSection ? 'eager' : 'lazy'}
                        />
                      </Link>
                    ) : (
                      <img
                        src={section.images[0].image}
                        alt={section.images[0].alt || section.title}
                        className="sn-home-single-image"
                        loading={isFirstSection ? 'eager' : 'lazy'}
                      />
                    )}
                  </div>
                ) : (
                  <Carousel
                    variant="banner"
                    ariaLabel={section.title}
                    showArrows={section.showArrows}
                    autoplay={section.autoplay}
                    className={section.images.length === 2 ? 'sn-carousel--banner-count-2' : ''}
                  >
                    {section.images.map((slide, idx) =>
                      slide.linkTo ? (
                        <PromotionalBanner
                          key={slide.slideId}
                          image={slide.image}
                          alt={slide.alt || section.title}
                          to={slide.linkTo}
                          priority={isFirstSection && idx < 2}
                        />
                      ) : (
                        <div key={slide.slideId} className="sn-promo-banner">
                          <img
                            src={slide.image}
                            alt={slide.alt || section.title}
                            className="sn-promo-banner-img"
                            loading={isFirstSection && idx < 2 ? 'eager' : 'lazy'}
                            fetchPriority={isFirstSection && idx < 2 ? 'high' : 'auto'}
                          />
                        </div>
                      )
                    )}
                  </Carousel>
                )}
              </section>
            </RevealOnScroll>
          );
        }

        return section.items.length > 0 ? (
          <RevealOnScroll key={section.key} immediate={sectionIdx === 0} delay={Math.min(sectionIdx * 40, 120)}>
            <ServiceSection
              title={section.title}
              subtitle={section.subtitle}
              hideTitle={section.hideTitle}
              items={section.items}
              actionLabel={section.actionLabel}
              actionTo={section.actionTo}
              visibleCardsDesktop={section.visibleCardsDesktop}
              showArrows={section.showArrows}
              autoplay={section.autoplay}
              onSelectItem={handleOpenCarouselItem}
            />
          </RevealOnScroll>
        ) : null;
      })}

      <ServiceDetailsDialog
        serviceGroup={detailsModal?.serviceGroup}
        subService={detailsModal?.subService}
        cartItems={cartItems}
        onAddVariant={handleAddVariantFromModal}
        onIncrement={(key) => incrementItem(key)}
        onDecrement={(key) => decrementItem(key)}
        onClose={handleCloseDetailsModal}
        onPrimaryAction={handleAddDirectFromModal}
      />

      <MobileCartBar ctaLabel="View cart" />
    </div>
  );
};

export default Home;
