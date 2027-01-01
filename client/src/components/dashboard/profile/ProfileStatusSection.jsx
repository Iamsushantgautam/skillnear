import React from 'react';
import StatusBadge from '../shared/StatusBadge';

const ProfileStatusSection = ({ user, appType = 'CUSTOMER' }) => {
  const isProviderContext = appType === 'PROVIDER';
  const isVerified = Boolean(user?.isEmailVerified || user?.isVerified);
  const roleLabel = isProviderContext
    ? 'Provider'
    : user?.role === 'admin'
    ? 'Admin'
    : 'Customer';
  const selectedCats = Array.isArray(user?.providerDetails?.selectedCategories)
    ? user.providerDetails.selectedCategories.length
    : 0;
  const providerStatus = user?.providerStatus || user?.providerDetails?.approvalStatus || '';

  return (
    <aside className="dash-rail-card dash-profile-status" aria-label="Account status">
      <h3 className="dash-section-title">Account status</h3>
      <dl className="dash-rail-dl">
        <div>
          <dt>Account type</dt>
          <dd>{roleLabel}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>
            <StatusBadge
              status={isVerified ? 'success' : 'neutral'}
              label={isVerified ? 'Verified' : 'Unverified'}
            />
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge status="active" label="Active" />
          </dd>
        </div>
        {isProviderContext && providerStatus && providerStatus !== 'none' && (
          <div>
            <dt>Provider approval</dt>
            <dd>
              <StatusBadge status={providerStatus} />
            </dd>
          </div>
        )}
        {isProviderContext && user?.role === 'provider' && (
          <div>
            <dt>Service categories</dt>
            <dd>{selectedCats}</dd>
          </div>
        )}
      </dl>
    </aside>
  );
};

export default ProfileStatusSection;
