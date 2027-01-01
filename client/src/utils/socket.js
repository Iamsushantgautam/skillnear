import io from 'socket.io-client';
import { API_URL } from './api';

const AUTH_STORAGE_KEY = 'skillnear-auth-storage';

let sharedSocket = null;
let connectedUserId = null;
let connectedToken = '';
let activeConsumers = 0;
let disconnectTimer = null;

const readStoredAuthToken = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return String(parsed?.state?.user?.token || '');
  } catch {
    return '';
  }
};

const cancelPendingDisconnect = () => {
  if (disconnectTimer) {
    window.clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
};

export const acquireSocket = (userId, explicitToken = '') => {
  if (!userId) return null;
  cancelPendingDisconnect();

  const token = String(explicitToken || readStoredAuthToken() || '');
  if (!token) return null;

  if (
    sharedSocket &&
    ((connectedUserId && connectedUserId !== String(userId)) ||
      (connectedToken && connectedToken !== token))
  ) {
    sharedSocket.disconnect();
    sharedSocket = null;
    connectedUserId = null;
    connectedToken = '';
    activeConsumers = 0;
  }

  if (!sharedSocket) {
    connectedUserId = String(userId);
    connectedToken = token;
    sharedSocket = io(API_URL, {
      withCredentials: true,
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnectionAttempts: 8,
      reconnectionDelay: 1000,
    });

    sharedSocket.on('connect', () => {
      const latestToken = readStoredAuthToken() || connectedToken;
      if (latestToken) {
        sharedSocket.emit('setup', { token: latestToken });
      }
    });
  } else if (sharedSocket.connected) {
    sharedSocket.emit('setup', { token });
  }

  activeConsumers += 1;
  return sharedSocket;
};

export const releaseSocket = () => {
  activeConsumers = Math.max(0, activeConsumers - 1);
  if (activeConsumers === 0 && sharedSocket) {
    // Grace delay avoids closing WebSocket mid-handshake during React StrictMode remounts or route transitions
    cancelPendingDisconnect();
    disconnectTimer = window.setTimeout(() => {
      disconnectTimer = null;
      if (activeConsumers === 0 && sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
        connectedUserId = null;
        connectedToken = '';
      }
    }, 350);
  }
};

export const disconnectSocket = () => {
  cancelPendingDisconnect();
  activeConsumers = 0;
  if (sharedSocket) {
    sharedSocket.emit('disconnect_user');
    sharedSocket.disconnect();
    sharedSocket = null;
    connectedUserId = null;
    connectedToken = '';
  }
};
