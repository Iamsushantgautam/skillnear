import React, { useRef, useState, useCallback, useEffect } from 'react';
import { ChevronsRight, Check, Loader2 } from 'lucide-react';

const CONFIRM_THRESHOLD = 0.82;
const THUMB_WIDTH = 48;
const TRACK_PAD = 4;

const SlideToConfirmBooking = ({
  onConfirm,
  disabled = false,
  loading = false,
  label = 'Slide to Confirm Booking',
  disabledLabel = 'Complete details to confirm',
  loadingLabel = 'Confirming booking…',
}) => {
  const trackRef = useRef(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const maxOffsetRef = useRef(1);
  const firedRef = useRef(false);

  const [offsetPx, setOffsetPx] = useState(0);
  const [maxOffset, setMaxOffset] = useState(220);
  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const measureMaxOffset = useCallback(() => {
    const width = trackRef.current?.getBoundingClientRect().width || 280;
    const max = Math.max(1, width - THUMB_WIDTH - TRACK_PAD * 2);
    maxOffsetRef.current = max;
    setMaxOffset(max);
    return max;
  }, []);

  useEffect(() => {
    const update = () => {
      if (!trackRef.current) return;
      const rect = trackRef.current.getBoundingClientRect();
      if (rect.width > 0) {
        const max = Math.max(1, rect.width - THUMB_WIDTH - TRACK_PAD * 2);
        maxOffsetRef.current = max;
        setMaxOffset(max);
      }
    };
    const rafId = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', update);
    };
  }, []);

  const triggerConfirm = useCallback(() => {
    if (disabled || loading || firedRef.current) return;
    firedRef.current = true;
    setConfirmed(true);
    setOffsetPx(measureMaxOffset());
    Promise.resolve(onConfirm?.()).finally(() => {
      firedRef.current = false;
      setConfirmed(false);
      setOffsetPx(0);
    });
  }, [disabled, loading, measureMaxOffset, onConfirm]);

  const handlePointerDown = (e) => {
    if (disabled || loading || firedRef.current) return;
    if (e.button !== undefined && e.button !== 0) return;
    draggingRef.current = true;
    setDragging(true);
    startXRef.current = e.clientX - offsetPx;
    measureMaxOffset();
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    const next = Math.min(Math.max(0, e.clientX - startXRef.current), maxOffsetRef.current);
    setOffsetPx(next);
  };

  const finishDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    const ratio = offsetPx / maxOffsetRef.current;
    if (ratio >= CONFIRM_THRESHOLD) {
      triggerConfirm();
    } else {
      setOffsetPx(0);
    }
  }, [offsetPx, triggerConfirm]);

  const handleKeyDown = (e) => {
    if (disabled || loading) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      triggerConfirm();
    }
  };

  const maxEst = maxOffset > 1 ? maxOffset : 220;
  const progress = loading || confirmed ? 1 : Math.min(1, offsetPx / maxEst);
  const labelOpacity = loading || confirmed ? 1 : Math.max(0, 1 - progress * 1.45);
  const displayLabel = disabled
    ? disabledLabel
    : loading || confirmed
    ? loadingLabel
    : progress >= CONFIRM_THRESHOLD
    ? 'Release to confirm'
    : label;

  return (
    <div className="mco-slider-wrap">
      <div
        ref={trackRef}
        className={`mco-slider${disabled ? ' is-disabled' : ''}${loading || confirmed ? ' is-loading' : ''}`}
        role="button"
        tabIndex={disabled || loading ? -1 : 0}
        aria-disabled={disabled || loading}
        aria-busy={loading || confirmed}
        aria-label={disabled ? disabledLabel : `${label}. Press Enter or Space to confirm without sliding.`}
        onKeyDown={handleKeyDown}
      >
        <div
          className={`mco-slider__fill${dragging ? ' is-dragging' : ''}`}
          style={{ width: loading || confirmed ? '100%' : `${offsetPx + THUMB_WIDTH + TRACK_PAD}px` }}
          aria-hidden="true"
        />

        <span
          className="mco-slider__label"
          style={{ opacity: disabled ? 0.72 : labelOpacity }}
          aria-live="polite"
        >
          {displayLabel}
        </span>

        <button
          type="button"
          className={`mco-slider__thumb${dragging ? ' is-dragging' : ''}`}
          disabled={disabled || loading}
          tabIndex={-1}
          aria-hidden="true"
          style={{ transform: `translate3d(${loading || confirmed ? maxEst : offsetPx}px, 0, 0)` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
        >
          {loading || confirmed ? (
            <Loader2 size={20} className="spin" aria-hidden="true" />
          ) : progress >= CONFIRM_THRESHOLD ? (
            <Check size={20} strokeWidth={2.5} aria-hidden="true" />
          ) : (
            <ChevronsRight size={22} strokeWidth={2.3} aria-hidden="true" />
          )}
        </button>
      </div>

      {!disabled && !loading && (
        <button
          type="button"
          className="mco-slider__alt-btn"
          onClick={triggerConfirm}
        >
          Confirm without sliding
        </button>
      )}
    </div>
  );
};

export default SlideToConfirmBooking;
