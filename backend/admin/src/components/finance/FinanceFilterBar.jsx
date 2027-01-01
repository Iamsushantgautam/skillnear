import React from 'react';
import { Search } from 'lucide-react';
import Button from '../Button';
import { AdminTableFilter } from '../AdminDataTable';

const FinanceFilterBar = ({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Search…',
  startDate = '',
  onStartDateChange,
  endDate = '',
  onEndDateChange,
  filters = null,
  actions = null,
  hasActiveFilters = false,
  onClear,
  compactFilters = false,
}) => (
  <div className="toolbar fin-toolbar">
    <div className="fin-toolbar__controls">
      {onSearchChange && (
        <div className="search-wrap fin-toolbar__search">
          <Search size={15} strokeWidth={1.6} className="search-wrap__icon" aria-hidden="true" />
          <input
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            className="input-field input-field--search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      )}
      {compactFilters ? (
        <AdminTableFilter active={hasActiveFilters} onClear={onClear}>
          {filters}
          {onStartDateChange && <input type="date" aria-label="From date" className="input-field fin-toolbar__date" value={startDate} onChange={e => onStartDateChange(e.target.value)} />}
          {onEndDateChange && <input type="date" aria-label="To date" className="input-field fin-toolbar__date" value={endDate} onChange={e => onEndDateChange(e.target.value)} />}
        </AdminTableFilter>
      ) : (<>
      {filters}
      {onStartDateChange && (
        <input
          type="date"
          aria-label="From date"
          className="input-field fin-toolbar__date"
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
        />
      )}
      {onEndDateChange && (
        <input
          type="date"
          aria-label="To date"
          className="input-field fin-toolbar__date"
          value={endDate}
          onChange={(e) => onEndDateChange(e.target.value)}
        />
      )}
      {hasActiveFilters && onClear && (
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      )}
      </>)}
    </div>
    {actions && <div className="fin-toolbar__actions">{actions}</div>}
  </div>
);

export default FinanceFilterBar;
