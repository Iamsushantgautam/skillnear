import React from 'react';
import ServiceCard from './ServiceCard';

const ServiceList = ({
  services,
  variant = 'grid',
  columns = 3,
  favorites = [],
  onToggleFavorite,
}) => {
  const containerClass =
    variant === 'row'
      ? 'sn-srv-list'
      : columns === 4
      ? 'sn-srv-grid sn-srv-grid--four'
      : 'sn-srv-grid';

  return (
    <div className={containerClass}>
      {services.map((srv) => (
        <ServiceCard
          key={srv._id}
          service={srv}
          variant={variant}
          isFavorite={favorites.includes(srv._id)}
          onToggleFavorite={onToggleFavorite}
        />
      ))}
    </div>
  );
};

export default ServiceList;
