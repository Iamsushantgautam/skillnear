import React from 'react';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '../../store/useAuthStore';
import BecomeProviderWizard from '../../components/providerOnboarding/BecomeProviderWizard';
import {
  resolveLegacyDashboardTarget,
  navigateToAppTarget,
} from '../../utils/routes';

const BecomeProviderPage = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const handleNavigateTab = (tab) => {
    const target = resolveLegacyDashboardTarget(`?tab=${encodeURIComponent(tab)}`, user);
    navigateToAppTarget(navigate, target);
  };

  return (
    <div className="po-page">
      <div className="po-wrap" style={{ marginBottom: 20 }}>
        <p className="dash-eyebrow">SkillNear Partner Onboarding</p>
        <h1 className="dash-title">Become a Provider</h1>
        <p className="dash-subtitle">
          Complete the three-step verification wizard using your existing customer account.
        </p>
      </div>
      <BecomeProviderWizard onNavigateTab={handleNavigateTab} />
    </div>
  );
};

export default BecomeProviderPage;
