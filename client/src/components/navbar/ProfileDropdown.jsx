import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { User, LogOut } from 'lucide-react';
import { getUserAvatarSrc, getUserDisplayName, createInitialsAvatar } from '../../utils/userProfile';

const ProfileDropdown = ({
  show,
  setShow,
  user,
  profileDest,
  onLogout,
  menuRef,
}) => {
  useEffect(() => {
    if (!show) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShow(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [show, setShow]);

  const displayName = user ? getUserDisplayName(user) : '';

  const iconContent = user ? (
    <img
      src={getUserAvatarSrc(user)}
      alt=""
      width="42"
      height="42"
      className="nav-avatar"
      onError={(e) => {
        e.currentTarget.src = createInitialsAvatar(displayName);
      }}
    />
  ) : (
    <User size={19} strokeWidth={1.9} aria-hidden="true" />
  );

  return (
    <div className="profile-menu-anchor" ref={menuRef}>
      <button
        type="button"
        className="nav-circle-btn nav-profile-btn"
        aria-label={user ? `Account menu for ${displayName}` : 'Account menu'}
        aria-haspopup="menu"
        aria-expanded={show}
        onClick={() => setShow((prev) => !prev)}
      >
        {iconContent}
      </button>

      {show && (
        <div className="profile-dropdown" role="menu" aria-label="Account menu">
          {user && (
            <>
              <div className="profile-dropdown__header">
                <div className="profile-dropdown__name truncate">{displayName}</div>
                {user.email && (
                  <div className="profile-dropdown__meta truncate">{user.email}</div>
                )}
              </div>
              <div className="profile-dropdown__divider" />
            </>
          )}

          <div className="profile-dropdown__section">
            {user ? (
              <>
                {profileDest.fullDocument ? (
                  <a
                    href={profileDest.path}
                    role="menuitem"
                    className="profile-dropdown__item"
                    onClick={() => setShow(false)}
                  >
                    <User size={16} strokeWidth={1.9} aria-hidden="true" />
                    <span>Account</span>
                  </a>
                ) : (
                  <Link
                    to={profileDest.path}
                    role="menuitem"
                    className="profile-dropdown__item"
                    onClick={() => setShow(false)}
                  >
                    <User size={16} strokeWidth={1.9} aria-hidden="true" />
                    <span>Account</span>
                  </Link>
                )}

                <button
                  type="button"
                  role="menuitem"
                  className="profile-dropdown__item is-danger"
                  onClick={() => {
                    setShow(false);
                    onLogout();
                  }}
                >
                  <LogOut size={16} strokeWidth={1.9} aria-hidden="true" />
                  <span>Logout</span>
                </button>
              </>
            ) : (
              <Link
                to="/login"
                role="menuitem"
                className="profile-dropdown__item"
                onClick={() => setShow(false)}
              >
                <User size={16} strokeWidth={1.9} aria-hidden="true" />
                <span>Sign in</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfileDropdown;
