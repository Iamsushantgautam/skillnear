import React, { useEffect } from 'react';
import { Bell, Briefcase, MessageSquare, CheckCircle2, X } from 'lucide-react';
import useNotificationStore from '../../store/useNotificationStore';
import { getCurrentAppType } from '../../utils/pwa';
import './PushNotifications.css';

const renderNotifIcon = (type) => {
  if (type === 'booking_request') return <Briefcase size={17} strokeWidth={2} />;
  if (type === 'new_message') return <MessageSquare size={17} strokeWidth={2} />;
  if (type === 'booking_accepted' || type === 'payment_confirmed') {
    return <CheckCircle2 size={17} strokeWidth={2} />;
  }
  return <Bell size={17} strokeWidth={2} />;
};

const NotificationBubble = ({ onNavigate }) => {
  const activeBubble = useNotificationStore((s) => s.activeBubble);
  const dismissBubble = useNotificationStore((s) => s.dismissBubble);
  const appType = getCurrentAppType();

  useEffect(() => {
    if (!activeBubble) return undefined;
    const timer = window.setTimeout(() => {
      dismissBubble();
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [activeBubble, dismissBubble]);

  if (!activeBubble || activeBubble.appType !== appType) return null;

  const handleOpen = () => {
    const rawLink = String(activeBubble.link || '').trim();
    dismissBubble();
    if (!rawLink) return;
    if (onNavigate) {
      onNavigate(rawLink);
    } else if (rawLink.startsWith('/') && !rawLink.startsWith('//')) {
      window.location.assign(rawLink);
    }
  };

  return (
    <div
      className="sn-notif-bubble"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <button
        type="button"
        className="sn-notif-bubble__tap"
        onClick={handleOpen}
      >
        <span className="sn-notif-bubble__icon" aria-hidden="true">
          {renderNotifIcon(activeBubble.type)}
        </span>
        <span className="sn-notif-bubble__body">
          <span className="sn-notif-bubble__title">{activeBubble.title}</span>
          {activeBubble.message && (
            <span className="sn-notif-bubble__desc">{activeBubble.message}</span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="sn-notif-bubble__close"
        aria-label="Dismiss notification"
        onClick={dismissBubble}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
};

export default NotificationBubble;
