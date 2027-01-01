import React from 'react';

const PageHeader = ({ title, description, actions = null, back = null }) => (
  <header className="page-header">
    <div className="page-header__main">
      {back && <div className="page-header__back">{back}</div>}
      <h1 className="page-title">{title}</h1>
      {description && <p className="page-description">{description}</p>}
    </div>
    {actions && <div className="page-header__actions">{actions}</div>}
  </header>
);

export default PageHeader;
