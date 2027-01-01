import {
  generateSessionId,
  createSessionTokens,
  isSessionExpiredByInactivity,
} from './generateToken.js';

const MAX_LOGIN_SESSIONS = 15;

export function parseDeviceInfo(userAgent = '') {
  const ua = String(userAgent || '').slice(0, 500);

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS\//i.test(ua) || /Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS\//i.test(ua) || /Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown device';
  if (/iPad/i.test(ua)) os = 'iPad';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let deviceType = 'desktop';
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = 'tablet';
  } else if (/iPhone|Mobile|Android/i.test(ua)) {
    deviceType = 'mobile';
  }

  return {
    deviceName: os === 'Unknown device' ? browser : `${browser} on ${os}`,
    browser,
    os,
    deviceType,
  };
}

/**
 * Creates a server-side revocable login session bound to an access JWT `sid`
 * and a hashed opaque refresh token. Prunes expired/revoked entries.
 */
export async function createLoginSession(UserModel, userId, userAgent) {
  const info = parseDeviceInfo(userAgent);
  const sessionId = generateSessionId();
  const tokens = createSessionTokens(userId, sessionId);
  const now = new Date();

  const user = await UserModel.findById(userId).select('loginSessions');
  if (!user) {
    throw new Error('User account not found while creating session.');
  }

  const existing = Array.isArray(user.loginSessions) ? user.loginSessions : [];
  const active = existing.filter(
    (s) =>
      s &&
      !s.revokedAt &&
      s.sessionId &&
      !isSessionExpiredByInactivity(s, now.getTime())
  );

  active.push({
    sessionId,
    refreshTokenHash: tokens.refreshTokenHash,
    refreshExpiresAt: tokens.refreshExpiresAt,
    revokedAt: null,
    revokedReason: '',
    deviceName: info.deviceName,
    browser: info.browser,
    os: info.os,
    deviceType: info.deviceType,
    loggedInAt: now,
    lastActiveAt: now,
  });

  // Cap active sessions strictly keeping newest MAX_LOGIN_SESSIONS
  user.loginSessions = active.slice(-MAX_LOGIN_SESSIONS);
  await user.save();

  return {
    sessionId,
    ...tokens,
  };
}

// Legacy alias kept only as a fail-closed helper if called without awaiting tokens
export async function recordLoginSession(UserModel, userId, userAgent) {
  return createLoginSession(UserModel, userId, userAgent);
}

export function disconnectSessionSockets(io, sessionId) {
  if (!io || !sessionId) return;
  const room = `session:${String(sessionId)}`;
  if (typeof io.in === 'function') {
    io.in(room).disconnectSockets?.(true);
  }
}

export function disconnectUserSockets(io, userId) {
  if (!io || !userId) return;
  const room = String(userId);
  if (typeof io.in === 'function') {
    io.in(room).disconnectSockets?.(true);
  }
}
