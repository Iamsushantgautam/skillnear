import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../utils/pwa';
import '../notifications/PushNotifications.css';

const OfflineBanner = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="sn-offline-page" role="alert" aria-live="assertive">
      <WifiOff size={44} strokeWidth={1.6} aria-hidden="true" />
      <p className="sn-offline-page__label">Offline</p>
    </div>
  );
};

export default OfflineBanner;
