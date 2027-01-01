import React from 'react';
import ServiceCategoryTile from './ServiceCategoryTile';
import { getCategoryPath } from '../../utils/catalog';
import { getCategoryIcon } from '../../utils/heroMedia';

const ServiceCategoryGrid = ({
  categories = [],
  useHeroIcons = false,
  includeAllTile = false,
  className = '',
}) => (
  <div className={`sn-cat-grid ${className}`}>
    {categories.map((cat) => {
      const matchedIcon = useHeroIcons ? getCategoryIcon(cat.name, cat.categoryId) : null;
      return (
        <ServiceCategoryTile
          key={cat.categoryId}
          name={cat.name}
          image={matchedIcon || cat.image}
          isIcon={Boolean(matchedIcon)}
          to={getCategoryPath(cat.categoryId)}
        />
      );
    })}
    {includeAllTile && (
      <ServiceCategoryTile
        name="All services"
        to="/"
        isAllServices
        className="sn-cat-tile--all-mobile"
      />
    )}
  </div>
);

export default ServiceCategoryGrid;
