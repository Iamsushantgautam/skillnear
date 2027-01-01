import { resolveAsset } from '../../../../client/src/utils/assetResolver.js';

const ALLOWED_IMAGE_EXTS = /\.(png|jpe?g|webp|svg|avif)(?:[?#].*)?$/i;

const ENV_CUSTOMER_ORIGIN = String(import.meta.env.VITE_CUSTOMER_ORIGIN || '')
  .trim()
  .replace(/\/+$/, '');

export const validateAdminImageUrl = (rawValue = '') => {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return { valid: true, normalized: '' };

  if (trimmed.includes('..') || trimmed.includes('\\')) {
    return { valid: false, error: 'Path traversal and backslashes are not allowed.' };
  }
  if (/^[a-z]:/i.test(trimmed)) {
    return {
      valid: false,
      error: 'Use a deployable public URL (e.g. /images/file.webp), not a local Windows path.',
    };
  }
  if (/^\/?public\//i.test(trimmed)) {
    return {
      valid: false,
      error: 'Do not include the /public prefix. Use /images/… directly.',
    };
  }
  if (/^\/?(client\/)?src\/assets\//i.test(trimmed)) {
    return {
      valid: false,
      error: 'Raw src/assets paths break in production. Pick the asset from Project Assets instead.',
    };
  }
  if (trimmed.startsWith('//')) {
    return { valid: false, error: 'Protocol-relative URLs are not allowed.' };
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return {
          valid: false,
          error: 'Only https://, http://, or deployable /asset paths are allowed.',
        };
      }
      return { valid: true, normalized: trimmed };
    } catch {
      return { valid: false, error: 'Enter a valid image URL.' };
    }
  }

  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!ALLOWED_IMAGE_EXTS.test(normalized)) {
    return {
      valid: false,
      error: 'Supported image extensions: .png, .jpg, .jpeg, .webp, .svg, .avif.',
    };
  }
  return { valid: true, normalized };
};

export const detectImageSourceLabel = (rawUrl = '') => {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\/res\.cloudinary\.com\//i.test(trimmed)) return 'Cloudinary';
  if (trimmed.startsWith('/project-assets/')) return 'Project asset';
  if (trimmed.startsWith('/images/') || trimmed.startsWith('/icons/') || /^\/[^/]+\.(png|jpe?g|webp|svg|avif)$/i.test(trimmed)) {
    return 'Public asset';
  }
  if (/^https?:\/\//i.test(trimmed)) return 'External URL';
  return 'Asset path';
};

/**
 * Resolves a preview URL for the Admin panel.
 * Absolute URLs stay unchanged; relative deploy paths use the configured customer origin
 * when provided (e.g. separate admin/customer domains in production), otherwise relative.
 */
export const resolveAdminPreviewUrl = (rawUrl = '', customerOrigin = '') => {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const trimmed = resolveAsset(raw, { fallback: raw, cacheBust: false });
  if (trimmed.startsWith('/')) {
    const origin = String(customerOrigin || ENV_CUSTOMER_ORIGIN || '').trim().replace(/\/+$/, '');
    // In monorepo dev/server where admin runs on localhost:5000, server mounts /images & /project-assets directly.
    if (origin && origin !== window.location.origin && !ENV_CUSTOMER_ORIGIN) {
      return trimmed;
    }
    return origin ? `${origin}${trimmed}` : trimmed;
  }
  return `/${trimmed}`;
};

export const formatFileSize = (bytes) => {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};

export const MAX_SERVICE_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
]);
