export const isSafeHttpUrl = (value) => {
  if (!value || typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const normalizeExternalUrl = (value) => {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return isSafeHttpUrl(trimmed) ? trimmed : '';
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return '';
  }
  const candidate = `https://${trimmed}`;
  return isSafeHttpUrl(candidate) ? candidate : '';
};

export const openExternalUrl = (value) => {
  const safe = normalizeExternalUrl(value);
  if (!safe || typeof window === 'undefined') return false;
  window.open(safe, '_blank', 'noopener,noreferrer');
  return true;
};

export const isSafeInternalRedirect = (pathname) => {
  if (!pathname || typeof pathname !== 'string') return false;
  return pathname.startsWith('/') && !pathname.startsWith('//') && !pathname.includes('\\');
};
