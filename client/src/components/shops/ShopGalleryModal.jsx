import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import './ShopFormModal.css';

const ShopGalleryModal = ({ shop, initialIndex = 0, onClose }) => {
  const images = Array.isArray(shop?.images) ? shop.images.filter(Boolean) : [];
  const [activeIndex, setActiveIndex] = useState(
    initialIndex >= 0 && initialIndex < images.length ? initialIndex : 0
  );

  useEffect(() => {
    if (!shop) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
      if (e.key === 'ArrowRight' && images.length > 1) {
        setActiveIndex((prev) => (prev + 1) % images.length);
      }
      if (e.key === 'ArrowLeft' && images.length > 1) {
        setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [shop, images.length, onClose]);

  if (!shop || images.length === 0) return null;

  const currentUrl = images[activeIndex] || images[0];

  return (
    <div
      className="sgm-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${shop.title} photos`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="sgm-dialog">
        <div className="sgm-head">
          <div>
            <h2 className="sgm-title">{shop.title}</h2>
            <p className="sgm-sub">
              {activeIndex + 1} / {images.length}
            </p>
          </div>
          <button
            type="button"
            className="sfm-close"
            aria-label="Close gallery"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="sgm-stage">
          {images.length > 1 && (
            <button
              type="button"
              className="sgm-nav sgm-nav--prev"
              aria-label="Previous photo"
              onClick={() => setActiveIndex((prev) => (prev - 1 + images.length) % images.length)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
          )}
          <img src={currentUrl} alt={`${shop.title} photo ${activeIndex + 1}`} className="sgm-main-img" />
          {images.length > 1 && (
            <button
              type="button"
              className="sgm-nav sgm-nav--next"
              aria-label="Next photo"
              onClick={() => setActiveIndex((prev) => (prev + 1) % images.length)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          )}
        </div>

        {images.length > 1 && (
          <div className="sgm-thumbs">
            {images.map((url, idx) => (
              <button
                key={`${url}-${idx}`}
                type="button"
                className={`sgm-thumb${idx === activeIndex ? ' is-active' : ''}`}
                aria-label={`View photo ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
              >
                <img src={url} alt="" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ShopGalleryModal;
