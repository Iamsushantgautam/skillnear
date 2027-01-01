import React, { useEffect, useRef, useId } from 'react';
import { X } from 'lucide-react';
import Button from './Button';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const Modal = ({ title, onClose, children, size = 'md' }) => {
  const sheetRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prevFocused = document.activeElement;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const nodes = [...sheetRef.current.querySelectorAll(FOCUSABLE)].filter(
          (n) => n.offsetParent !== null
        );
        if (nodes.length === 0) return;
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
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheetRef} className={`modal-sheet modal-sheet--${size}`}>
        <div className="modal-sheet__header">
          <h2 id={titleId} className="modal-sheet__title">{title}</h2>
          <Button
            variant="icon"
            title="Close dialog"
            onClick={onClose}
            icon={<X size={18} strokeWidth={1.5} />}
          />
        </div>
        <div className="modal-sheet__body">{children}</div>
      </div>
    </div>
  );
};

export default Modal;
