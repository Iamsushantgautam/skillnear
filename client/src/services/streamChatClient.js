import { StreamChat } from 'stream-chat';
import api from '../utils/api';
import { registerStreamDisconnectHandler } from '../utils/streamLifecycle';

const ENV_API_KEY = String(import.meta.env.VITE_STREAM_API_KEY || '').trim();

let activeClient = null;
let activeUserId = null;
let activeApiKey = null;
let connectingPromise = null;

export const getConfiguredStreamApiKey = () => ENV_API_KEY;
export const isStreamEnvConfigured = () => Boolean(ENV_API_KEY);

const fetchStreamSession = async () => {
  const { data } = await api.post('/api/chat/token');
  if (!data?.token || !data?.user?.id) {
    throw new Error('Invalid chat session returned by server.');
  }
  return data;
};

/**
 * Stable token provider passed to StreamChat.connectUser so the SDK can
 * refresh short-lived tokens automatically on expiry and reconnect.
 */
const createTokenProvider = () => async () => {
  const session = await fetchStreamSession();
  return session.token;
};

/**
 * Lazily connects and reuses ONE StreamChat client per signed-in user.
 * Never fakes a connection when credentials are missing or backend returns 503.
 */
export const connectStreamUser = async (currentUser) => {
  const userId = currentUser?._id ? String(currentUser._id) : '';
  if (!userId) {
    throw new Error('Sign in required to use booking chat.');
  }

  if (activeClient && activeUserId === userId && activeClient.userID === userId) {
    return activeClient;
  }

  if (connectingPromise && activeUserId === userId) {
    return connectingPromise;
  }

  // Account switch: cleanly disconnect previous user first
  if (activeClient && activeUserId !== userId) {
    await disconnectStreamClient();
  }

  activeUserId = userId;
  connectingPromise = (async () => {
    try {
      const session = await fetchStreamSession();
      const apiKey = ENV_API_KEY || session.apiKey;
      if (!apiKey) {
        const err = new Error('Stream Chat is not configured (missing VITE_STREAM_API_KEY).');
        err.code = 'STREAM_NOT_CONFIGURED';
        throw err;
      }

      if (activeClient && activeApiKey !== apiKey) {
        await activeClient.disconnectUser().catch(() => {});
        activeClient = null;
      }

      const client = StreamChat.getInstance(apiKey, { timeout: 10000 });
      activeClient = client;
      activeApiKey = apiKey;

      const streamUser = {
        id: session.user.id,
        name: session.user.name || currentUser.name || 'SkillNear User',
        ...(session.user.image ? { image: session.user.image } : {}),
      };

      if (client.userID && client.userID !== session.user.id) {
        await client.disconnectUser().catch(() => {});
      }

      if (!client.userID) {
        await client.connectUser(streamUser, createTokenProvider());
      }

      return client;
    } catch (error) {
      activeClient = null;
      activeUserId = null;
      throw error;
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
};

export const getActiveStreamClient = () => activeClient;

export const disconnectStreamClient = async () => {
  const clientToClose = activeClient;
  activeClient = null;
  activeUserId = null;
  connectingPromise = null;
  if (clientToClose) {
    try {
      await clientToClose.disconnectUser();
    } catch {
      /* ignore disconnect errors during logout */
    }
  }
};

registerStreamDisconnectHandler(disconnectStreamClient);
