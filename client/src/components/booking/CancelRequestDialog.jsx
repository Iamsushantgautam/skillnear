import React, { useEffect, useState } from 'react';
import MobileCheckoutSheet from './MobileCheckoutSheet';
import { FieldError } from '../ui/FormField';
import {
  POST_ASSIGNMENT_CANCELLATION_REASONS,
  CUSTOM_REASON_MAX_LENGTH,
  validatePostAssignmentCancellationReason,
} from '../../utils/cancellationReasons';
import '../../styles/ProviderFinding.css';

const CancelRequestDialog = ({
  open,
  cancelling = false,
  requireReason = false,
  title = 'Cancel this booking request?',
  description = 'We will stop looking for nearby providers for this request immediately. You can place a new request anytime.',
  onClose,
  onConfirm,
}) => {
  const [selectedCode, setSelectedCode] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!open || requireReason) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !cancelling) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, requireReason, cancelling, onClose]);

  const handleClose = () => {
    if (cancelling) return;
    setSelectedCode('');
    setCustomReason('');
    setValidationError('');
    onClose?.();
  };

  if (!open) return null;

  if (requireReason) {
    const check = validatePostAssignmentCancellationReason({
      reasonCode: selectedCode,
      customReason,
    });
    const isOther = selectedCode === 'OTHER';

    const handleConfirmAssigned = () => {
      if (cancelling) return;
      if (!check.valid) {
        setValidationError(check.message);
        return;
      }
      setValidationError('');
      onConfirm?.({
        reasonCode: check.reasonCode,
        customReason: check.customReason,
      });
    };

    return (
      <MobileCheckoutSheet
        open={open}
        desktopDialog
        title="Why are you cancelling?"
        subtitle="Select a reason before confirming cancellation"
        onClose={handleClose}
        footer={
          <>
            <button
              type="button"
              className="pfind-dialog__keep"
              disabled={cancelling}
              onClick={handleClose}
            >
              Keep booking
            </button>
            <button
              type="button"
              className="pfind-dialog__confirm"
              disabled={cancelling || !check.valid}
              onClick={handleConfirmAssigned}
            >
              {cancelling ? 'Cancelling…' : 'Confirm cancellation'}
            </button>
          </>
        }
      >
        <div className="pfind-reason-list" role="radiogroup" aria-label="Cancellation reason">
          {POST_ASSIGNMENT_CANCELLATION_REASONS.map((opt) => {
            const isSelected = selectedCode === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={cancelling}
                className={`pfind-reason-opt${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  setSelectedCode(opt.code);
                  setValidationError('');
                }}
              >
                <span
                  className={`pfind-reason-radio${isSelected ? ' is-selected' : ''}`}
                  aria-hidden="true"
                />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {isOther && (
          <div className="pfind-reason-custom">
            <label htmlFor="pfind-cancel-custom-reason" className="pfind-reason-custom__label">
              Please specify your reason *
            </label>
            <textarea
              id="pfind-cancel-custom-reason"
              aria-invalid={Boolean(validationError)}
              aria-describedby={validationError ? 'pfind-cancel-reason-err' : undefined}
              className={`pfind-reason-textarea${validationError ? ' is-invalid' : ''}`}
              rows={3}
              maxLength={CUSTOM_REASON_MAX_LENGTH}
              placeholder="Write your cancellation reason…"
              disabled={cancelling}
              value={customReason}
              onChange={(e) => {
                setCustomReason(e.target.value);
                if (validationError) setValidationError('');
              }}
            />
            <FieldError id="pfind-cancel-reason-err" error={validationError} />
            <div className="pfind-reason-count">
              {customReason.trim().length} / {CUSTOM_REASON_MAX_LENGTH}
            </div>
          </div>
        )}

        {!isOther && <FieldError id="pfind-cancel-reason-err" error={validationError} />}
      </MobileCheckoutSheet>
    );
  }

  return (
    <div
      className="pfind-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-req-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !cancelling) handleClose();
      }}
    >
      <div className="pfind-dialog">
        <h2 id="cancel-req-title" className="pfind-dialog__title">
          {title}
        </h2>
        <p className="pfind-dialog__desc">{description}</p>
        <div className="pfind-dialog__actions">
          <button
            type="button"
            className="pfind-dialog__confirm"
            disabled={cancelling}
            onClick={() => onConfirm?.({})}
          >
            {cancelling ? 'Cancelling…' : 'Yes, cancel request'}
          </button>
          <button
            type="button"
            className="pfind-dialog__keep"
            disabled={cancelling}
            onClick={handleClose}
          >
            Keep searching
          </button>
        </div>
      </div>
    </div>
  );
};

export default CancelRequestDialog;
