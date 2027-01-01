import React from 'react';
import SettingsBottomSheet from './SettingsBottomSheet';

const LogoutConfirmation = ({ isOpen, onClose, onConfirm }) => (
  <SettingsBottomSheet isOpen={isOpen} onClose={onClose} title="Log out?">
    <p className="sn-logout-copy">
      You will need to sign in again to view your bookings and account details.
    </p>
    <div className="sn-logout-actions">
      <button
        type="button"
        className="sn-btn sn-btn--outline sn-btn--full"
        onClick={onClose}
      >
        Cancel
      </button>
      <button
        type="button"
        className="sn-btn sn-btn--full sn-btn--logout"
        onClick={onConfirm}
      >
        Logout
      </button>
    </div>
  </SettingsBottomSheet>
);

export default LogoutConfirmation;
