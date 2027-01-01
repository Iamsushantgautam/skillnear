import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, MessageSquare, Shield, FileText } from 'lucide-react';

const FAQS = [
  {
    q: 'How does the Service Start PIN work?',
    a: 'Your 6-digit Service Start PIN is stored in Manage Profile and reused across bookings. After a provider accepts your booking, it also appears on your booking screen — share it only when the professional arrives so work can begin.',
  },
  {
    q: 'How do I message my assigned provider?',
    a: 'Open the booking card and click Message, or switch to the Messages tab once your booking is accepted.',
  },
  {
    q: 'How do providers request a payout?',
    a: 'Approved providers can open the Payments tab and click Withdraw funds when cleared online earnings are available.',
  },
  {
    q: 'How do I report an issue with a booking?',
    a: 'Use the Contact page or email support with your 6-character booking ID so our team can assist.',
  },
];

const DesktopHelpTab = () => (
  <div className="dash-stack">
    <div className="dash-grid-2">
      <a href="mailto:support@skillnear.com" className="dash-quick-link" style={{ textDecoration: 'none' }}>
        <span style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span className="dash-quick-link__icon"><Mail size={18} aria-hidden="true" /></span>
          <span>
            <h3 className="dash-quick-link__title">Email support</h3>
            <p className="dash-quick-link__desc">support@skillnear.com</p>
          </span>
        </span>
      </a>

      <Link to="/contact" className="dash-quick-link" style={{ textDecoration: 'none' }}>
        <span style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span className="dash-quick-link__icon"><MessageSquare size={18} aria-hidden="true" /></span>
          <span>
            <h3 className="dash-quick-link__title">Contact form</h3>
            <p className="dash-quick-link__desc">Send a message with your booking reference</p>
          </span>
        </span>
      </Link>

      <Link to="/privacy" className="dash-quick-link" style={{ textDecoration: 'none' }}>
        <span style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span className="dash-quick-link__icon"><Shield size={18} aria-hidden="true" /></span>
          <span>
            <h3 className="dash-quick-link__title">Privacy Policy</h3>
            <p className="dash-quick-link__desc">How SkillNear protects your account and booking data</p>
          </span>
        </span>
      </Link>

      <Link to="/terms" className="dash-quick-link" style={{ textDecoration: 'none' }}>
        <span style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span className="dash-quick-link__icon"><FileText size={18} aria-hidden="true" /></span>
          <span>
            <h3 className="dash-quick-link__title">Terms of Service</h3>
            <p className="dash-quick-link__desc">Booking, settlement, and platform usage policies</p>
          </span>
        </span>
      </Link>
    </div>

    <section className="dash-section" aria-label="Frequently asked questions">
      <h3 className="dash-section-title">Frequently asked questions</h3>
      <div className="dash-faq-list">
        {FAQS.map((faq) => (
          <div key={faq.q} className="dash-faq-item">
            <h4 className="dash-faq-item__q">{faq.q}</h4>
            <p className="dash-faq-item__a">{faq.a}</p>
          </div>
        ))}
      </div>
    </section>
  </div>
);

export default DesktopHelpTab;
