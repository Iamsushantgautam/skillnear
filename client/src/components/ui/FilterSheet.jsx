import React, { useEffect, useRef } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import Button from './Button';

/**
 * Common lightweight trigger button for opening the shared FilterSheet module.
 */
export const FilterTriggerButton = ({
  onClick,
  activeCount = 0,
  label = 'Filters',
  className = '',
  'aria-expanded': ariaExpanded,
}) => (
  <button
    type="button"
    className={`sn-filter-trigger${activeCount > 0 ? ' has-active' : ''}${className ? ` ${className}` : ''}`}
    onClick={onClick}
    aria-haspopup="dialog"
    aria-expanded={ariaExpanded}
  >
    <SlidersHorizontal size={15} strokeWidth={2} aria-hidden="true" />
    <span>{label}</span>
    {activeCount > 0 && (
      <span className="sn-filter-badge" aria-label={`${activeCount} active`}>
        {activeCount}
      </span>
    )}
  </button>
);

/**
 * Single reusable bottom-up FilterSheet module used across the entire website.
 * Lightweight, smooth slide-up animation on mobile and compact bottom-aligned
 * sheet on larger screens, with Escape/backdrop dismiss and scroll lock.
 */
const FilterSheet = ({
  isOpen,
  onClose,
  title = 'Filters',
  subtitle = '',
  activeCount = 0,
  onReset = null,
  onApply = null,
  resetLabel = 'Reset',
  applyLabel = 'Apply filters',
  children,
}) => {
  const closeBtnRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleApply = () => {
    if (onApply) onApply();
    else onClose?.();
  };

  return (
    <div
      className="sn-filter-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="sn-filter-sheet">
        <span className="sn-filter-handle" aria-hidden="true" />

        <div className="sn-filter-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="sn-filter-title">
              {title}
              {activeCount > 0 && (
                <span className="sn-filter-title-count"> ({activeCount})</span>
              )}
            </h2>
            {subtitle && <p className="sn-filter-subtitle">{subtitle}</p>}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="sn-filter-close"
            aria-label="Close filters"
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <div className="sn-filter-body no-scrollbar">{children}</div>

        <div className="sn-filter-footer">
          {onReset && (
            <Button variant="outline" size="sm" onClick={onReset}>
              {resetLabel}
            </Button>
          )}
          <Button variant="primary" size="sm" fullWidth={!onReset} onClick={handleApply} className="sn-filter-apply">
            {applyLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default FilterSheet;
