import React, { useState } from 'react';
import ServiceGroupTile from './ServiceGroupTile';
import { SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const MAX_GRID_TILES = 9;

const ServiceGroupSelector = ({
  groups = [],
  activeGroupId,
  onSelect,
  loading,
  placeholderCount = 6,
}) => {
  const isLoading = useSkeleton(loading);
  const [expanded, setExpanded] = useState(false);

  if (isLoading) {
    return (
      <div className="cat-selector sn-skel-card--loading" aria-hidden="true">
        <div className="cat-selector__head">
          <SkeletonText loading width="52%" height={15} />
        </div>
        <div className="cat-selector__grid">
          {Array.from({ length: placeholderCount }).map((_, idx) => (
            <ServiceGroupTile key={idx} loading />
          ))}
        </div>
      </div>
    );
  }

  if (groups.length === 0) return null;

  const regularGroups = groups.filter((g) => !g.isConsultation);
  const consultationGroups = groups.filter((g) => g.isConsultation);
  const maxRegularWhenCollapsed = Math.max(1, MAX_GRID_TILES - 1 - consultationGroups.length);
  const hasOverflow = regularGroups.length > maxRegularWhenCollapsed + 1;
  const visibleRegular =
    expanded || !hasOverflow ? regularGroups : regularGroups.slice(0, maxRegularWhenCollapsed);
  const remaining = regularGroups.length - maxRegularWhenCollapsed;

  return (
    <nav className="cat-selector" aria-label="Select a service">
      <div className="cat-selector__head">
        <h2 className="cat-selector__title">Select a service</h2>
      </div>

      <div className="cat-selector__grid">
        {visibleRegular.map((group) => (
          <ServiceGroupTile
            key={group.serviceGroupId}
            group={group}
            isActive={activeGroupId === group.serviceGroupId}
            onSelect={onSelect}
          />
        ))}

        {hasOverflow && !expanded && (
          <button
            type="button"
            className="cat-group-tile cat-group-tile--more"
            onClick={() => setExpanded(true)}
          >
            <span className="cat-group-tile__media cat-group-tile__media--more">
              +{remaining} more
            </span>
          </button>
        )}

        {consultationGroups.map((group) => (
          <ServiceGroupTile
            key={group.serviceGroupId}
            group={group}
            isActive={activeGroupId === group.serviceGroupId}
            onSelect={onSelect}
          />
        ))}
      </div>

      {hasOverflow && expanded && (
        <button
          type="button"
          className="cat-selector__more"
          onClick={() => setExpanded(false)}
        >
          Show less
        </button>
      )}
    </nav>
  );
};

export default ServiceGroupSelector;
