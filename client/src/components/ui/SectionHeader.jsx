import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

const SectionHeader = ({ title, subtitle, actionLabel, actionTo, onAction }) => (
  <div className="sn-section-header">
    <div className="sn-section-header-copy">
      <h2 className="sn-section-title">{title}</h2>
      {subtitle && <p className="sn-section-subtitle">{subtitle}</p>}
    </div>
    {actionLabel && actionTo && (
      <Link to={actionTo} className="sn-section-link">
        {actionLabel} <ChevronRight size={16} aria-hidden="true" />
      </Link>
    )}
    {actionLabel && !actionTo && onAction && (
      <button type="button" onClick={onAction} className="sn-section-link">
        {actionLabel} <ChevronRight size={16} aria-hidden="true" />
      </button>
    )}
  </div>
);

export default SectionHeader;
