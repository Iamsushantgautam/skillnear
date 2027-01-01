import React, { useEffect } from 'react';
import { X } from 'lucide-react';

const SettingsBottomSheet = ({ isOpen, onClose, title, children }) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="sn-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="sn-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Options'}
      >
        <div className="sn-sheet-handle" aria-hidden="true" />
        <div className="sn-sheet-header">
          <h3 className="sn-sheet-title">{title}</h3>
          <button
            type="button"
            className="sn-sheet-close"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="sn-sheet-body">{children}</div>
      </div>
    </div>
  );
};

export default SettingsBottomSheet;
