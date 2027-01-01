import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import VariantCard from './VariantCard';
import Button from '../ui/Button';
import useCartStore, { getLineKey } from '../../store/useCartStore';

const VariantSelector = ({
  subService,
  serviceGroup,
  cartItems,
  onAddVariant,
  onIncrement,
  onDecrement,
  onClose,
  renderVariantExtra = null,
  carousel = false,
}) => {
  const closeBtnRef = useRef(null);
  const trackRef = useRef(null);
  useEffect(() => {
    if (!carousel || !subService || !trackRef.current) return undefined;
    const track = trackRef.current;
    track.scrollLeft = 0;
    return undefined;
  }, [carousel, subService]);
  const cartLocked = useCartStore((s) => s.cartLocked);

  useEffect(() => {
    if (!subService) return undefined;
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
  }, [subService, onClose]);

  if (!subService || !serviceGroup) return null;

  const variants = Array.isArray(subService.variants) ? subService.variants : [];

  return (
    <div
      className="cat-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Select options for ${subService.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cat-modal">
        <div className="cat-modal__head">
          <div>
            <h2 className="cat-modal__title">{subService.title}</h2>
            <p className="cat-modal__sub">
              {variants.length} {variants.length === 1 ? 'option' : 'options'} available · select one or more
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="cat-modal__close"
            aria-label="Close options"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="cat-modal__body">
          <div
            className={carousel ? 'cat-variant-carousel' : 'cat-variant-grid'}
            ref={carousel ? trackRef : undefined}
            role={carousel ? 'region' : undefined}
            aria-label={carousel ? 'Scrollable service options' : undefined}
            tabIndex={carousel ? 0 : undefined}
          >
            {variants.map((variant) => {
              const key = getLineKey(
                serviceGroup.serviceGroupId,
                variant.variantId,
                subService.subServiceId
              );
              const entry = cartItems.find(
                (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === key
              );
              const qty = entry?.quantity || 0;
              return (
                <VariantCard
                  key={variant.variantId}
                  variant={variant}
                  parentTitle={subService.title}
                  quantity={qty}
                  disabled={cartLocked}
                  onAdd={() => onAddVariant(serviceGroup, subService, variant)}
                  onIncrement={() => onIncrement(key)}
                  onDecrement={() => onDecrement(key)}
                  extraAction={renderVariantExtra?.(variant)}
                />
              );
            })}
          </div>
        </div>

        <div className="cat-modal__foot">
          <span className="text-small">Quantities sync live with your cart.</span>
          <Button variant="primary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
};

export default VariantSelector;
