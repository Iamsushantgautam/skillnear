import React from 'react';
import ServiceCard from '../services/ServiceCard';
import { LoadingBoundary } from './Skeleton';

/**
 * Reuses the real ServiceCard inside LoadingBoundary instead of a duplicate
 * handcrafted skeleton card layout.
 */
export const ServiceCardSkeleton = ({ variant = 'grid' }) => (
  <ServiceCard variant={variant} loading />
);

const LoadingSkeleton = ({ count = 6, variant = 'grid', label = 'Loading services' }) => (
  <LoadingBoundary
    loading
    label={label}
    className={variant === 'row' || variant === 'list' ? 'sn-srv-list' : 'sn-srv-grid'}
  >
    {Array.from({ length: count }).map((_, idx) => (
      <ServiceCard key={idx} variant={variant === 'list' ? 'row' : variant} loading />
    ))}
  </LoadingBoundary>
);

export default LoadingSkeleton;
