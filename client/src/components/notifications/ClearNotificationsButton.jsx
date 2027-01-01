import React from 'react';
import toast from 'react-hot-toast';
import useNotificationStore from '../../store/useNotificationStore';

export default function ClearNotificationsButton({ appType }) {
  const { notifications, clearing, clearAllForApp } = useNotificationStore();
  if (notifications.length === 0 && !clearing) return null;
  return (
    <button
      type="button"
      disabled={clearing}
      style={{ background: 'transparent', border: '1px solid #dedede', borderRadius: 7, padding: '7px 10px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', cursor: clearing ? 'wait' : 'pointer' }}
      onClick={async () => {
        try { await clearAllForApp(appType); }
        catch { toast.error('Could not clear notifications. Please try again.'); }
      }}
    >
      {clearing ? 'Clearing...' : 'Clear All'}
    </button>
  );
}
