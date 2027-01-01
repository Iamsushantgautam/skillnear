import React from 'react';
import { ShieldCheck, Check } from 'lucide-react';

const BENEFITS = [
  'Approved local service professionals',
  'Server-verified transparent pricing',
  'Direct chat once a booking is accepted',
  'Tracked bookings, receipts & reviews',
];

const ServiceBenefits = ({ className = '' }) => (
  <div className={`hp-benefits ${className}`}>
    <div className="hp-benefits-head">
      <span className="hp-benefits-badge" aria-hidden="true">
        <ShieldCheck size={18} strokeWidth={2.1} />
      </span>
      <h2 className="hp-benefits-title">Why book with SkillNear</h2>
    </div>

    <ul className="hp-benefits-list">
      {BENEFITS.map((item) => (
        <li key={item} className="hp-benefits-item">
          <Check size={16} strokeWidth={2.3} className="hp-benefits-check" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  </div>
);

export default ServiceBenefits;
