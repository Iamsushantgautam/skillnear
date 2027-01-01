import React from 'react';
import { AlertCircle } from 'lucide-react';
import {
  formatAdminApiError,
  extractAdminFieldErrors,
  buildErrorSummary,
} from '../utils/adminErrors';

export { formatAdminApiError, buildErrorSummary };

export const clearFieldError = (errors = {}, field) => {
  if (!field || !errors?.[field]) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
};

export const focusFirstInvalidField = (errors = {}, fieldIdMap = {}) => {
  const firstKey = Object.keys(errors || {}).find((k) => Boolean(errors[k]));
  if (!firstKey) return;
  const id = fieldIdMap[firstKey] || firstKey;
  const el =
    document.getElementById(id) ||
    document.querySelector(`[data-field="${firstKey}"]`) ||
    document.querySelector(`[name="${firstKey}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  window.requestAnimationFrame(() => el.focus?.({ preventScroll: true }));
};

export const extractApiFieldErrors = extractAdminFieldErrors;

export const FormErrorSummary = ({ error = '', fieldErrors = {}, fieldLabels = {}, className = '' }) => {
  const text = buildErrorSummary(fieldErrors, error, fieldLabels);
  if (!text) return null;
  return (
    <div
      role="alert"
      className={['sn-field-error', className].filter(Boolean).join(' ')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 12.5,
        fontWeight: 500,
        lineHeight: 1.35,
      }}
    >
      <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span>{text}</span>
    </div>
  );
};

export const FieldError = ({ id, error, className = '' }) => {
  if (!error) return null;
  return (
    <span
      id={id}
      role="alert"
      className={['sn-field-error', className].filter(Boolean).join(' ')}
    >
      {error}
    </span>
  );
};

export const FormField = ({
  id,
  label,
  required = false,
  error = '',
  hint = '',
  className = '',
  children,
}) => (
  <div className={['form-field', className].filter(Boolean).join(' ')}>
    {label && (
      <label htmlFor={id} className="form-label">
        {label}
        {required && <span className="sn-field-required" aria-hidden="true"> *</span>}
      </label>
    )}
    {children}
    {error ? (
      <FieldError id={id ? `${id}-err` : undefined} error={error} />
    ) : hint ? (
      <span className="form-hint">{hint}</span>
    ) : null}
  </div>
);

export default FormField;
