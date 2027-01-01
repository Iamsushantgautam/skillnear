import React, { useState } from 'react';

const getInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const Avatar = ({ src, name = 'User', size = 36, radius = 'control', className = '' }) => {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed && !String(src).includes('placeholder');

  const style = {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: radius === 'full' ? 'var(--radius-pill)' : 'var(--radius-control)',
  };

  if (showImage) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        style={style}
        className={`sn-avatar ${className}`.trim()}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className={`sn-avatar sn-avatar--fallback ${className}`.trim()}
      style={style}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
};

export default Avatar;
