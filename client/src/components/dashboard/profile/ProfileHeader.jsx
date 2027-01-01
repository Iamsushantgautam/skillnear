import React, { useState, useEffect, useRef } from 'react';
import { Camera, ExternalLink, Loader2, MoreVertical } from 'lucide-react';
import {
  getUserAvatarSrc,
  getUserDisplayName,
  createInitialsAvatar,
} from '../../../utils/userProfile';

const ProfileHeader = ({
  user,
  profileAvatar,
  profileName,
  profileUsername,
  uploadingAvatar,
  handleAvatarUpload,
  onPreview,
  professionLabel = '',
  isProviderContext = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const isApprovedProvider =
    user?.role === 'provider' && Boolean(user?.providerDetails?.isApproved);
  const displayName = profileName || getUserDisplayName(user);
  const avatarSrc = getUserAvatarSrc(user, profileAvatar);
  const canPreview = isApprovedProvider && profileUsername && onPreview;

  return (
    <section className={`dash-section--bordered dash-identity${isProviderContext ? " dash-identity--provider" : ""}`} aria-label="Profile header">
      <div className="dash-identity__left">
        <div className="dash-identity__avatar-wrap">
          <img
            src={avatarSrc}
            alt={displayName}
            width={isProviderContext ? 84 : 64}
            height={isProviderContext ? 84 : 64}
            className="dash-identity__avatar"
            onError={(e) => {
              e.currentTarget.src = createInitialsAvatar(displayName);
            }}
          />
          {uploadingAvatar && (
            <div className="dash-identity__avatar-uploading" role="status" aria-label="Uploading photo">
              <Loader2 size={18} className="spin" aria-hidden="true" />
            </div>
          )}
          <label
            htmlFor="profile-avatar-upload"
            className={`dash-identity__avatar-btn${uploadingAvatar ? ' is-uploading' : ''}`}
            aria-label={uploadingAvatar ? 'Uploading profile photo' : 'Change profile photo'}
            title={uploadingAvatar ? 'Uploading…' : 'Change photo'}
          >
            <Camera size={12} aria-hidden="true" />
            <input
              id="profile-avatar-upload"
              type="file"
              accept="image/*"
              hidden
              disabled={uploadingAvatar}
              onChange={handleAvatarUpload}
            />
          </label>
        </div>

        <div style={{ minWidth: 0 }}>
          <h2 className="dash-identity__name">{displayName}</h2>
          {user?.email && (
            <p
              className="dash-identity__sub"
              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {user.email}
            </p>
          )}
          {profileUsername && (
            <p className="dash-identity__sub" style={{ color: 'var(--text-muted)' }}>
              @{profileUsername}
            </p>
          )}
          {professionLabel && (
            <p className="dash-identity__sub" style={{ color: 'var(--text-muted)' }}>
              {professionLabel}
            </p>
          )}
        </div>
      </div>

      {canPreview && (
        <div className="sn-saved-addr-menu-wrap" ref={menuWrapRef}>
          <button
            type="button"
            className="sn-saved-addr-dots-btn"
            aria-label="Profile options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreVertical size={18} aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="sn-saved-addr-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="sn-saved-addr-menu-item"
                onClick={() => {
                  setMenuOpen(false);
                  onPreview();
                }}
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>Preview</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default ProfileHeader;
