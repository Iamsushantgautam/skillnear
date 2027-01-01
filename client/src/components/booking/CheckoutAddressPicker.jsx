import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Check } from 'lucide-react';

const CheckoutAddressPicker = ({
  options = [],
  selectedKey = '',
  onSelect,
  showManageLink = true,
}) => {
  if (!Array.isArray(options) || options.length === 0) return null;

  return (
    <div className="checkout-address-picker">
      <div className="checkout-address-head">
        <span className="sn-label" style={{ margin: 0 }}>
          Current &amp; saved addresses
        </span>
        {showManageLink && (
          <Link to="/account/addresses" className="checkout-address-manage">
            Manage addresses
          </Link>
        )}
      </div>

      <div
        className="checkout-address-list"
        role="radiogroup"
        aria-label="Choose a service address"
      >
        {options.map((addr) => {
          const isSelected = selectedKey === addr.key;
          return (
            <button
              key={addr.key}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`checkout-address-option${isSelected ? ' is-selected' : ''}`}
              onClick={() => onSelect(addr)}
            >
              <MapPin
                size={16}
                className="checkout-address-option__icon"
                aria-hidden="true"
              />
              <span className="checkout-address-option__body">
                <span className="checkout-address-option__title-row">
                  <span className="checkout-address-option__title">
                    {addr.label}
                  </span>
                  {addr.isCurrent && (
                    <span className="checkout-address-badge">Current</span>
                  )}
                </span>
                <span className="checkout-address-option__line">
                  {addr.formatted}
                </span>
              </span>
              <span
                className={`checkout-address-radio${isSelected ? ' is-selected' : ''}`}
                aria-hidden="true"
              >
                {isSelected && <Check size={12} strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default CheckoutAddressPicker;
