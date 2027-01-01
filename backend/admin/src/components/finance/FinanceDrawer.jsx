import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import Button from '../Button';

const FinanceDrawer = ({ title, subtitle = '', onClose, actions = null, children, wide = false }) => {
  const titleId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prevFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, []);

  return (
    <div
      className="fin-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`fin-drawer${wide ? ' fin-drawer--wide' : ''}`}>
        <div className="fin-drawer__head">
          <div className="fin-drawer__title-wrap">
            <h2 id={titleId} className="fin-drawer__title">{title}</h2>
            {subtitle && <div className="fin-drawer__sub mono">{subtitle}</div>}
          </div>
          <div className="fin-drawer__head-actions">
            {actions}
            <Button
              variant="icon"
              title="Close drawer"
              onClick={onClose}
              icon={<X size={18} strokeWidth={1.6} />}
            />
          </div>
        </div>
        <div className="fin-drawer__body">{children}</div>
      </div>
    </div>
  );
};

export default FinanceDrawer;
