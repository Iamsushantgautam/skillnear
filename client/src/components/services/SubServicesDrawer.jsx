import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { X, ArrowRight, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import useCartStore, { getLineKey } from '../../store/useCartStore';
import { CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import { getSelectableOptions } from '../../utils/serviceOptions';
import { extractServiceHierarchy } from '../../utils/homeCatalog';
import { buildItemImagePayload } from '../../utils/serviceImages';
import ServiceItemImage from '../ui/ServiceItemImage';
import ServiceVariantRow from './ServiceVariantRow';
import EmptyState from '../ui/EmptyState';

/**
 * 3-tier booking drawer: Category -> Service -> Sub-services.
 * Opens whenever a user clicks a service card or its "Add" button on the homepage,
 * showing the real DB variants/sub-services with live cart quantity synchronization.
 */
const SubServicesDrawer = ({ item, catalogState, onClose }) => {
  const closeBtnRef = useRef(null);
  const cartItems = useCartStore((s) => s.items);
  const cartLocked = useCartStore((s) => s.cartLocked);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);
  const openDrawer = useCartStore((s) => s.openDrawer);

  const isOpen = Boolean(item && catalogState);

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const { subServices = [], isExactMatch, categoryPath, categoryName } = catalogState;

  const handleAddOption = (srv, opt, subServiceId = '') => {
    const leafName =
      opt.leafName ||
      opt.variantTitle ||
      (opt.variantName === 'Standard service' ? srv.title : opt.variantName);
    const result = addItem({
      categoryId: srv.categoryId?._id || srv.categoryId || '',
      serviceGroupId: srv._id,
      serviceId: srv._id,
      subServiceId,
      serviceTitle: srv.title,
      subServiceTitle: String(opt.subServiceTitle || '').trim(),
      variantTitle: String(opt.variantTitle || '').trim(),
      leafName: String(leafName || srv.title).trim(),
      ...buildItemImagePayload(opt),
      category: srv.category || categoryName || '',
      providerId: srv.provider?._id || srv.provider || '',
      providerName: srv.provider?.name || '',
      variantId: opt.variantId,
      variantName: String(leafName || srv.title).trim(),
      unitPrice: opt.unitPrice,
      currency: opt.currency,
      duration: opt.duration,
      maxQuantity: opt.maxQuantity,
      isAvailable: opt.isAvailable !== false,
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
      toast.error('This option is currently unavailable.');
    }
  };

  return (
    <div
      className="sn-overlay sn-overlay--bottom"
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} sub-services`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sn-drawer sn-subservices-drawer">
        <div className="sn-drawer-header">
          <div className="sn-subservices-head-info">
            <ServiceItemImage
              item={item}
              alt=""
              width="48"
              height="48"
              className="sn-subservices-thumb"
            />
            <div style={{ minWidth: 0 }}>
              <div className="sn-subservices-crumb">
                <span>{categoryName}</span>
                <ChevronRight size={12} aria-hidden="true" />
                <span>{item.title}</span>
              </div>
              <h2 className="sn-drawer-title" style={{ fontSize: 'var(--text-base)' }}>
                {item.title}
              </h2>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            className="sn-drawer-close"
            aria-label="Close sub-services"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="sn-drawer-body">
          {subServices.length === 0 ? (
            <EmptyState
              title="No sub-services published yet"
              description={`Bookable sub-services for ${item.title} will appear here once published in the catalog.`}
              action={
                <Link to="/" className="sn-btn sn-btn--outline sn-btn--sm" onClick={onClose}>
                  Browse categories
                </Link>
              }
            />
          ) : (
            <>
              <p className="text-small" style={{ marginBottom: 8 }}>
                {isExactMatch
                  ? 'Select sub-services and quantities to add to your cart:'
                  : `Available ${categoryName} services in Lucknow:`}
              </p>

              {subServices.map((srv) => {
                const hierarchy = extractServiceHierarchy(srv);
                const nestedSubs = hierarchy.subServices;

                if (nestedSubs.length > 0) {
                  return (
                    <div key={srv._id} className="sn-subservices-group">
                      {subServices.length > 1 && (
                        <h3 className="sn-subservices-group-title">{srv.title}</h3>
                      )}
                      {nestedSubs.map((sub) => {
                        const subId = String(sub.subServiceId || sub.slug || '');
                        if (sub.variants.length > 0) {
                          return (
                            <div key={`${srv._id}-${subId}`} className="sn-subservices-nested">
                              <h4 className="sn-subservices-nested-title">{sub.title}</h4>
                              {sub.variants.map((v) => {
                                const varId = String(v.variantId || v.slug || v.title);
                                const opt = {
                                  variantId: varId,
                                  variantName: v.title,
                                  description: v.description || '',
                                  image: v.image || '',
                                  secondaryImage: v.secondaryImage || '',
                                  unitPrice: v.price,
                                  currency: srv.currency || 'INR',
                                  duration: v.duration || '',
                                  maxQuantity: v.maxQuantity || 10,
                                  isAvailable: v.isBookable,
                                  unavailableLabel: v.price === null ? 'Soon' : 'Unavailable',
                                };
                                const key = getLineKey(srv._id, opt.variantId, subId);
                                const cartEntry = cartItems.find(
                                  (ci) => getLineKey(ci.serviceId, ci.variantId, ci.subServiceId) === key
                                );
                                return (
                                  <ServiceVariantRow
                                    key={key}
                                    option={opt}
                                    quantity={cartEntry?.quantity || 0}
                                    disabled={cartLocked}
                                    onAdd={() =>
                                      handleAddOption(
                                        srv,
                                        {
                                          ...opt,
                                          subServiceTitle: sub.title,
                                          variantTitle: v.title,
                                          leafName: v.title,
                                        },
                                        subId
                                      )
                                    }
                                    onIncrement={() => incrementItem(key)}
                                    onDecrement={() => decrementItem(key)}
                                  />
                                );
                              })}
                            </div>
                          );
                        }

                        const opt = {
                          variantId: 'base',
                          variantName: sub.title,
                          description: sub.description || '',
                          image: sub.image || '',
                          secondaryImage: sub.secondaryImage || '',
                          unitPrice: sub.price,
                          currency: srv.currency || 'INR',
                          duration: sub.duration || '',
                          maxQuantity: sub.maxQuantity || 10,
                          isAvailable: sub.isBookable,
                          unavailableLabel: sub.price === null ? 'Soon' : 'Unavailable',
                        };
                        const key = getLineKey(srv._id, 'base', subId);
                        const cartEntry = cartItems.find(
                          (ci) => getLineKey(ci.serviceId, ci.variantId, ci.subServiceId) === key
                        );
                        return (
                          <ServiceVariantRow
                            key={key}
                            option={opt}
                            quantity={cartEntry?.quantity || 0}
                            disabled={cartLocked}
                            onAdd={() =>
                              handleAddOption(
                                srv,
                                {
                                  ...opt,
                                  subServiceTitle: sub.title,
                                  variantTitle: '',
                                  leafName: sub.title,
                                },
                                subId
                              )
                            }
                            onIncrement={() => incrementItem(key)}
                            onDecrement={() => decrementItem(key)}
                          />
                        );
                      })}
                    </div>
                  );
                }

                const options = getSelectableOptions(srv);
                return (
                  <div key={srv._id} className="sn-subservices-group">
                    {(subServices.length > 1 || options.length > 1) && (
                      <h3 className="sn-subservices-group-title">{srv.title}</h3>
                    )}
                    {options.map((opt) => {
                      const displayOpt =
                        opt.variantName === 'Standard service'
                          ? { ...opt, variantName: srv.title, description: opt.description || srv.description || '' }
                          : opt;
                      const key = getLineKey(srv._id, opt.variantId, opt.subServiceId);
                      const cartEntry = cartItems.find(
                        (ci) => getLineKey(ci.serviceId, ci.variantId, ci.subServiceId) === key
                      );
                      const qty = cartEntry?.quantity || 0;

                      return (
                        <ServiceVariantRow
                          key={key}
                          option={displayOpt}
                          quantity={qty}
                          disabled={cartLocked}
                          onAdd={() => handleAddOption(srv, opt)}
                          onIncrement={() => incrementItem(key)}
                          onDecrement={() => decrementItem(key)}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </>
          )}
        </div>

        <div className="sn-drawer-footer sn-subservices-footer">
          <Link to={categoryPath} className="sn-btn sn-btn--outline sn-btn--sm" onClick={onClose}>
            View full category <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="sn-btn sn-btn--primary sn-btn--sm"
            onClick={() => {
              onClose();
              openDrawer();
            }}
          >
            View cart
          </button>
        </div>
      </div>
    </div>
  );
};

export default SubServicesDrawer;
