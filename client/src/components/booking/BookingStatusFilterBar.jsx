import React from 'react';
import { BOOKING_STATUS_FILTERS } from '../../utils/bookingStatus';
import '../../styles/BookedServiceSystem.css';

/**
 * Shared canonical booking status filter bar used identically across
 * Customer website/PWA, Dashboard Desktop/Mobile, and Provider PWA.
 *
 * Exact order & labels: All | Pending | Confirmed | In Progress | Completed | Cancelled
 */
const BookingStatusFilterBar = ({
  value = 'all',
  onChange,
  counts = null,
  filters = BOOKING_STATUS_FILTERS,
  ariaLabel = 'Filter bookings by status',
  className = '',
}) => {
  return (
    <div
      className={`sn-status-tabs no-scrollbar${className ? ` ${className}` : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {filters.map((filter) => {
        const isActive = value === filter.key;
        const count =
          counts && typeof counts[filter.key] === 'number'
            ? counts[filter.key]
            : null;
        return (
          <button
            key={filter.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`sn-status-tab${isActive ? ' is-active' : ''}`}
            onClick={() => onChange?.(filter.key)}
          >
            <span>{filter.label}</span>
            {count !== null && (
              <span className="sn-status-tab__count" aria-label={`${count} bookings`}>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export default BookingStatusFilterBar;
