import assetRegistry from '../generated/assetRegistry.json' with { type: 'json' };

/**
 * Neutral monochrome inline SVG placeholder used whenever a managed asset is
 * missing or ambiguous — guarantees UI and Vite never crash on broken moves.
 */
export const MISSING_ASSET_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none">' +
      '<rect width="160" height="160" rx="16" fill="#f1f2f4"/>' +
      '<rect x="46" y="48" width="68" height="64" rx="10" stroke="#9ca3af" stroke-width="3"/>' +
      '<circle cx="67" cy="69" r="6" fill="#9ca3af"/>' +
      '<path d="M52 102l20-20 14 14 10-10 12 16" stroke="#9ca3af" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>'
  );

const stripQueryAndHash = (raw = '') => String(raw || '').split('?')[0].split('#')[0];

const isExternalOrDataUrl = (raw = '') =>
  /^https?:\/\//i.test(raw) || raw.startsWith('data:') || raw.startsWith('blob:');

const appendVersion = (url = '', version = '') => {
  const clean = stripQueryAndHash(url);
  if (!clean) return '';
  if (!version) return clean;
  return `${clean}?v=${encodeURIComponent(version)}`;
};

/**
 * Inspects a managed asset by stable assetId or legacy/current local path.
 * Never mutates external or Cloudinary URLs.
 */
export const resolveAssetEntry = (idOrPath = '') => {
  const raw = String(idOrPath || '').trim();
  if (!raw || isExternalOrDataUrl(raw)) return null;

  const byId = assetRegistry?.assetsById || {};
  const aliasToId = assetRegistry?.aliasToId || {};

  if (byId[raw]) return byId[raw];

  const clean = stripQueryAndHash(raw);
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch { /* keep original */ }
  const directId = aliasToId[clean] || aliasToId[clean.replace(/^\/+/, '')] || aliasToId[decoded] || aliasToId[decoded.replace(/^\/+/, '')];
  if (directId && byId[directId]) return byId[directId];

  return null;
};

/**
 * Shared dynamic asset resolver:
 *  - Stable asset ID (e.g. "ast_...") -> current reconciled URL with ?v=<hash8>
 *  - External / Cloudinary / data URL -> returned unchanged
 *  - Moved/renamed legacy /project-assets/... or /images/... path -> auto-redirected via alias map
 *  - Missing or ambiguous managed asset -> returns safe placeholder without crashing
 */
export const resolveAsset = (idOrPath = '', { fallback = MISSING_ASSET_PLACEHOLDER, cacheBust = true } = {}) => {
  const raw = String(idOrPath || '').trim();
  if (!raw) return fallback === MISSING_ASSET_PLACEHOLDER ? '' : fallback;

  // External & Cloudinary URLs remain completely unchanged
  if (isExternalOrDataUrl(raw)) return raw;

  const entry = resolveAssetEntry(raw);
  if (entry) {
    if (entry.status === 'active' && entry.url) {
      return cacheBust ? appendVersion(entry.url, entry.version) : entry.url;
    }
    // Missing or ambiguous asset: never guess or crash
    return fallback;
  }

  // Unmanaged root-relative path: keep as-is safely
  if (raw.startsWith('/')) return raw;
  // Unresolved asset ID: return safe placeholder rather than emitting a broken relative path
  if (raw.startsWith('ast_')) return fallback;
  return `/${raw}`;
};

export const getAssetRegistryStatus = (idOrPath = '') => {
  const entry = resolveAssetEntry(idOrPath);
  if (!entry) return { managed: false, status: 'unmanaged', url: String(idOrPath || '').trim() };
  return {
    managed: true,
    assetId: entry.id,
    status: entry.status || 'active',
    url: entry.url,
    version: entry.version || '',
    relPath: entry.relPath || '',
    candidates: Array.isArray(entry.candidates) ? entry.candidates : [],
  };
};

export const getAssetRegistrySnapshot = () => assetRegistry;
