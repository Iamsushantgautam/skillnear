import React from 'react';
import '../styles/LegalPages.css';

export default function InfoPageLayout({ title, eyebrow = 'SkillNear', intro, meta, children }) {
  return (
    <div className="sn-info">
      <div className="sn-info-header">
        <div className="sn-info-width">
          <div className="sn-info-hero">
            <span className="sn-info-eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            {intro && <p className="sn-info-intro">{intro}</p>}
            {meta && <p className="sn-info-meta">{meta}</p>}
          </div>
        </div>
      </div>
      <div className="sn-info-width sn-info-body sn-info-body--wide">{children}</div>
    </div>
  );
}

export function InfoSection({ index, title, children }) {
  return (
    <section id={'info-section-' + (index + 1)} className="sn-info-section">
      <h2><span>{String(index + 1).padStart(2, '0')}</span>{title}</h2>
      {children}
    </section>
  );
}
