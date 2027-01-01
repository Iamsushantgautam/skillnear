import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import '../styles/Footer.css';
import BrandLogo from './ui/BrandLogo';

const Footer = () => {
  const location = useLocation();
  const authLinkState = {
    backgroundLocation:
      location.pathname === '/login' || location.pathname === '/register'
        ? (location.state?.backgroundLocation || { pathname: '/' })
        : location,
  };

  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-grid">
          <div className="footer-brand">
            <div className="footer-brand-text">
              <div className="footer-logo-row">
                <BrandLogo size={52} alt="SkillNear" className="footer-logo-icon" />
                <span className="footer-logo">SkillNear</span>
              </div>
              <p className="footer-desc">
                Connect with local professionals and shops for home repairs, grooming, cleaning, and everyday services.
              </p>
              <a href="mailto:hello@skillnear.com" className="footer-contact-link">
                hello@skillnear.com
              </a>
            </div>
          </div>

          <div>
            <h3 className="footer-col-title">For customers</h3>
            <div className="footer-col-links">
              <Link to="/">Browse categories</Link>
              <Link to="/shops">Local shops</Link>
              <Link to="/how-it-works">How it works</Link>
              <Link to="/contact">Support center</Link>
            </div>
          </div>

          <div>
            <h3 className="footer-col-title">For professionals</h3>
            <div className="footer-col-links">
              <Link to="/register" state={authLinkState}>Join as a provider</Link>
              <Link to="/provider-guidelines">Service guidelines</Link>
              <Link to="/success-stories">Partner stories</Link>
            </div>
          </div>

          <div>
            <h3 className="footer-col-title">Company</h3>
            <div className="footer-col-links">
              <Link to="/about">About us</Link>
              <Link to="/founder">Founder</Link>
            </div>
          </div>

          <div className="footer-legal">
            <div>
              <h3 className="footer-col-title">Legal &amp; policies</h3>
              <div className="footer-col-links footer-legal-links">
                <Link to="/privacy">Privacy policy</Link>
                <Link to="/terms">Terms of service</Link>
                <Link to="/cookie-policy">Cookie policy</Link>

              </div>
            </div>
            <div>
              <h3 className="footer-col-title">Service guidelines</h3>
              <div className="footer-col-links footer-legal-links">

                <Link to="/cancellation-refund-policy">Payment &amp; refunds</Link>
                <Link to="/safety-verification-policy">Safety &amp; verification</Link>
                <Link to="/grievance-policy">Grievance &amp; support</Link>
              </div>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <p className="footer-copyright">
            &copy; {new Date().getFullYear()} SkillNear Technologies. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
