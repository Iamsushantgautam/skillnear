/**
 * Single source of truth for displaying authenticated user profile details
 * consistently across Navbar, ProfileDrawer, BottomNavigation, Desktop & Mobile.
 */

export const getUserDisplayName = (user) => {
  const raw = String(user?.fullName || user?.name || '').trim();
  return raw || 'SkillNear Member';
};

export const getUserInitials = (name) => {
  const parts = String(name || 'U')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const createInitialsAvatar = (name = 'U') => {
  const initials = getUserInitials(name).replace(/[^A-Z0-9]/gi, '') || 'U';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#e9eaed"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#000000" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="34" font-weight="700">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
};

export const isSafeAvatarUrl = (url) => {
  const clean = String(url || '').trim();
  if (!clean) return false;
  return (
    clean.startsWith('https://') ||
    clean.startsWith('http://') ||
    clean.startsWith('data:image/') ||
    clean.startsWith('/')
  );
};

export const getUserAvatarSrc = (user, overrideAvatar = '') => {
  const candidate = String(
    overrideAvatar || user?.avatar || user?.profileImage || ''
  ).trim();
  if (isSafeAvatarUrl(candidate)) return candidate;
  return createInitialsAvatar(getUserDisplayName(user));
};

export const getUserRoleLabel = (user, { activeMode = '' } = {}) => {
  if (user?.role === 'admin') return 'Admin';
  if (user?.role === 'provider' && user?.providerDetails?.isApproved) {
    return activeMode === 'customer' ? 'Provider · Customer mode' : 'Provider';
  }
  return 'Customer';
};
