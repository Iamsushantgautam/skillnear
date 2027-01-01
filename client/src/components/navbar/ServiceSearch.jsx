import React from 'react';
import { Search } from 'lucide-react';

const ServiceSearch = ({
  id = 'service-search-input',
  value,
  onChange,
  onSubmit,
  placeholder = 'Search for a service',
  className = '',
}) => (
  <form
    role="search"
    className={`sn-service-search ${className}`}
    onSubmit={(e) => {
      e.preventDefault();
      onSubmit();
    }}
  >
    <Search size={18} strokeWidth={1.9} className="sn-service-search-icon" aria-hidden="true" />
    <label htmlFor={id} className="visually-hidden">
      {placeholder}
    </label>
    <input
      id={id}
      type="search"
      placeholder={placeholder}
      className="sn-service-search-input"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </form>
);

export default ServiceSearch;
