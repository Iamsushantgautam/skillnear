import React, { useEffect, useRef, useState } from 'react';

/**
 * Lightweight IntersectionObserver reveal wrapper for smooth 60fps scroll entrances.
 * Animates only opacity and transform; reveals immediately if reduced motion is preferred.
 */
const RevealOnScroll = ({ children, delay = 0, className = '', immediate = false }) => {
  const ref = useRef(null);
  const [visible, setVisible] = useState(() => {
    if (immediate) return true;
    if (typeof window === 'undefined') return true;
    return (
      !('IntersectionObserver' in window) ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
  });

  useEffect(() => {
    if (visible || !ref.current) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div
      ref={ref}
      className={`sn-reveal${visible ? ' is-visible' : ''}${className ? ` ${className}` : ''}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
};

export default RevealOnScroll;
