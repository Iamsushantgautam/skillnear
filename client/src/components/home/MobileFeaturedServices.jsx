import React from 'react';
import { Link } from 'react-router-dom';

const MobileFeaturedServices = ({ items = [] }) => {
  if (!items.length) return null;

  return (
    <div className="hp-mobile-featured-wrap" aria-label="Featured services">
      <div className="hp-mobile-featured no-scrollbar">
        {items.map((item) => (
          <Link key={item.id} to={item.to} className="hp-featured-tile">
            <div className="hp-featured-tile-img-wrap">
              <img
                src={item.image}
                alt={item.alt}
                width="120"
                height="96"
                className="hp-featured-tile-img"
                loading="lazy"
              />
            </div>
            <span className="hp-featured-tile-label">{item.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
};

export default MobileFeaturedServices;
