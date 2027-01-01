import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { BadgeCheck, Star, MapPin, Briefcase } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import useCartStore, { computeCartSummary, getLineKey } from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import { formatMoney } from '../../utils/serviceOptions';
import ServiceGroupSection from '../../components/catalog/ServiceGroupSection';
import VariantSelector from '../../components/catalog/VariantSelector';
import ServiceDetailsDialog from '../../components/catalog/ServiceDetailsDialog';
import { buildItemImagePayload } from '../../utils/serviceImages';
import SelectedServiceCard from '../../components/booking/SelectedServiceCard';
import CartSummary from '../../components/cart/CartSummary';
import MobileCartBar from '../../components/cart/MobileCartBar';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { LoadingBoundary, SkeletonAvatar, SkeletonText } from '../../components/ui/Skeleton';
import '../../styles/Dashboard.css';
import '../../styles/CategoryCatalog.css';
import '../../styles/ProviderMarketplace.css';

const ProviderProfilePage = () => {
  const { providerId } = useParams();
  const navigate = useNavigate();
  const { user, userLocation } = useAuthStore();
  const { items: cartItems, cartLocked, addItem, incrementItem, decrementItem } = useCartStore();
  const [data, setData] = useState(null);
  const [loadedId, setLoadedId] = useState('');
  const [error, setError] = useState('');
  const [variantModal, setVariantModal] = useState(null);
  const [detailsModal, setDetailsModal] = useState(null);

  const loading = loadedId !== providerId;
  const activeCity = userLocation?.city || user?.city || 'Lucknow';
  const cartSummary = useMemo(() => computeCartSummary(cartItems), [cartItems]);

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/api/providers/${providerId}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res.data);
        setError('');
        setLoadedId(providerId);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setData(null);
        setError(err?.response?.data?.message || 'Unable to load provider profile.');
        setLoadedId(providerId);
      });
    return () => controller.abort();
  }, [providerId]);

  const handleCartResult = (result, label) => {
    if (result?.error === 'CART_LOCKED') {
      toast.error(result.message || CART_LOCKED_MESSAGE);
      return false;
    }
    if (result?.error === 'DIFFERENT_CATEGORY') {
      /* ReplaceCartModal opens automatically from useCartStore */
      return false;
    }
    if (result?.error === 'DIFFERENT_PROVIDER') {
      toast.error('Your cart has items from another provider. Finish or clear your cart first.');
      return false;
    }
    if (result?.error === 'MAX_QUANTITY') {
      toast.error(`Maximum ${result.maxQuantity} units allowed for ${label}.`);
      return false;
    }
    if (result?.error === 'UNAVAILABLE') {
      toast.error('This option is currently unavailable.');
      return false;
    }
    return true;
  };

  const handleAddDirect = (group, sub) => {
    if (sub.isHourlyOnly && sub.hourlyOffering) {
      navigate(`/provider-booking/${providerId}?offeringId=${encodeURIComponent(sub.hourlyOffering._id)}`);
      return;
    }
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
      categoryId: group.categoryId || group.categorySlug,
      serviceGroupId: group.serviceGroupId,
      serviceId: group.serviceGroupId,
      subServiceId: sub.subServiceId,
      serviceTitle: group.title,
      subServiceTitle: leafTitle,
      variantTitle: '',
      leafName: leafTitle,
      ...buildItemImagePayload(sub),
      category: group.categoryName || '',
      selectedLocation: activeCity,
      providerId: sub.providerId || '',
      providerName: sub.providerName || '',
      variantId: 'base',
      variantName: leafTitle,
      unitPrice: Number(sub.price),
      currency: sub.currency || 'INR',
      duration: sub.duration || '',
      maxQuantity: sub.maxQuantity || 10,
      isAvailable: sub.isAvailable !== false,
      quantity: 1,
    });
    handleCartResult(result, leafTitle);
  };

  const handleAddVariant = (group, sub, variant) => {
    const leafTitle = String(variant.title || '').trim();
    const result = addItem({
      categoryId: group.categoryId || group.categorySlug,
      serviceGroupId: group.serviceGroupId,
      serviceId: group.serviceGroupId,
      subServiceId: sub.subServiceId,
      serviceTitle: group.title,
      subServiceTitle: String(sub.title || '').trim(),
      variantTitle: leafTitle,
      leafName: leafTitle,
      ...buildItemImagePayload(variant),
      category: group.categoryName || '',
      selectedLocation: activeCity,
      providerId: sub.providerId || '',
      providerName: sub.providerName || '',
      variantId: variant.variantId,
      variantName: leafTitle,
      unitPrice: Number(variant.price || 0),
      currency: variant.currency || sub.currency || 'INR',
      duration: variant.duration || sub.duration || '',
      maxQuantity: variant.maxQuantity || 10,
      isAvailable: variant.isAvailable !== false,
      quantity: 1,
    });
    handleCartResult(result, leafTitle);
  };

  const handleHireConsultation = (consultArg) => {
    const consult = consultArg || data?.consultation;
    if (!consult) return;
    if (cartLocked) {
      toast.error(CART_LOCKED_MESSAGE);
      return;
    }

    const consultLineKey = getLineKey(consult.consultationId, 'consultation', '');
    const alreadySelected = cartItems.some(
      (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === consultLineKey
    );
    if (alreadySelected) {
      navigate('/checkout');
      return;
    }

    const result = addItem({
      categoryId: consult.categoryId,
      serviceGroupId: consult.consultationId,
      serviceId: consult.consultationId,
      subServiceId: '',
      serviceTitle: consult.title,
      subServiceTitle: '',
      variantTitle: '',
      leafName: consult.title,
      ...buildItemImagePayload(consult),
      category: consult.categoryName,
      selectedLocation: activeCity,
      providerId: consult.providerId,
      providerName: consult.providerName,
      professionId: consult.professionId || '',
      professionName: consult.professionName || '',
      variantId: 'consultation',
      variantName: consult.title,
      unitPrice: Number(consult.price || 0),
      currency: consult.currency || 'INR',
      duration: '',
      pricingBasis: consult.pricingBasis || 'per visit',
      isConsultation: true,
      maxQuantity: 1,
      isAvailable: true,
      quantity: 1,
    });

    if (handleCartResult(result, consult.title)) {
      navigate('/checkout');
    }
  };

  const renderHourlyBookingLink = (hourlyOffering) => {
    if (!hourlyOffering) return null;
    return (
      <div className="pm-hourly-inline">
        <span className="pm-hourly-inline__meta">
          Hourly: <strong>{formatMoney(hourlyOffering.hourlyRate, 'INR')}/hr</strong> · Min{' '}
          {hourlyOffering.minimumBookingMinutes || 60} min
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            navigate(`/provider-booking/${providerId}?offeringId=${encodeURIComponent(hourlyOffering._id)}`)
          }
        >
          Book hourly
        </Button>
      </div>
    );
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading provider profile" className="pm-page">
        <div className="pm-container" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <SkeletonAvatar loading size={80} radius="16px" />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <SkeletonText loading width="46%" height={22} />
              <SkeletonText loading width="32%" height={14} />
              <SkeletonText loading width="58%" height={13} />
            </div>
          </div>
          <SkeletonText loading lines={2} width="84%" lastLineWidth="56%" height={14} gap={8} />
        </div>
      </LoadingBoundary>
    );
  }

  if (error || !data?.provider) {
    return (
      <div className="pm-page">
        <div className="pm-container">
          <ErrorState
            title="Provider unavailable"
            message={error || 'This professional profile could not be found.'}
            onRetry={() => navigate('/providers')}
          />
        </div>
      </div>
    );
  }

  const { provider, consultation = null, consultations: rawConsultations = null, catalog = [], reviews = [] } = data;
  const activeConsultations = Array.isArray(rawConsultations)
    ? rawConsultations
    : consultation
      ? [consultation]
      : [];
  const activeCategoryNames = [
    ...new Set([
      ...catalog.map((category) => category.name),
      ...activeConsultations.map((c) => c?.categoryName),
    ].filter(Boolean)),
  ];
  const providerCategoryNames = activeCategoryNames.length
    ? activeCategoryNames
    : [...new Set((provider.categoryDetails || []).map((category) => category.name).filter(Boolean))];
  const fallbackAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    provider.name || 'P'
  )}&background=f3f4f5&color=0f0f0f&size=160`;
  const hasRealRating = Number(provider.reviewCount) > 0 && provider.rating !== null;
  const hasRail = activeConsultations.length > 0 || cartSummary.itemCount > 0;

  return (
    <div className={`pm-page pm-provider-profile${cartSummary.itemCount > 0 ? ' pm-page--with-cart' : ''}`}>
      <div className="pm-container">
        <div className={`pm-profile-layout${hasRail ? '' : ' pm-profile-layout--single'}${activeConsultations.length > 0 ? '' : ' pm-profile-layout--no-consultation'}`}>
          <div className="pm-profile-info">
            <section className="dash-identity" aria-label="Provider overview">
              <div className="dash-identity__left">
                <img
                  src={provider.avatar || fallbackAvatar}
                  alt={provider.name}
                  width="76"
                  height="76"
                  className="dash-identity__avatar"
                  style={{ width: 76, height: 76, borderRadius: 12 }}
                />
                <div style={{ minWidth: 0 }}>
                  <div className="dash-identity__name-row">
                    <h1 className="dash-title" style={{ fontSize: 'var(--text-xl)' }}>{provider.name}</h1>
                    {provider.isVerified && (
                      <BadgeCheck size={19} className="pm-verified-icon" aria-label="Verified provider" />
                    )}
                  </div>
                  {provider.username && <p className="dash-subtitle pm-profile-username">@{provider.username.replace(/^@+/, '')}</p>}
                  {providerCategoryNames.length > 0 && <p className="dash-subtitle">{providerCategoryNames.join(' · ')}</p>}

                </div>
              </div>
              <div className="pm-provider-card__meta" style={{ marginTop: 8 }}>
                {hasRealRating && (
                  <span className="pm-provider-card__meta-item" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    <Star size={14} fill="#92400e" color="#92400e" aria-hidden="true" />
                    {Number(provider.rating).toFixed(1)} ({provider.reviewCount} reviews)
                  </span>
                )}
                <span className="pm-provider-card__meta-item">
                  <MapPin size={14} aria-hidden="true" />
                  {[provider.locality, provider.city].filter(Boolean).join(', ') || 'Lucknow'}
                </span>
                {provider.experienceYears > 0 && (
                  <span className="pm-provider-card__meta-item">
                    <Briefcase size={14} aria-hidden="true" />
                    {provider.experienceYears} yrs experience
                  </span>
                )}
              </div>

            </section>

            {provider.about && (
              <section className="dash-section">
                <h2 className="dash-section-title">About</h2>
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  {provider.about}
                </p>
              </section>
            )}

            {(provider.skills?.length > 0 || provider.serviceAreas?.length > 0) && (
              <section className="dash-section">
                {provider.skills?.length > 0 && (
                  <div>
                    <h2 className="dash-section-title" style={{ marginBottom: 8 }}>Skills</h2>
                    <div className="pm-pill-row">
                      {provider.skills.map((skill) => (
                        <span key={skill} className="pm-pill">{skill}</span>
                      ))}
                    </div>
                  </div>
                )}
                {provider.serviceAreas?.length > 0 && (
                  <div>
                    <h2 className="dash-section-title" style={{ marginBottom: 8 }}>Service areas</h2>
                    <div className="pm-pill-row">
                      {provider.serviceAreas.map((area) => (
                        <span key={area} className="pm-pill">{area}</span>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

          </div>

          {activeConsultations.length > 0 && (
              <div className="pm-profile-rail__consultation">
                <h2 className="dash-section-title">
                  {activeConsultations.length === 1 ? 'Consultation' : 'Consultations'}
                </h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {activeConsultations.map((consult) => (
                    <div key={consult.consultationId} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <SelectedServiceCard
                        readOnly
                        item={{
                          category: [consult.categoryName, consult.professionName].filter(Boolean).join(' · '),
                          leafName: consult.title,
                          serviceTitle: consult.title,
                          ...buildItemImagePayload(consult),
                          unitPrice: consult.price,
                          quantity: 1,
                          lineTotal: consult.price,
                          currency: consult.currency || 'INR',
                          pricingBasis: consult.pricingBasis,
                          isConsultation: true,
                          isAvailable: true,
                        }}
                        pricingBasis={consult.pricingBasis}
                      />
                      {consult.description && (
                        <p className="pm-profile-rail__consult-desc">
                          {consult.description}
                        </p>
                      )}
                      <Button
                        variant="primary"
                        fullWidth
                        disabled={cartLocked}
                        onClick={() => handleHireConsultation(consult)}
                      >
                        Hire Now
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

          <div className="pm-profile-main">
            <section className="dash-section" aria-label="Services and pricing">
              <h2 className="dash-section-title">Services &amp; pricing</h2>

              {catalog.length === 0 ? (
                <EmptyState
                  title="No active services available"
                  description="This provider has not published any active services yet."
                />
              ) : (
                <div className="pm-catalog">
                  {catalog.map((cat) => (
                    <div key={cat.categoryId || cat.slug} className="pm-catalog-cat">
                      <div className="pm-catalog-cat__head">
                        {cat.image ? (
                          <img
                            src={cat.image}
                            alt={cat.name}
                            width="44"
                            height="44"
                            loading="lazy"
                            className="pm-catalog-cat__img"
                          />
                        ) : (
                          <div className="pm-catalog-cat__img pm-catalog-cat__img--fallback" aria-hidden="true">
                            {String(cat.name || 'S').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <h3 className="pm-catalog-cat__title">{cat.name}</h3>
                          <p className="pm-catalog-cat__meta">
                            {cat.serviceGroups.length}{' '}
                            {cat.serviceGroups.length === 1 ? 'service group' : 'service groups'}
                          </p>
                        </div>
                      </div>

                      <div className="pm-catalog-cat__groups">
                        {cat.serviceGroups.map((group) => (
                          <ServiceGroupSection
                            key={group.serviceGroupId}
                            group={group}
                            isActive={false}
                            cartItems={cartItems}
                            cartLocked={cartLocked}
                            onAddDirect={handleAddDirect}
                            onOpenVariants={(grp, sub) => setVariantModal({ group: grp, sub })}
                            onIncrement={incrementItem}
                            onDecrement={decrementItem}
                            onOpenDetails={(grp, sub) => setDetailsModal({ group: grp, sub })}
                            renderSubExtra={(_grp, sub) => renderHourlyBookingLink(sub.hourlyOffering)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {provider.portfolio?.length > 0 && (
              <section className="dash-section" aria-label="Work portfolio">
                <h2 className="dash-section-title">Portfolio</h2>
                <div className="pm-portfolio-grid">
                  {provider.portfolio.map((img, i) => (
                    <img key={`${img}-${i}`} src={img} alt="Past work" className="pm-portfolio-img" loading="lazy" />
                  ))}
                </div>
              </section>
            )}

            <section className="dash-section" aria-label="Customer reviews">
              <h2 className="dash-section-title">Reviews ({reviews.length})</h2>
              {reviews.length === 0 ? (
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
                  No reviews yet.
                </p>
              ) : (
                <div className="dash-stack" style={{ gap: 12 }}>
                  {reviews.map((rev) => (
                    <article key={rev._id} className="dash-review-card">
                      <div className="dash-review-card__head">
                        <strong style={{ fontSize: 'var(--text-sm)' }}>{rev.user?.name || 'Customer'}</strong>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                          <Star size={12} fill="#92400e" color="#92400e" aria-hidden="true" />
                          {rev.rating}
                        </span>
                      </div>
                      <p className="dash-review-card__text">{rev.comment}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>

          {cartSummary.itemCount > 0 && (
            <aside className="pm-profile-rail" aria-label="Cart">

              {cartSummary.itemCount > 0 && (
                <div className="pm-profile-rail__cart">
                  <CartSummary
                    title="Your cart"
                    ctaLabel="Proceed to checkout"
                    ctaTo="/checkout"
                  />
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      <MobileCartBar />

      {variantModal && (
        <VariantSelector
          subService={variantModal.sub}
          serviceGroup={variantModal.group}
          cartItems={cartItems}
          onAddVariant={handleAddVariant}
          onIncrement={incrementItem}
          onDecrement={decrementItem}
          onClose={() => setVariantModal(null)}
          renderVariantExtra={(variant) => renderHourlyBookingLink(variant.hourlyOffering)}
        />
      )}

      {detailsModal && (
        <ServiceDetailsDialog
          subService={detailsModal.sub}
          serviceGroup={detailsModal.group}
          cartItems={cartItems}
          onAddVariant={handleAddVariant}
          onIncrement={incrementItem}
          onDecrement={decrementItem}
          onClose={() => setDetailsModal(null)}
          onPrimaryAction={handleAddDirect}
        />
      )}
    </div>
  );
};

export default ProviderProfilePage;
