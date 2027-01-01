import React from 'react';
import { Link } from 'react-router-dom';

const PromotionalBanner = ({ image, alt, to, priority = false }) => (
  <Link to={to} className="sn-promo-banner" aria-label={alt}>
    <img
      src={image}
      alt={alt}
      width="1024"
      height="512"
      className="sn-promo-banner-img"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
    />
  </Link>
);

export default PromotionalBanner;
