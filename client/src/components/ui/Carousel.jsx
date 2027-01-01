import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

/**
 * Single reusable Carousel system across the SkillNear homepage.
 * Supports:
 * - variant="cards": responsive horizontal scroll-snap shelf (service cards)
 * - variant="banner": landscape promotional banner shelf
 * - variant="hero": single-slide hero promotional banner with dots & autoplay
 */
const Carousel = ({
  children,
  variant = 'cards',
  ariaLabel = 'Carousel',
  autoplay = false,
  autoplayInterval = 6500,
  showArrows = true,
  showDots = false,
  onSlideChange = null,
  className = '',
}) => {
  const items = React.Children.toArray(children);
  const trackRef = useRef(null);
  const touchStartX = useRef(null);

  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const isHeroMode = variant === 'hero';
  const count = items.length;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el || isHeroMode) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft < maxScroll - 4);
  }, [isHeroMode]);

  useEffect(() => {
    if (isHeroMode) return undefined;
    updateScrollState();
    const el = trackRef.current;
    if (!el) return undefined;

    const handleScroll = () => updateScrollState();
    el.addEventListener('scroll', handleScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateScrollState);

    return () => {
      el.removeEventListener('scroll', handleScroll);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [isHeroMode, count, updateScrollState]);

  const goToHeroSlide = useCallback(
    (nextIndex) => {
      if (count <= 0) return;
      const normalized = ((nextIndex % count) + count) % count;
      setActiveIndex(normalized);
      onSlideChange?.(normalized);
    },
    [count, onSlideChange]
  );

  const scrollByStep = useCallback(
    (direction) => {
      if (isHeroMode) {
        goToHeroSlide(activeIndex + direction);
        return;
      }
      const el = trackRef.current;
      if (!el) return;
      const step = Math.max(240, Math.floor(el.clientWidth * 0.82));
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (direction > 0 && el.scrollLeft >= maxScroll - 4 && autoplay) {
        el.scrollTo({ left: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      } else {
        el.scrollBy({ left: direction * step, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      }
    },
    [isHeroMode, goToHeroSlide, activeIndex, autoplay, prefersReducedMotion]
  );

  // Autoplay strictly for promotional banners when enabled & allowed
  useEffect(() => {
    if (!autoplay || count <= 1 || isPaused || isHovered || prefersReducedMotion) {
      return undefined;
    }
    const id = window.setInterval(() => {
      scrollByStep(1);
    }, autoplayInterval);
    return () => window.clearInterval(id);
  }, [autoplay, count, isPaused, isHovered, prefersReducedMotion, autoplayInterval, scrollByStep]);

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      scrollByStep(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      scrollByStep(1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (isHeroMode) goToHeroSlide(0);
      else trackRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (e.key === 'End') {
      e.preventDefault();
      if (isHeroMode) goToHeroSlide(Math.max(0, count - 1));
      else if (trackRef.current) {
        trackRef.current.scrollTo({ left: trackRef.current.scrollWidth, behavior: 'smooth' });
      }
    }
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (!isHeroMode || touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX === 'number') {
      const delta = endX - touchStartX.current;
      if (Math.abs(delta) >= 40) scrollByStep(delta < 0 ? 1 : -1);
    }
    touchStartX.current = null;
  };

  if (count === 0) return null;

  const safeIndex = activeIndex < count ? activeIndex : 0;

  return (
    <div
      className={`sn-carousel sn-carousel--${variant} ${className}`}
      role="region"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={() => setIsHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {isHeroMode ? (
        <div className="sn-carousel-hero-stage">{items[safeIndex]}</div>
      ) : (
        <div ref={trackRef} className={`sn-carousel-track sn-carousel-track--${variant} no-scrollbar`}>
          {items.map((child, idx) => (
            <div key={child.key ?? idx} className={`sn-carousel-item sn-carousel-item--${variant}`}>
              {child}
            </div>
          ))}
        </div>
      )}

      {showArrows && count > 1 && (isHeroMode || canPrev) && (
        <button
          type="button"
          className="sn-carousel-arrow sn-carousel-arrow--prev"
          aria-label={`Previous slide in ${ariaLabel}`}
          onClick={() => scrollByStep(-1)}
        >
          <ChevronLeft size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}

      {showArrows && count > 1 && (isHeroMode || canNext) && (
        <button
          type="button"
          className="sn-carousel-arrow sn-carousel-arrow--next"
          aria-label={`Next slide in ${ariaLabel}`}
          onClick={() => scrollByStep(1)}
        >
          <ChevronRight size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}

      {(autoplay || (showDots && isHeroMode)) && count > 1 && (
        <div className={isHeroMode ? 'sn-carousel-hud sn-carousel-hud--overlay' : 'sn-carousel-hud sn-carousel-hud--inline'}>
          {autoplay && (
            <button
              type="button"
              className="sn-carousel-pause"
              onClick={() => setIsPaused((prev) => !prev)}
              aria-pressed={isPaused}
              aria-label={isPaused ? `Resume ${ariaLabel} autoplay` : `Pause ${ariaLabel} autoplay`}
            >
              {isPaused ? (
                <Play size={11} fill="currentColor" aria-hidden="true" />
              ) : (
                <Pause size={11} fill="currentColor" aria-hidden="true" />
              )}
            </button>
          )}
          {showDots && isHeroMode && (
            <div className="sn-carousel-dots" role="tablist" aria-label={`${ariaLabel} slides`}>
              {items.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`Slide ${idx + 1} of ${count}`}
                  className={`sn-carousel-dot${idx === safeIndex ? ' is-active' : ''}`}
                  onClick={() => goToHeroSlide(idx)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Carousel;
