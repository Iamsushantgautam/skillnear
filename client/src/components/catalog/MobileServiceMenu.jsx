import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Menu, X } from 'lucide-react';
import ServiceGroupTile from './ServiceGroupTile';

const ANIMATION_MS = 250;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Mobile-only floating "Menu" pill button + animated bottom-origin overlay grid
 * displaying all API-driven service groups for the active category.
 * Reuses ServiceGroupTile directly; hidden on desktop (>820px).
 */
const MobileServiceMenu = ({
  groups = [],
  activeGroupId = '',
  categoryName = '',
  hasCartBar = false,
  onSelectGroup,
}) => {
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);
  const triggerRef = useRef(null);
  const overlayRef = useRef(null);
  const panelRef = useRef(null);
  const closeTimerRef = useRef(null);
  const openRafRef = useRef(null);
  const shouldRestoreFocusRef = useRef(false);

  const orderedGroups = useMemo(() => {
    const regular = [];
    const consultation = [];
    for (const g of Array.isArray(groups) ? groups : []) {
      if (!g) continue;
      if (g.isConsultation) consultation.push(g);
      else regular.push(g);
    }
    return [...regular, ...consultation];
  }, [groups]);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openRafRef.current) {
      window.cancelAnimationFrame(openRafRef.current);
      openRafRef.current = null;
    }
  }, []);

  const openMenu = useCallback(() => {
    clearTimers();
    shouldRestoreFocusRef.current = true;
    setRendered(true);
    if (prefersReducedMotion()) {
      setVisible(true);
      return;
    }
    openRafRef.current = window.requestAnimationFrame(() => {
      openRafRef.current = window.requestAnimationFrame(() => {
        setVisible(true);
      });
    });
  }, [clearTimers]);

  const closeMenu = useCallback(
    ({ restoreFocus = true } = {}) => {
      clearTimers();
      shouldRestoreFocusRef.current = restoreFocus;
      setVisible(false);
      if (prefersReducedMotion()) {
        setRendered(false);
        return;
      }
      closeTimerRef.current = window.setTimeout(() => {
        setRendered(false);
      }, ANIMATION_MS);
    },
    [clearTimers]
  );

  // Clean up timers on unmount
  useEffect(() => () => clearTimers(), [clearTimers]);

  // Body scroll lock, Escape handling, focus trap, and focus restoration
  useEffect(() => {
    if (!rendered) {
      if (shouldRestoreFocusRef.current) {
        shouldRestoreFocusRef.current = false;
        triggerRef.current?.focus();
      }
      return undefined;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const container = overlayRef.current;
      if (!container) return;
      const activeTile = container.querySelector('.cat-group-tile.is-active');
      const firstFocusable = activeTile || container.querySelector(FOCUSABLE_SELECTOR);
      firstFocusable?.focus();
    }, 20);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu({ restoreFocus: true });
        return;
      }
      if (e.key === 'Tab' && overlayRef.current) {
        const nodes = Array.from(overlayRef.current.querySelectorAll(FOCUSABLE_SELECTOR));
        if (nodes.length === 0) {
          e.preventDefault();
          return;
        }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [rendered, closeMenu]);

  const handleTileSelect = useCallback(
    (groupId) => {
      closeMenu({ restoreFocus: false });
      onSelectGroup?.(groupId);
    },
    [closeMenu, onSelectGroup]
  );

  if (orderedGroups.length === 0) return null;

  const overlayNode = rendered ? (
    <div
      ref={overlayRef}
      className={`cat-float-overlay${visible ? ' is-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={categoryName ? `${categoryName} service menu` : 'Service menu'}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeMenu({ restoreFocus: true });
      }}
    >
      <div
        className={`cat-float-sheet-wrap${hasCartBar ? ' has-cart' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeMenu({ restoreFocus: true });
        }}
      >
        <div
          ref={panelRef}
          className={`cat-float-panel${visible ? ' is-open' : ''}`}
        >
          <div className="cat-float-panel__head">
            <h2 className="cat-float-panel__title">
              {categoryName ? categoryName : 'Select a service'}
            </h2>
            <span className="cat-float-panel__count">
              {orderedGroups.length} {orderedGroups.length === 1 ? 'section' : 'sections'}
            </span>
          </div>
          <div className="cat-float-grid">
            {orderedGroups.map((group) => (
              <ServiceGroupTile
                key={group.serviceGroupId}
                group={group}
                isActive={activeGroupId === group.serviceGroupId}
                onSelect={handleTileSelect}
              />
            ))}
          </div>
        </div>

        <button
          type="button"
          className={`cat-float-close${visible ? ' is-open' : ''}`}
          aria-label="Close service menu"
          onClick={() => closeMenu({ restoreFocus: true })}
        >
          <X size={20} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <div className={`cat-float-trigger-wrap${hasCartBar ? ' has-cart' : ''}${rendered ? ' is-menu-open' : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          className="cat-float-trigger"
          aria-haspopup="dialog"
          aria-expanded={rendered && visible}
          aria-label="Open service menu"
          onClick={openMenu}
        >
          <Menu size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>Menu</span>
        </button>
      </div>

      {overlayNode &&
        (typeof document !== 'undefined'
          ? createPortal(overlayNode, document.body)
          : overlayNode)}
    </>
  );
};

export default MobileServiceMenu;
