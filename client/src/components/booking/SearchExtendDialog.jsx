import React, { useEffect } from 'react';
import { Clock } from 'lucide-react';
import '../../styles/ProviderFinding.css';

const SearchExtendDialog = ({
  open,
  extending = false,
  cancelling = false,
  extensionDurationLabel = '2 minutes',
  extensionsRemaining = 1,
  maxExtensions = 2,
  decisionCountdownLabel = '',
  onExtend,
  onCancel,
}) => {
  const busy = extending || cancelling;

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) {
        // Do not auto-cancel silently on Escape; leave explicit choice on screen
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy]);

  if (!open) return null;

  return (
    <div
      className="pfind-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="search-extend-title"
      aria-describedby="search-extend-desc"
    >
      <div className="pfind-dialog">
        <div className="pfind-extend-head">
          <div className="pfind-extend-icon" aria-hidden="true">
            <Clock size={22} />
          </div>
          <h2 id="search-extend-title" className="pfind-dialog__title">
            No provider found yet
          </h2>
        </div>

        <p id="search-extend-desc" className="pfind-dialog__desc">
          Would you like to search for a little longer?
        </p>

        <div className="pfind-extend-meta">
          <div className="pfind-extend-meta__row">
            <span>Additional time</span>
            <strong>+{extensionDurationLabel}</strong>
          </div>
          {maxExtensions > 0 && (
            <div className="pfind-extend-meta__row">
              <span>Extensions left</span>
              <strong>
                {extensionsRemaining} of {maxExtensions}
              </strong>
            </div>
          )}
          {decisionCountdownLabel && (
            <div className="pfind-extend-meta__row">
              <span>Auto-cancels in</span>
              <strong className="pfind-mono">{decisionCountdownLabel}</strong>
            </div>
          )}
        </div>

        <div className="pfind-dialog__actions">
          <button
            type="button"
            className="pfind-dialog__extend"
            disabled={busy}
            onClick={onExtend}
          >
            {extending ? 'Extending search…' : `Extend Search (+${extensionDurationLabel})`}
          </button>
          <button
            type="button"
            className="pfind-dialog__cancel-alt"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelling ? 'Cancelling…' : 'Cancel Booking'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SearchExtendDialog;
