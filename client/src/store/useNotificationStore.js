import { create } from 'zustand';
import api from '../utils/api';
import { getCurrentAppType, syncAppBadge } from '../utils/pwa';

const MAX_SEEN_EVENTS = 120;

const appendSeenEvent = (seenList, eventId) => {
  if (!eventId) return seenList;
  if (seenList.includes(eventId)) return seenList;
  const next = [...seenList, eventId];
  return next.length > MAX_SEEN_EVENTS ? next.slice(next.length - MAX_SEEN_EVENTS) : next;
};

const useNotificationStore = create((set, get) => ({
  notifications: [],
  unreadCount: 0,
  loading: false,
  clearing: false,
  activeBubble: null,
  seenEventIds: [],

  fetchNotifications: async (appType = getCurrentAppType()) => {
    set({ loading: true });
    try {
      const { data } = await api.get('/api/notifications', {
        params: { appType },
      });
      const list = Array.isArray(data) ? data : [];
      const unread = list.filter((n) => !n.isRead).length;
      set({
        notifications: list.slice(0, 30),
        unreadCount: unread,
        loading: false,
      });
      syncAppBadge(unread, appType);
    } catch {
      set({ loading: false });
    }
  },

  addNotification: (notification, { appType = getCurrentAppType(), showBubble = true } = {}) => {
    if (!notification) return false;
    // Enforce strict app isolation: never deliver provider events into customer UI (or vice versa)
    if (
      notification.appType &&
      notification.appType !== 'ALL' &&
      notification.appType !== appType
    ) {
      return false;
    }

    // Drop expired actionable booking request pushes/events so they never reopen stale offers
    if (
      notification.type === 'booking_request' &&
      notification.meta?.expiresAt &&
      new Date(notification.meta.expiresAt).getTime() <= Date.now()
    ) {
      return false;
    }
    if (
      notification.type === 'booking_request' &&
      notification.expiresAt &&
      Number(new Date(notification.expiresAt).getTime()) <= Date.now()
    ) {
      return false;
    }

    const eventKey = notification.eventId || notification._id || '';
    const state = get();
    if (eventKey && state.seenEventIds.includes(eventKey)) {
      if (Number.isFinite(Number(notification.unreadCount))) {
        set({ unreadCount: Number(notification.unreadCount) });
        syncAppBadge(Number(notification.unreadCount), appType);
      }
      return false;
    }

    const existingDup =
      notification._id && state.notifications.some((n) => n._id === notification._id);
    const nextList = existingDup
      ? state.notifications
      : [notification, ...state.notifications].slice(0, 30);
    const nextUnread = Number.isFinite(Number(notification.unreadCount))
      ? Number(notification.unreadCount)
      : nextList.filter((n) => !n.isRead).length;

    set({
      notifications: nextList,
      unreadCount: nextUnread,
      seenEventIds: appendSeenEvent(state.seenEventIds, eventKey),
      ...(showBubble
        ? {
            activeBubble: {
              id: eventKey || `bubble-${Date.now()}`,
              title: notification.title || 'New notification',
              message: notification.message || '',
              link: notification.link || '',
              type: notification.type || 'system',
              appType,
              createdAt: Date.now(),
            },
          }
        : {}),
    });

    syncAppBadge(nextUnread, appType);
    return true;
  },

  setUnreadCount: (count, appType = getCurrentAppType()) => {
    const safe = Math.max(0, Number(count || 0));
    set({ unreadCount: safe });
    syncAppBadge(safe, appType);
  },

  removeBookingRequestNotification: (bookingId, appType = 'PROVIDER') => {
    const idStr = String(bookingId || '').trim();
    if (!idStr) return;
    set((state) => {
      const nextList = state.notifications.filter(
        (n) =>
          !(
            n.type === 'booking_request' &&
            (String(n.relatedEntityId || '') === idStr ||
              String(n.link || '').includes(`/jobs/${idStr}`))
          )
      );
      const removedUnread = state.notifications
        .filter((n) => !nextList.includes(n) && !n.isRead)
        .length;
      const nextUnread = Math.max(0, state.unreadCount - removedUnread);
      syncAppBadge(nextUnread, appType);
      const activeBubbleMatches =
        state.activeBubble &&
        state.activeBubble.type === 'booking_request' &&
        String(state.activeBubble.link || '').includes(`/jobs/${idStr}`);
      return {
        notifications: nextList,
        unreadCount: nextUnread,
        ...(activeBubbleMatches ? { activeBubble: null } : {}),
      };
    });
  },

  dismissBubble: () => set({ activeBubble: null }),

  markOneAsRead: async (notificationId, appType = getCurrentAppType()) => {
    const cleanId = String(notificationId || '').trim();
    if (!cleanId) return;
    try {
      const { data } = await api.put('/api/notifications/mark-read', {
        appType,
        notificationId: cleanId,
      });
      set((state) => {
        const nextList = state.notifications.map((n) =>
          String(n._id) === cleanId ? { ...n, isRead: true } : n
        );
        const nextUnread = Number.isFinite(Number(data?.unreadCount))
          ? Number(data.unreadCount)
          : nextList.filter((n) => !n.isRead).length;
        syncAppBadge(nextUnread, appType);
        return {
          notifications: nextList,
          unreadCount: nextUnread,
        };
      });
    } catch {
      /* keep current unread state on request failure */
    }
  },

  markAllAsRead: async (appType = getCurrentAppType()) => {
    try {
      const { data } = await api.put('/api/notifications/mark-read', { appType });
      const nextUnread = Number.isFinite(Number(data?.unreadCount)) ? Number(data.unreadCount) : 0;
      set((state) => ({
        notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
        unreadCount: nextUnread,
      }));
      syncAppBadge(nextUnread, appType);
    } catch {
      /* keep current unread state on request failure */
    }
  },

  clearAllForApp: async (appType = getCurrentAppType()) => {
    if (get().clearing) return;
    set({ clearing: true });
    try {
      const { data } = await api.delete('/api/notifications/clear-all', { params: { appType } });
      set({ notifications: [], unreadCount: Number(data?.unreadCount || 0), activeBubble: null });
      syncAppBadge(Number(data?.unreadCount || 0), appType);
      await get().fetchNotifications(appType);
    } finally {
      set({ clearing: false });
    }
  },

  clearNotifications: () => {
    syncAppBadge(0, getCurrentAppType());
    set({ notifications: [], unreadCount: 0, loading: false, activeBubble: null, seenEventIds: [] });
  },
}));

export default useNotificationStore;
