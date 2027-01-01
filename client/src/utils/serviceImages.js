/**
 * Single source of truth for SkillNear item-card image resolution across desktop and mobile.
 *
 * Global policy:
 *   1. Exact item's own secondary image (`secondaryImage` / `serviceSecondaryImage`)
 *   2. Exact item's own primary image (`primaryImage` if defined, else `image`, else `serviceImage`)
 *   3. Empty string ('') -> caller hides the image container completely.
 *
 * Changing `DEFAULT_ITEM_IMAGE_POLICY` (or calling `setItemImagePolicy`) updates every
 * connected item card consumer automatically without editing individual pages.
 *
 * Never falls back to parent service/category covers, artwork, initials, or placeholders.
 * Category cover tiles, provider avatars, service detail galleries, and decorative banners
 * intentionally keep their own separate explicit image policies.
 */
import { resolveAssetEntry } from './assetResolver.js';

export const DEFAULT_ITEM_IMAGE_POLICY = Object.freeze(['secondary', 'primary']);

let activePolicy = [...DEFAULT_ITEM_IMAGE_POLICY];
const policyListeners = new Set();

const sanitizePolicy = (policy) => {
  if (!Array.isArray(policy)) return [...DEFAULT_ITEM_IMAGE_POLICY];
  const valid = policy
    .map((slot) => String(slot || '').trim().toLowerCase())
    .filter((slot) => slot === 'secondary' || slot === 'primary');
  return [...new Set(valid)];
};

export function getItemImagePolicy() {
  return [...activePolicy];
}

export function setItemImagePolicy(nextPolicy) {
  activePolicy =
    Array.isArray(nextPolicy) && nextPolicy.length === 0 ? [] : sanitizePolicy(nextPolicy);
  policyListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore listener errors */
    }
  });
  return getItemImagePolicy();
}

export function resetItemImagePolicy() {
  return setItemImagePolicy(DEFAULT_ITEM_IMAGE_POLICY);
}

export function subscribeItemImagePolicy(listener) {
  if (typeof listener !== 'function') return () => {};
  policyListeners.add(listener);
  return () => {
    policyListeners.delete(listener);
  };
}

const resolveManagedUrl = (url) => {
  const raw = String(url || '').trim();
  if (!raw) return '';
  const entry = resolveAssetEntry(raw);
  return entry?.status === 'active' ? entry.url : raw;
};

/**
 * Normalizes an exact item's own primary and secondary image fields without
 * preselecting a winner or copying parent/category images.
 */
export function normalizeItemImageFields(item) {
  if (!item || typeof item !== 'object') {
    return { image: '', secondaryImage: '' };
  }
  const rawSecondary = item.secondaryImage ?? item.serviceSecondaryImage ?? '';
  const rawPrimary =
    item.primaryImage !== undefined
      ? item.primaryImage
      : item.image !== undefined
      ? item.image
      : item.serviceImage !== undefined
      ? item.serviceImage
      : Array.isArray(item.images)
      ? item.images[0]?.url || item.images[0] || ''
      : '';

  const fallbackSecondary =
    !rawSecondary && Array.isArray(item.images)
      ? item.images[1]?.url || item.images[1] || ''
      : rawSecondary;

  return {
    image: String(rawPrimary || '').trim(),
    secondaryImage: String(fallbackSecondary || '').trim(),
  };
}

/**
 * Returns the exact item image fields to persist/transfer across cart, checkout, and booking
 * without preselecting a policy winner inside individual pages.
 */
export function buildItemImagePayload(item) {
  const { image, secondaryImage } = normalizeItemImageFields(item);
  return {
    image,
    secondaryImage,
    serviceImage: resolvePreferredServiceImage({ image, secondaryImage }),
  };
}

/**
 * Extracts the exact item image source for a booking summary/detail header.
 * Uses `booking.items[0]` whenever line items exist; only uses `booking.service`'s own
 * images for standalone/hourly bookings with zero line items. Never reads category images.
 */
export function getBookingItemImageSource(booking) {
  if (!booking || typeof booking !== 'object') return null;
  if (Array.isArray(booking.items) && booking.items.length > 0) {
    return booking.items[0];
  }
  if (booking.service && typeof booking.service === 'object') {
    return normalizeItemImageFields(booking.service);
  }
  return null;
}

export function getServiceImageCandidates(item, policy = activePolicy) {
  if (!item || typeof item !== 'object') return [];
  const { image, secondaryImage } = normalizeItemImageFields(item);
  const slotMap = {
    secondary: resolveManagedUrl(secondaryImage),
    primary: resolveManagedUrl(image),
  };
  const order = Array.isArray(policy) ? policy : activePolicy;
  const candidates = [];
  for (const slot of order) {
    const candidate = slotMap[slot];
    if (candidate && !candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  }
  return candidates;
}

export function resolvePreferredServiceImage(item, failedUrls = [], policy = activePolicy) {
  const failedSet = failedUrls instanceof Set ? failedUrls : new Set(failedUrls || []);
  return getServiceImageCandidates(item, policy).find((url) => url && !failedSet.has(url)) || '';
}
