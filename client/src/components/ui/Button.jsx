import React from 'react';
import { Loader2 } from 'lucide-react';

const Button = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  icon = null,
  type = 'button',
  className = '',
  children,
  ...props
}) => {
  const classes = [
    'sn-btn',
    `sn-btn--${variant}`,
    `sn-btn--${size}`,
    fullWidth ? 'sn-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 size={15} className="spin" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
};

export default Button;
