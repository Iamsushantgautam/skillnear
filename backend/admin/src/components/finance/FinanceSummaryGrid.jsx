import React from 'react';
import { ArrowRight } from 'lucide-react';

const FinanceSummaryGrid = ({ items = [], columns = 3, label = 'Financial summary' }) => (
  <div
    className={`metric-strip${columns === 3 ? ' metric-strip--3' : ''}`}
    role="region"
    aria-label={label}
  >
    {items.map((item) => {
      const valueClass = `metric-item__value${
        item.tone === 'success'
          ? ' metric-item__value--success'
          : item.tone === 'warning'
          ? ' metric-item__value--warning'
          : ''
      }`;
      const body = (
        <>
          <div className="fin-metric-head">
            <span className="metric-item__label">{item.label}</span>
            {item.onClick && <ArrowRight size={14} className="fin-metric-arrow" aria-hidden="true" />}
          </div>
          <span className={valueClass}>{item.value}</span>
          {item.sub && <span className="metric-item__sub">{item.sub}</span>}
        </>
      );
      if (item.onClick) {
        return (
          <button
            key={item.key || item.label}
            type="button"
            className="metric-item metric-item--interactive"
            onClick={item.onClick}
          >
            {body}
          </button>
        );
      }
      return (
        <div key={item.key || item.label} className="metric-item">
          {body}
        </div>
      );
    })}
  </div>
);

export default FinanceSummaryGrid;
