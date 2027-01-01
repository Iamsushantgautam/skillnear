import React from 'react';
import { formatMoney } from '../../utils/serviceOptions';
import '../../styles/ProviderFinding.css';
import '../../styles/MobileCheckout.css';

const SelectedServicesSummaryCard = ({ snapshot, onViewAll }) => {
  if (!snapshot || snapshot.itemCount === 0) return null;

  const countText = `${snapshot.itemCount} ${snapshot.itemCount === 1 ? 'item' : 'items'} · ${snapshot.unitCount} ${snapshot.unitCount === 1 ? 'unit' : 'units'}`;

  return (
    <section className="pfind-services-summary" aria-label="Selected services summary">
      <div className="pfind-services-summary__row">
        <div className="pfind-services-summary__meta">
          <span className="pfind-pay-row__label">{snapshot.categoryLabel}</span>
          <span className="pfind-pay-row__val">{countText}</span>
        </div>
        <div className="pfind-services-summary__total">
          <span className="pfind-pay-row__label">{snapshot.totalLabel}</span>
          <strong
            className={`pfind-services-summary__amount${
              snapshot.strikethroughTotal ? ' bs-amount--struck' : ''
            }`}
          >
            {formatMoney(snapshot.totalPayable, snapshot.currency)}
          </strong>
        </div>
      </div>

      <div className="pfind-services-summary__foot">
        <button
          type="button"
          className="mco-text-btn"
          onClick={onViewAll}
        >
          View all
        </button>
        <span
          className={`pfind-services__status${
            snapshot.paymentTone === 'success'
              ? ' is-paid'
              : snapshot.paymentTone === 'warning'
                ? ' bs-status-text--warning'
                : ''
          }`}
        >
          {snapshot.summaryStatusLabel}
        </span>
      </div>
    </section>
  );
};

export default SelectedServicesSummaryCard;
