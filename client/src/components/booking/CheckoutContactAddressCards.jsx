import React from 'react';
import { User, Phone, MapPin } from 'lucide-react';

const CheckoutContactAddressCards = ({
  customerName = '', customerPhone = '', fullAddressSummary = '',
  locality = '', pincode = '', landmark = '', openContactModal, openAddressModal,
}) => (
  <>
  <div className="dco-contact-card" aria-label="Contact details">
    <div className="dco-contact-card__head">
      <h2 className="dco-contact-card__title">
        <User size={17} color="var(--color-accent)" aria-hidden="true" />
        Contact details
      </h2>
      <button
        type="button"
        className="mco-text-btn"
        onClick={openContactModal}
      >
        Edit
      </button>
    </div>

    <div className="dco-contact-card__body">
      <div className="dco-contact-card__row">
        <User size={15} className="dco-contact-card__icon" aria-hidden="true" />
        <span className={customerName.trim() ? 'dco-contact-card__primary' : 'dco-contact-card__missing'}>
          {customerName.trim() || 'Add your full name'}
        </span>
      </div>

      <div className="dco-contact-card__row">
        <Phone size={15} className="dco-contact-card__icon" aria-hidden="true" />
        <span className={customerPhone.trim() ? undefined : 'dco-contact-card__missing'}>
          {customerPhone.trim() || 'Add 10-digit mobile number'}
        </span>
      </div>
    </div>
  </div>

  <div className="dco-contact-card" aria-label="Service address">
    <div className="dco-contact-card__head">
      <h2 className="dco-contact-card__title">
        <MapPin size={17} color="var(--color-accent)" aria-hidden="true" />
        Service address
      </h2>
      <button
        type="button"
        className="mco-text-btn"
        onClick={openAddressModal}
      >
        Edit
      </button>
    </div>

    <div className="dco-contact-card__body">
      <div className="dco-contact-card__row">
        <MapPin size={15} className="dco-contact-card__icon" aria-hidden="true" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className={fullAddressSummary ? undefined : 'dco-contact-card__missing'}>
            {fullAddressSummary || 'Add complete service address'}
          </div>
          {(locality.trim() || pincode.trim() || landmark.trim()) && (
            <div className="dco-contact-card__meta">
              {locality.trim() && <span>{locality.trim()}</span>}
              {locality.trim() && pincode.trim() && (
                <span className="dco-contact-card__dot" aria-hidden="true">·</span>
              )}
              {pincode.trim() && <span>PIN {pincode.trim()}</span>}
              {(locality.trim() || pincode.trim()) && landmark.trim() && (
                <span className="dco-contact-card__dot" aria-hidden="true">·</span>
              )}
              {landmark.trim() && <span>Near {landmark.trim()}</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  </div>
  </>
);

export default CheckoutContactAddressCards;
