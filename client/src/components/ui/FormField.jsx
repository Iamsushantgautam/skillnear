import React from 'react';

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
  labelClassName = '',
  children,
}) => {
  const errorId = id ? `${id}-err` : undefined;
  const hintId = id ? `${id}-hint` : undefined;

  return (
    <div className={['sn-form-field', className].filter(Boolean).join(' ')}>
      {label && (
        <label
          htmlFor={id}
          className={['sn-form-label', labelClassName].filter(Boolean).join(' ')}
        >
          {label}
          {required && <span className="sn-required" aria-hidden="true"> *</span>}
        </label>
      )}
      {children}
      {error ? (
        <FieldError id={errorId} error={error} />
      ) : hint ? (
        <span id={hintId} className="sn-field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
};

export default FormField;
