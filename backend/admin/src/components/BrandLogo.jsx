import React from 'react';

export const BRAND_LOGO_SRC = `${import.meta.env.BASE_URL}logo.svg`;

/**
 * Shared SkillNear Admin brand logo referencing public/logo.svg (mirrored from client/public/logo.svg).
 */
const BrandLogo = ({
  size = 32,
  alt = 'SkillNear',
  className = '',
  surface = 'light',
  style,
}) => {
  const onDarkStyle =
    surface === 'dark'
      ? { backgroundColor: '#ffffff', borderRadius: 8, padding: 3, boxSizing: 'border-box' }
      : null;

  return (
    <img
      src={BRAND_LOGO_SRC}
      alt={alt}
      width={size}
      height={size}
      decoding="async"
      className={className}
      style={{
        display: 'block',
        aspectRatio: '1 / 1',
        objectFit: 'contain',
        flexShrink: 0,
        ...onDarkStyle,
        ...style,
      }}
    />
  );
};

export default BrandLogo;
