import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Carousel from '../ui/Carousel';

/**
 * Hero promotional carousel powered by the single shared Carousel component.
 */
const PromotionalCarousel = ({ slides = [], onSlideChange = null }) => {
  if (!slides.length) return null;

  return (
    <Carousel
      variant="hero"
      ariaLabel="Featured highlights"
      autoplay
      showArrows
      showDots
      onSlideChange={onSlideChange}
    >
      {slides.map((slide, idx) => {
        const isLightText = slide.textTone === 'light';
        return (
          <div
            key={slide.id}
            className={`hp-slide ${isLightText ? 'hp-slide--light' : 'hp-slide--dark'}`}
            style={{ backgroundColor: slide.bg }}
          >
            <div className="hp-slide-copy">
              <span className="hp-slide-eyebrow">{slide.eyebrow}</span>
              <h2 className="hp-slide-headline">{slide.headline}</h2>
              <p className="hp-slide-subtitle">{slide.subtitle}</p>
              <Link to={slide.to} className="hp-slide-cta">
                <span>{slide.cta}</span>
                <ArrowRight size={14} strokeWidth={2.2} aria-hidden="true" />
              </Link>
            </div>

            <div className="hp-slide-media">
              <img
                src={slide.image}
                alt={slide.imageAlt}
                width="640"
                height="420"
                className="hp-slide-img"
                loading={idx === 0 ? 'eager' : 'lazy'}
                fetchPriority={idx === 0 ? 'high' : 'auto'}
              />
              <span
                className="hp-slide-fade"
                style={{
                  background: `linear-gradient(90deg, ${slide.bg} 0%, transparent 100%)`,
                }}
                aria-hidden="true"
              />
            </div>
          </div>
        );
      })}
    </Carousel>
  );
};

export default PromotionalCarousel;
