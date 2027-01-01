import React, { useEffect, useState, useCallback } from 'react';
import { Bell, BellOff, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import {
  getCurrentAppType,
  getPushSubscriptionStatus,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  getInstallPlatformHint,
} from '../../utils/pwa';
import Button from '../ui/Button';
import StatusBadge from '../dashboard/shared/StatusBadge';
import './PushNotifications.css';

const NotificationSettingsPanel = ({ appType = getCurrentAppType() }) => {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  const loadStatus = useCallback(async () => {
    const result = await getPushSubscriptionStatus(appType);
    setStatus(result);
  }, [appType]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleEnable = async () => {
    setBusy(true);
    try {
      await subscribeToWebPush(appType);
      toast.success('Push notifications enabled for this device.');
      await loadStatus();
    } catch (err) {
      toast.error(err?.message || 'Could not enable push notifications.');
      await loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    try {
      await unsubscribeFromWebPush(appType);
      toast.success('Push notifications turned off for this device.');
      await loadStatus();
    } catch {
      toast.error('Could not disable push notifications.');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await api.post('/api/notifications/test-push', { appType });
      toast.success('Test notification sent.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not send test notification.');
    } finally {
      setTesting(false);
    }
  };

  const isProvider = appType === 'PROVIDER';
  const platform = getInstallPlatformHint();

  const badgeInfo = !status
    ? { status: 'neutral', label: 'Checking…' }
    : !status.supported
    ? { status: 'warning', label: 'Not supported' }
    : status.permission === 'denied'
    ? { status: 'danger', label: 'Blocked' }
    : status.subscribed
    ? { status: 'success', label: 'Active' }
    : { status: 'neutral', label: 'Off' };

  return (
    <section className="sn-push-panel" aria-label="Push notification settings">
      <div className="sn-push-panel__head">
        <div>
          <h3 className="sn-push-panel__title">
            {isProvider ? 'Provider push alerts' : 'Push notifications'}
          </h3>
          <p className="sn-push-panel__desc">
            {isProvider
              ? 'Get native alerts for eligible nearby service requests, hourly bookings, and customer updates.'
              : 'Get live alerts when a provider accepts, starts service, sends a message, or completes your booking.'}
          </p>
        </div>
        <StatusBadge status={badgeInfo.status} label={badgeInfo.label} />
      </div>

      {status && !status.supported && (
        <p className="sn-push-panel__desc" style={{ margin: 0 }}>
          {platform === 'ios'
            ? 'On iPhone/iPad, add this app to your Home Screen first (Share → Add to Home Screen) to turn on background push alerts.'
            : 'This browser does not support Web Push notifications. In-app notifications and unread badges remain active.'}
        </p>
      )}

      {status && status.supported && status.permission === 'denied' && (
        <p className="sn-push-panel__desc" style={{ margin: 0, color: 'var(--color-error)' }}>
          Notifications are blocked in browser settings. Allow notifications for this site and try again.
        </p>
      )}

      {status && status.supported && !status.configured && (
        <p className="sn-push-panel__desc" style={{ margin: 0 }}>
          Push delivery keys are not configured on the server yet. In-app real-time alerts remain active.
        </p>
      )}

      {status && (
        <div className="sn-push-panel__meta">
          <span>Active devices: {status.activeDeviceCount}</span>
          <span>App icon badge: {status.badgeSupported ? 'Supported' : 'In-app fallback'}</span>
        </div>
      )}

      <div className="sn-push-panel__actions">
        {status?.supported && status.configured && !status.subscribed && status.permission !== 'denied' && (
          <Button
            variant="primary"
            size="sm"
            loading={busy}
            icon={<Bell size={15} aria-hidden="true" />}
            onClick={handleEnable}
          >
            Enable notifications
          </Button>
        )}

        {status?.subscribed && (
          <>
            <Button
              variant="outline"
              size="sm"
              loading={testing}
              icon={<Send size={14} aria-hidden="true" />}
              onClick={handleTest}
            >
              Send test alert
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={busy}
              icon={<BellOff size={14} aria-hidden="true" />}
              onClick={handleDisable}
            >
              Disable on this device
            </Button>
          </>
        )}
      </div>
    </section>
  );
};

export default NotificationSettingsPanel;
