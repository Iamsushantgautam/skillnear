import React from 'react';
import './Button.css';

const Button = ({
  children,
  type = 'button',
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled = false,
  active = false,
  fullWidth = false,
  icon = null,
  count = null,
  countAlert = false,
  className = '',
  title,
  ariaLabel,
  onClick,
  ...rest
}) => {
  const isDisabled = disabled || loading;
  const classes = [
    'sn-btn',
    `sn-btn--${variant}`,
    size === 'sm' ? 'sn-btn--sm' : '',
    active ? 'is-active' : '',
    loading ? 'is-loading' : '',
    fullWidth ? 'sn-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-label={ariaLabel || (variant === 'icon' ? title : undefined)}
      title={title}
      onClick={onClick}
      {...rest}
    >
      {loading ? (
        <span className="sn-btn__spinner" aria-hidden="true" />
      ) : (
        icon
      )}
      {children != null && <span>{children}</span>}
      {count != null && (
        <span className={`sn-btn__count${countAlert ? ' sn-btn__count--alert' : ''}`}>
          {count}
        </span>
      )}
    </button>
  );
};

export default Button;
