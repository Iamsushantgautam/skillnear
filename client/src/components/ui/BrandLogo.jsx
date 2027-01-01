import React from 'react';
import './BrandLogo.css';

export const BRAND_LOGO_SRC = `${import.meta.env.BASE_URL}logo.svg`;

/**
 * Single reusable official SkillNear brand logo referencing public/logo.svg.
 * Preserves original aspect ratio, artwork, and colors across light & dark surfaces.
 */
const BrandLogo = ({
  size = 36,
  alt = 'SkillNear',
  className = '',
  surface = 'light',
  decoding = 'async',
  fetchPriority,
  ariaHidden = false,
  style,
}) => {
  const classes = [
    'sn-brand-logo',
    surface === 'dark' ? 'sn-brand-logo--on-dark' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <img
      src={BRAND_LOGO_SRC}
      alt={ariaHidden ? '' : alt}
      aria-hidden={ariaHidden || undefined}
      width={size}
      height={size}
      decoding={decoding}
      fetchPriority={fetchPriority}
      className={classes}
      style={style}
    />
  );
};

export default BrandLogo;
