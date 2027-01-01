import React from 'react';
import useProfileEditor from '../../../hooks/useProfileEditor';
import { useProviderProfessionsSync } from '../../../store/useProviderProfessionsStore';
import ProfileHeader from './ProfileHeader';
import ProfilePersonalSection from './ProfilePersonalSection';
import ProfileAddressesSection from './ProfileAddressesSection';
import ProfileServiceOtpSection from './ProfileServiceOtpSection';
import ProfileProfessionalSection from './ProfileProfessionalSection';
import ProviderProfessionsSection from '../../provider/ProviderProfessionsSection';
import ProfileStatusSection from './ProfileStatusSection';
import NotificationSettingsPanel from '../../notifications/NotificationSettingsPanel';
import { getUserAvatarSrc, createInitialsAvatar } from '../../../utils/userProfile';
import { isApprovedProviderUser } from '../../../utils/routes';
import '../../../styles/Dashboard.css';

/**
 * Single responsive Profile Editor shared identically across:
 * - Customer UI (`/account/profile`)
 * - Provider UI (`/provider-app/account/profile`)
 *
 * All edits sync directly through `useProfileEditor` -> `PUT /api/users/profile` -> `useAuthStore`.
 */
const ProfileEditorPanel = ({
  user: userProp,
  appType = 'CUSTOMER', // 'CUSTOMER' | 'PROVIDER'
  showHeader = true,
  onPreviewPublicProfile,
}) => {
  const editor = useProfileEditor(userProp);
  const { user } = editor;
  const isProviderContext = appType === 'PROVIDER';
  const isApprovedProvider = isApprovedProviderUser(user);
  const { professionLabel } = useProviderProfessionsSync(
    user,
    isProviderContext && isApprovedProvider
  );

  const getAvatar = (u) =>
    getUserAvatarSrc(u, editor.profileAvatar) || createInitialsAvatar(editor.profileName || 'User');

  return (
    <div className="dash-stack">
      {showHeader && (
        <header className="dash-page-header">
          <div>
            <p className="dash-eyebrow">{isProviderContext ? 'Partner Account' : 'Account'}</p>
            <h1 className="dash-title">Manage Profile</h1>
          </div>
        </header>
      )}

      <ProfileHeader
        user={user}
        isProviderContext={isProviderContext}
        profileAvatar={editor.profileAvatar}
        profileName={editor.profileName}
        profileUsername={editor.profileUsername}
        getAvatar={getAvatar}
        uploadingAvatar={editor.uploadingAvatar}
        handleAvatarUpload={editor.handleAvatarUpload}
        professionLabel={professionLabel}
        onPreview={
          isProviderContext && isApprovedProvider && editor.profileUsername && onPreviewPublicProfile
            ? () => onPreviewPublicProfile(editor.profileUsername)
            : null
        }
      />

      <div className="dash-profile-grid">
        <div className="dash-profile-main">
          <ProfilePersonalSection
            user={user}
            profileNameState={editor.profileName}
            setProfileNameState={editor.setProfileName}
            profileUsername={editor.profileUsername}
            setProfileUsername={editor.setProfileUsername}
            profilePhone={editor.profilePhone}
            setProfilePhone={editor.setProfilePhone}
            savingProfile={editor.savingProfile}
            onSave={editor.handleSaveProfile}
          />

          <ProfileAddressesSection user={user} />

          <ProfileServiceOtpSection isProviderContext={isProviderContext} />

          {isProviderContext && (
            <>
              {isApprovedProvider && <ProviderProfessionsSection />}
              <ProfileProfessionalSection
                isProvider={isApprovedProvider}
                providerTitle={editor.providerTitle}
                setProviderTitle={editor.setProviderTitle}
                providerAbout={editor.providerAbout}
                setProviderAbout={editor.setProviderAbout}
                savingProfile={editor.savingProfile}
                onSave={editor.handleSaveProfile}
              />
            </>
          )}
        </div>

        <div className="dash-profile-rail">
          <ProfileStatusSection user={user} appType={appType} />
          {!isProviderContext && <NotificationSettingsPanel appType={appType} />}
        </div>
      </div>
    </div>
  );
};

export default ProfileEditorPanel;
