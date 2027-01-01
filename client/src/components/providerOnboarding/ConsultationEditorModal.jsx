import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import { FieldError } from '../ui/FormField';

/**
 * Shared Consultation Add/Edit Modal — portaled to document.body outside any parent form.
 * Zero nested form markup; all buttons are explicit type="button".
 */
const ConsultationEditorModal = ({
  open = false,
  isEdit = false,
  categoryName = '',
  subtitle = '',
  eligibleProfessions = [],
  categoryOptions = [],
  draft = { professionId: '', categoryId: '', feeInr: '99', description: '', enabled: true },
  setDraft,
  professionError = '',
  categoryError = '',
  feeError = '',
  submitError = '',
  saving = false,
  onClearProfessionError,
  onClearCategoryError,
  onClearFeeError,
  onClose,
  onSave,
}) => {
  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (!saving) onSave?.(e);
    }
  };

  const resolvedSubtitle =
    subtitle ||
    (categoryName
      ? `On-site inspection & estimate for ${categoryName} (one per verified profession).`
      : 'One consultation per verified profession.');

  const node = (
    <div
      className="po-modal-overlay"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !saving) onClose?.();
      }}
    >
      <div
        className="po-modal po-modal--sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="po-consult-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="po-modal__head">
          <div>
            <h3 id="po-consult-modal-title" className="po-modal__title">
              {isEdit ? 'Edit Consultation' : 'Add Consultation'}
            </h3>
            <p className="po-modal__sub">{resolvedSubtitle}</p>
          </div>
          <Button
            type="button"
            variant="icon"
            size="sm"
            disabled={saving}
            aria-label="Close consultation modal"
            icon={<X size={16} aria-hidden="true" />}
            onClick={(e) => {
              e.stopPropagation();
              onClose?.();
            }}
          />
        </div>

        <div className="po-modal__form">
          <div className="po-modal__body">
            <div className="dash-field">
              <label htmlFor="po-consult-profession" className="po-mini-label">
                Profession *
              </label>
              <Dropdown
                id="po-consult-profession"
                value={draft.professionId}
                placeholder={
                  eligibleProfessions.length === 0
                    ? 'No eligible verified profession available'
                    : 'Select your verified profession'
                }
                disabled={saving || eligibleProfessions.length === 0}
                options={eligibleProfessions.map((p) => ({
                  value: String(p._id),
                  label: p.name,
                }))}
                error={professionError}
                onChange={(val) => {
                  setDraft((prev) => ({
                    ...prev,
                    professionId: String(val || ''),
                    categoryId: '',
                  }));
                  onClearProfessionError?.();
                }}
              />
              {eligibleProfessions.length === 0 && !professionError && (
                <FieldError
                  id="po-consult-prof-info"
                  error="Profession verification or consultation role mapping is required before offering this consultation."
                />
              )}
            </div>

            {categoryOptions.length > 1 && (
              <div className="dash-field">
                <label htmlFor="po-consult-category" className="po-mini-label">
                  Category *
                </label>
                <Dropdown
                  id="po-consult-category"
                  value={draft.categoryId || ''}
                  placeholder="Select category"
                  disabled={saving}
                  options={categoryOptions.map((c) => ({
                    value: String(c._id),
                    label: c.name,
                  }))}
                  error={categoryError}
                  onChange={(val) => {
                    setDraft((prev) => ({ ...prev, categoryId: String(val || '') }));
                    onClearCategoryError?.();
                  }}
                />
              </div>
            )}

            <div className="dash-field">
              <label htmlFor="po-consult-fee" className="po-mini-label">
                Consultation fee (₹)
              </label>
              <input
                id="po-consult-fee"
                type="number"
                min="0"
                max="50000"
                step="1"
                disabled={saving}
                className={`dash-input${feeError ? ' is-invalid' : ''}`}
                value={draft.feeInr}
                placeholder="99"
                aria-invalid={Boolean(feeError)}
                aria-describedby={feeError ? 'po-consult-fee-err' : undefined}
                onKeyDown={handleInputKeyDown}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, feeInr: e.target.value }));
                  onClearFeeError?.();
                }}
              />
              <FieldError id="po-consult-fee-err" error={feeError} />
              <span className="po-modal__hint">Enter 0 to offer a free inspection visit.</span>
            </div>

            <div className="dash-field">
              <label htmlFor="po-consult-desc" className="po-mini-label">
                What&apos;s included (optional)
              </label>
              <input
                id="po-consult-desc"
                type="text"
                maxLength={240}
                disabled={saving}
                className="dash-input"
                value={draft.description}
                placeholder="On-site inspection & estimate"
                onKeyDown={handleInputKeyDown}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </div>

            {isEdit && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  color: '#202020',
                  cursor: saving ? 'default' : 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={draft.enabled !== false}
                  disabled={saving}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                />
                <span>Active for new bookings</span>
              </label>
            )}

            {submitError && (
              <div className="dash-revision-note" role="alert">
                {submitError}
              </div>
            )}
          </div>

          <div className="po-modal__foot">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={saving}
              onClick={(e) => {
                e.stopPropagation();
                onClose?.();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="button"
              loading={saving}
              disabled={eligibleProfessions.length === 0 || saving}
              onClick={onSave}
            >
              {isEdit ? 'Save Changes' : 'Add Consultation'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};

export default ConsultationEditorModal;
