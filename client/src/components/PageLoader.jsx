import React from 'react';

const PageLoader = () => (
  <div
    role="status"
    aria-label="Loading page"
    style={{
      minHeight: '50dvh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px 20px',
    }}
  >
    <div
      style={{
        width: '28px',
        height: '28px',
        border: '3px solid var(--border-color)',
        borderTopColor: 'var(--primary)',
        borderRadius: '50%',
      }}
      className="spin"
    />
  </div>
);

export default PageLoader;
