import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const MobileCheckoutSheet = ({
  open,
  title,
  subtitle = '',
  onClose,
  footer = null,
  desktopDialog = false,
  children,
}) => {
  const closeBtnRef = useRef(null);
  const prevFocusRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    prevFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 20);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      prevFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const trimmedSubtitle = String(subtitle || '').trim();

  const content = (
    <div
      className={`mco-sheet-backdrop${desktopDialog ? ' mco-sheet-backdrop--dialog' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="mco-sheet">
        <div className="mco-sheet__handle" aria-hidden="true" />
        <div className="mco-sheet__head">
          <div style={{ minWidth: 0 }}>
            <h2 className="mco-sheet__title">{title}</h2>
            {trimmedSubtitle && <p className="mco-sheet__subtitle">{trimmedSubtitle}</p>}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="mco-sheet__close"
            aria-label={`Close ${title}`}
            onClick={onClose}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="mco-sheet__body">{children}</div>

        {footer && <div className="mco-sheet__foot">{footer}</div>}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};

export default MobileCheckoutSheet;
