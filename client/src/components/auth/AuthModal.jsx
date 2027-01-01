import React, { useEffect, useState, useRef, useCallback } from 'react';
import { X } from 'lucide-react';
import '../../styles/AuthModal.css';

const CLOSE_DELAY_MS = 250;

const AuthModal = ({ title, wide = false, onClose, children }) => {
  const [phase, setPhase] = useState('entering');
  const closeTimerRef = useRef(null);

  const requestClose = useCallback(() => {
    setPhase((current) => {
      if (current === 'closing') return current;
      closeTimerRef.current = window.setTimeout(() => {
        onClose();
      }, CLOSE_DELAY_MS);
      return 'closing';
    });
  }, [onClose]);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setPhase('open'));
    });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [requestClose]);

  const backdropClass = [
    'auth-modal-backdrop',
    phase === 'open' ? 'is-open' : '',
    phase === 'closing' ? 'is-closing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={backdropClass}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className={`auth-modal-sheet${wide ? ' auth-modal-sheet--wide' : ''}`}>
        <div className="auth-modal-handle" aria-hidden="true" />
        <button
          type="button"
          className="auth-modal-close"
          aria-label="Close modal"
          onClick={requestClose}
        >
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>
  );
};

export default AuthModal;
