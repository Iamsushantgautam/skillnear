import { create } from 'zustand';
import useNotificationStore from './useNotificationStore';
import { getCurrentAppType } from '../utils/pwa';

const extractBookingIdFromChannel = (channel) => {
  const customId = String(channel?.data?.custom?.booking_id || '').trim();
  if (/^[a-f0-9]{24}$/i.test(customId)) return customId;
  const raw = String(channel?.id || '').replace(/^booking:/i, '');
  const match = raw.match(/^booking-([a-f0-9]{24})$/i);
  return match ? match[1] : '';
};

const useChatUnreadStore = create((set, get) => ({
  connected: false,
  connectedUserId: '',
  unreadByBooking: {},
  totalUnread: 0,
  lastPreviewByBooking: {},
  activeOpenBookingId: '',
  _cleanupFns: [],

  setActiveOpenBookingId: (bookingId) => {
    const clean = String(bookingId || '');
    set({ activeOpenBookingId: clean });
    if (clean) {
      get().clearBookingUnread(clean);
    }
  },

  clearBookingUnread: (bookingId) => {
    if (!bookingId) return;
    set((state) => {
      if (!state.unreadByBooking[bookingId]) return state;
      const nextMap = { ...state.unreadByBooking, [bookingId]: 0 };
      const totalUnread = Object.values(nextMap).reduce((s, n) => s + Number(n || 0), 0);
      return { unreadByBooking: nextMap, totalUnread };
    });
  },

  reconcileChannels: async (client, userId) => {
    if (!client || !userId) return;
    try {
      const request = {
        filter_conditions: { type: 'booking', members: { $in: [userId] } },
        sort: [{ field: 'last_message_at', direction: -1 }],
        watch: true,
        state: true,
        limit: 20,
      };
      const channels =
        typeof client.queryChannelsAndHydrate === 'function'
          ? await client.queryChannelsAndHydrate(request)
          : (await client.queryChannels(request))?.channels || [];
      const list = Array.isArray(channels) ? channels : [];
      const unreadByBooking = {};
      const lastPreviewByBooking = {};
      let totalUnread = 0;

      for (const ch of list) {
        const bookingId = extractBookingIdFromChannel(ch);
        if (!bookingId) continue;
        const count =
          get().activeOpenBookingId === bookingId
            ? 0
            : Math.max(0, Number(typeof ch.countUnread === 'function' ? ch.countUnread() : 0));
        unreadByBooking[bookingId] = count;
        totalUnread += count;

        const msgs = ch.state?.messages || [];
        const last = msgs[msgs.length - 1];
        if (last) {
          lastPreviewByBooking[bookingId] = {
            id: last.id,
            text: last.text || (last.attachments?.length ? 'Sent an attachment' : ''),
            senderId: last.user?.id || '',
            createdAt: last.created_at || null,
          };
        }
      }

      set({ unreadByBooking, totalUnread, lastPreviewByBooking });
    } catch {
      /* ignore transient network/unconfigured Stream errors */
    }
  },

  startListening: async (user, { appType = getCurrentAppType() } = {}) => {
    const userId = user?._id ? String(user._id) : '';
    if (!userId || !user?.token) return;
    if (get().connected && get().connectedUserId === userId) return;

    // Clean any prior listeners before re-binding
    get().stopListening();

    try {
      const { connectStreamUser } = await import('../services/streamChatClient');
      const client = await connectStreamUser(user);
      if (!client) return;

      await get().reconcileChannels(client, userId);

      const handleIncomingMessage = (event) => {
        const chType = event?.channel_type || event?.channel?.type || '';
        if (chType && chType !== 'booking') return;
        const msg = event?.message;
        if (!msg?.id) return;

        const cidParts = String(event?.cid || '').split(':');
        const chId = event?.channel_id || event?.channel?.id || cidParts[1] || '';
        const bookingId = extractBookingIdFromChannel({
          id: chId,
          data: { custom: event?.channel?.custom },
        });
        if (!bookingId) return;

        const senderId = String(msg.user?.id || '');
        const isMine = senderId === userId;
        const isCurrentlyOpen = get().activeOpenBookingId === bookingId;

        set((state) => {
          const prevCount = Number(state.unreadByBooking[bookingId] || 0);
          const nextCount = isMine || isCurrentlyOpen ? 0 : prevCount + 1;
          const nextMap = { ...state.unreadByBooking, [bookingId]: nextCount };
          const totalUnread = Object.values(nextMap).reduce((s, n) => s + Number(n || 0), 0);
          return {
            unreadByBooking: nextMap,
            totalUnread,
            lastPreviewByBooking: {
              ...state.lastPreviewByBooking,
              [bookingId]: {
                id: msg.id,
                text: msg.text || (msg.attachments?.length ? 'Sent an attachment' : ''),
                senderId,
                createdAt: msg.created_at || new Date().toISOString(),
              },
            },
          };
        });

        // Never notify sender or duplicate alert while actively viewing this conversation
        if (isMine || isCurrentlyOpen) return;

        // Check mute state from Stream client
        const muted = Boolean(
          client.muteStatus?.()?.channelMutes?.some?.((m) => m.channel?.cid === event?.cid)
        );
        if (muted) return;

        const isProviderApp = appType === 'PROVIDER';
        const link = isProviderApp
          ? `/provider-app/messages?booking=${bookingId}`
          : `/chat?booking=${bookingId}`;

        useNotificationStore.getState().addNotification(
          {
            _id: `stream-${msg.id}`,
            eventId: `stream-msg-${msg.id}`,
            appType,
            type: 'new_message',
            title: isProviderApp
              ? 'New message from your customer'
              : 'New message from your service provider',
            message: 'Tap to open your booking chat.',
            link,
            isRead: false,
            createdAt: msg.created_at || new Date().toISOString(),
          },
          { appType, showBubble: true }
        );
      };

      const handleRead = (event) => {
        const chId = event?.channel_id || event?.channel?.id || '';
        const bookingId = extractBookingIdFromChannel({
          id: chId,
          data: { custom: event?.channel?.custom },
        });
        const readerId = String(event?.user?.id || '');
        if (bookingId && readerId === userId) {
          get().clearBookingUnread(bookingId);
        }
      };

      const handleConnectionChanged = (event) => {
        if (event?.online) {
          get().reconcileChannels(client, userId);
        }
      };

      client.on('message.new', handleIncomingMessage);
      client.on('notification.message_new', handleIncomingMessage);
      client.on('message.read', handleRead);
      client.on('notification.mark_read', handleRead);
      client.on('connection.changed', handleConnectionChanged);

      set({
        connected: true,
        connectedUserId: userId,
        _cleanupFns: [
          () => client.off('message.new', handleIncomingMessage),
          () => client.off('notification.message_new', handleIncomingMessage),
          () => client.off('message.read', handleRead),
          () => client.off('notification.mark_read', handleRead),
          () => client.off('connection.changed', handleConnectionChanged),
        ],
      });
    } catch {
      /* Stream unavailable or missing key; keep app running normally */
    }
  },

  stopListening: () => {
    const fns = get()._cleanupFns || [];
    for (const fn of fns) {
      try {
        fn();
      } catch {
        /* ignore cleanup errors */
      }
    }
    set({
      connected: false,
      connectedUserId: '',
      _cleanupFns: [],
    });
  },
}));

export default useChatUnreadStore;
