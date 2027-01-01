import React, { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { detectProviderAppInstalled } from '../../utils/pwa';
import BrandLogo from '../ui/BrandLogo';
import '../notifications/PushNotifications.css';

/**
 * Visible STRICTLY to admin-approved providers inside customer Account/Overview screens.
 * Never shown to customers, pending applicants, or rejected applicants.
 */
const InstallProviderAppCard = ({ user }) => {
  const isApprovedProvider =
    user?.role === 'provider' && Boolean(user?.providerDetails?.isApproved);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (!isApprovedProvider) return undefined;
    let active = true;
    detectProviderAppInstalled().then((res) => {
      if (active) setInstalled(res);
    });
    return () => {
      active = false;
    };
  }, [isApprovedProvider]);

  if (!isApprovedProvider) return null;

  return (
    <section className="sn-install-card" aria-label="SkillNear Provider app">
      <div className="sn-install-card__left">
        <BrandLogo
          size={42}
          alt="SkillNear Provider"
          className="sn-install-card__icon"
        />
        <div style={{ minWidth: 0 }}>
          <h3 className="sn-install-card__title">SkillNear Provider</h3>
          <p className="sn-install-card__sub">
            Manage service requests, bookings and earnings.
          </p>
        </div>
      </div>

      {/* Full document navigation ensures browser loads /provider-app/ manifest & SW scope */}
      <a
        href={installed ? '/provider-app/' : '/provider-app/install'}
        className="sn-install-card__cta"
      >
        {installed ? (
          <>
            <ExternalLink size={15} aria-hidden="true" />
            Open Provider App
          </>
        ) : (
          <>
            <Download size={15} aria-hidden="true" />
            Install Provider App
          </>
        )}
      </a>
    </section>
  );
};

export default InstallProviderAppCard;
