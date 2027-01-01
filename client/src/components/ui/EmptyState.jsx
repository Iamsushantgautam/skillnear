import React from 'react';

const EmptyState = ({ icon: Icon, title, description, action }) => (
  <div className="sn-state-box" role="status">
    {Icon && (
      <div className="sn-state-icon" aria-hidden="true">
        <Icon size={24} />
      </div>
    )}
    <h3 className="sn-state-title">{title}</h3>
    {description && <p className="sn-state-desc">{description}</p>}
    {action && <div className="sn-state-action">{action}</div>}
  </div>
);

export default EmptyState;
