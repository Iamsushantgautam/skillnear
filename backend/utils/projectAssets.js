import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

export const CLIENT_PUBLIC_DIR = path.join(REPO_ROOT, 'client', 'public');
export const CLIENT_SRC_ASSETS_DIR = path.join(REPO_ROOT, 'client', 'src', 'assets');
export const PUBLISHED_SRC_DIR = path.join(CLIENT_PUBLIC_DIR, 'project-assets');
export const MANIFEST_PATH = path.join(BACKEND_ROOT, 'config', 'projectAssetsManifest.json');
export const ASSET_REGISTRY_PATH = path.join(BACKEND_ROOT, 'config', 'assetRegistry.json');
export const CLIENT_REGISTRY_PATH = path.join(REPO_ROOT, 'client', 'src', 'generated', 'assetRegistry.json');

export const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.avif']);
export const ALLOWED_PUBLIC_SUBDIRS = ['images', 'icons', 'project-assets'];
const ALLOWED_SCAN_PUBLIC_SUBDIRS = ['images', 'icons'];
const SKIP_TOP_PUBLIC = new Set(['favicon.png']);

const toPosix = (p) => String(p || '').split(path.sep).join('/');

/**
 * RFC-3986 path segment encoder: preserves exact server filesystem names
 * while safely encoding spaces, &, brackets (), !, ', *, #, ?, %, etc.
 */
export const encodePathSegment = (seg = '') =>
  encodeURIComponent(String(seg)).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );

export const encodePublicPath = (relPosix = '') =>
  `/${String(relPosix || '')
    .split('/')
    .filter(Boolean)
    .map(encodePathSegment)
    .join('/')}`;

export const resolveCustomerOrigin = () => {
  const raw = String(process.env.CUSTOMER_FRONTEND_URL || process.env.FRONTEND_URL || '').trim();
  if (raw) return raw.replace(/\/+$/, '');
  return 'http://localhost:5173';
};

export const hasLocalPublicDir = () => fs.existsSync(CLIENT_PUBLIC_DIR);

export const hasLocalSrcAssetsDir = () => fs.existsSync(CLIENT_SRC_ASSETS_DIR);

const isWithinRoot = (candidatePath, rootPath) => {
  try {
    const resolvedRoot = fs.realpathSync(rootPath);
    const resolvedCandidate = fs.realpathSync(candidatePath);
    const rel = path.relative(resolvedRoot, resolvedCandidate);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
};

/**
 * Validates any admin-entered image URL or deployable project asset path.
 * Explicitly blocks local Windows paths, /public prefixes, raw src/assets paths,
 * path traversal, backslashes, protocol-relative URLs, and non-image extensions.
 */
export const validateImageUrlOrPath = (rawValue = '') => {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return { valid: true, normalized: '' };

  if (trimmed.includes('..') || trimmed.includes('\\')) {
    return { valid: false, error: 'Path traversal and backslashes are not allowed.' };
  }
  if (/^[a-z]:/i.test(trimmed)) {
    return {
      valid: false,
      error: 'Use a deployable URL (e.g. /images/file.webp), not a local Windows path.',
    };
  }
  if (/^\/?public\//i.test(trimmed)) {
    return { valid: false, error: 'Do not include the /public prefix. Use /images/… directly.' };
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
  const pathOnly = normalized.split('?')[0].split('#')[0];
  let decodedPath = pathOnly;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    return { valid: false, error: 'Image path contains invalid URL encoding.' };
  }
  if (decodedPath.includes('..') || decodedPath.includes('\\')) {
    return { valid: false, error: 'Invalid image path.' };
  }
  const ext = path.extname(decodedPath).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) {
    return {
      valid: false,
      error: 'Supported image extensions: .png, .jpg, .jpeg, .webp, .svg, .avif.',
    };
  }
  return { valid: true, normalized };
};

/**
 * Recursively collects allowlisted image files without following symlinks or escaping rootDir.
 * Preserves exact original folder and file names, case, punctuation, spaces, brackets, and hyphens.
 */
export const walkAllowedImages = (rootDir, baseDir = rootDir) => {
  if (!fs.existsSync(rootDir)) return [];
  const results = [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(rootDir, entry.name);
    if (!isWithinRoot(full, baseDir)) continue;
    if (entry.isDirectory()) {
      results.push(...walkAllowedImages(full, baseDir));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
      const rel = toPosix(path.relative(baseDir, full));
      results.push({ full, rel, ext, name: entry.name });
    }
  }
  return results;
};

const buildFolderMeta = (sourceType, relPosix) => {
  const rootLabel = sourceType === 'src_asset' ? 'src/assets' : 'public';
  const dirPart = toPosix(path.dirname(relPosix));
  const segments =
    !dirPart || dirPart === '.' ? [] : dirPart.split('/').filter(Boolean);
  const folderPath = segments.length > 0 ? `${rootLabel}/${segments.join('/')}` : rootLabel;
  return {
    root: rootLabel,
    folderSegments: [rootLabel, ...segments],
    folderPath,
    folder: folderPath,
  };
};

const normalizeManifestItem = (item) => {
  if (!item || typeof item.url !== 'string' || !validateImageUrlOrPath(item.url).valid) {
    return null;
  }
  const sourceType = item.sourceType === 'src_asset' ? 'src_asset' : 'public';
  const filename = String(item.filename || path.basename(decodeURIComponent(item.url.split('?')[0])));
  let folderPath = String(item.folderPath || item.folder || '').trim();
  let folderSegments = Array.isArray(item.folderSegments)
    ? item.folderSegments.map((s) => String(s)).filter(Boolean)
    : [];

  if (folderSegments.length === 0) {
    try {
      const decodedUrl = decodeURIComponent(item.url.split('?')[0]).replace(/^\/+/, '');
      const relForMeta =
        sourceType === 'src_asset' && decodedUrl.startsWith('project-assets/')
          ? decodedUrl.slice('project-assets/'.length)
          : decodedUrl;
      const meta = buildFolderMeta(sourceType, relForMeta);
      folderPath = meta.folderPath;
      folderSegments = meta.folderSegments;
    } catch {
      const fallbackRoot = sourceType === 'src_asset' ? 'src/assets' : 'public';
      folderPath = fallbackRoot;
      folderSegments = [fallbackRoot];
    }
  }

  return {
    id: item.id || `${sourceType === 'src_asset' ? 'src' : 'pub'}:${item.url}`,
    name: String(item.name || filename),
    filename,
    root: item.root || folderSegments[0] || (sourceType === 'src_asset' ? 'src/assets' : 'public'),
    folder: folderPath,
    folderPath,
    folderSegments,
    sourceType,
    url: item.url,
    extension: String(item.extension || path.extname(filename).slice(1) || '').toLowerCase(),
    sizeBytes: Number(item.sizeBytes || 0),
  };
};

const loadManifest = () => {
  if (!fs.existsSync(MANIFEST_PATH)) return { generatedAt: null, assets: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const assets = Array.isArray(parsed?.assets)
      ? parsed.assets.map(normalizeManifestItem).filter(Boolean)
      : [];
    return {
      generatedAt: parsed?.generatedAt || null,
      assets,
    };
  } catch {
    return { generatedAt: null, assets: [] };
  }
};

/**
 * Computes a fast signature across source & public image trees so local dev can
 * auto-sync immediately whenever new images or folders are added.
 */
const computeSourceSignature = ({ srcAssetsDir, publicDir }) => {
  let count = 0;
  let maxMtime = 0;
  let totalBytes = 0;
  const parts = [];

  const absorb = (files, prefix) => {
    for (const file of files) {
      let stat;
      try {
        stat = fs.statSync(file.full);
      } catch {
        continue;
      }
      count += 1;
      totalBytes += stat.size;
      if (stat.mtimeMs > maxMtime) maxMtime = stat.mtimeMs;
      parts.push(`${prefix}:${file.rel}:${stat.size}:${Math.floor(stat.mtimeMs)}`);
    }
  };

  if (fs.existsSync(srcAssetsDir)) {
    absorb(walkAllowedImages(srcAssetsDir, srcAssetsDir), 's');
  }
  if (fs.existsSync(publicDir)) {
    for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      if (SKIP_TOP_PUBLIC.has(entry.name.toLowerCase())) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
      const full = path.join(publicDir, entry.name);
      if (!isWithinRoot(full, publicDir)) continue;
      try {
        const stat = fs.statSync(full);
        count += 1;
        totalBytes += stat.size;
        if (stat.mtimeMs > maxMtime) maxMtime = stat.mtimeMs;
        parts.push(`r:${entry.name}:${stat.size}:${Math.floor(stat.mtimeMs)}`);
      } catch {
        /* ignore disappearing file */
      }
    }
    if (srcAssetsDir === CLIENT_SRC_ASSETS_DIR && publicDir === CLIENT_PUBLIC_DIR) {
      absorb(walkAllowedImages(PUBLISHED_SRC_DIR, PUBLISHED_SRC_DIR), 'published');
    }
    for (const dirName of ALLOWED_SCAN_PUBLIC_SUBDIRS) {
      absorb(walkAllowedImages(path.join(publicDir, dirName), publicDir), 'p');
    }
  }

  parts.sort();
  return { count, totalBytes, maxMtime, key: `${count}:${totalBytes}:${parts.join('|')}` };
};

let lastSyncedSignature = '';
const fileHashCache = new Map(); // fullPath -> { size, mtimeMs, sha256 }

const computeFileSha256 = (fullPath, statOverride = null) => {
  const stat = statOverride || fs.statSync(fullPath);
  const cached = fileHashCache.get(fullPath);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached.sha256;
  }
  const buf = fs.readFileSync(fullPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  fileHashCache.set(fullPath, { size: stat.size, mtimeMs: stat.mtimeMs, sha256 });
  return sha256;
};

const mintAssetId = (sourceType, relPosix, existingIds = new Set()) => {
  const base = crypto
    .createHash('sha256')
    .update(`${sourceType}:${relPosix}`)
    .digest('hex')
    .slice(0, 12);
  let candidate = `ast_${base}`;
  let suffix = 1;
  while (existingIds.has(candidate)) {
    candidate = `ast_${base}_${suffix}`;
    suffix += 1;
  }
  return candidate;
};

const stripQueryAndHash = (rawUrl = '') => String(rawUrl || '').split('?')[0].split('#')[0];

const appendCacheVersion = (url = '', version = '') => {
  const clean = stripQueryAndHash(url);
  if (!clean || !version) return clean;
  return `${clean}?v=${encodeURIComponent(version)}`;
};

const normalizeAliasList = (rawAliases = [], currentUrl = '', currentRel = '') => {
  const seen = new Set();
  const list = [];
  for (const raw of Array.isArray(rawAliases) ? rawAliases : []) {
    const cleaned = String(raw || '').trim();
    if (!cleaned || cleaned === currentUrl || cleaned === currentRel || seen.has(cleaned)) continue;
    seen.add(cleaned);
    list.push(cleaned);
  }
  return list.slice(-25);
};

const writeJsonAtomic = (filePath, payload, { skipIfUnchanged = true } = {}) => {
  const nextSerialized = `${JSON.stringify(payload, null, 2)}\n`;
  if (skipIfUnchanged && fs.existsSync(filePath)) {
    try {
      const prevRaw = fs.readFileSync(filePath, 'utf8');
      const prevObj = JSON.parse(prevRaw);
      const comparablePrev = JSON.stringify({ ...prevObj, generatedAt: null });
      const comparableNext = JSON.stringify({ ...payload, generatedAt: null });
      if (comparablePrev === comparableNext) {
        return false;
      }
    } catch {
      /* overwrite unreadable/corrupt file */
    }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, nextSerialized, 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Brief retry for Windows antivirus/indexer locks
    try {
      fs.copyFileSync(tmpPath, filePath);
      fs.unlinkSync(tmpPath);
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          /* ignore */
        }
      }
      throw err;
    }
  }
  return true;
};

const loadRegistryFile = (registryPath = ASSET_REGISTRY_PATH) => {
  if (!registryPath || !fs.existsSync(registryPath)) {
    return { generatedAt: null, version: 1, assets: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    const assets = Array.isArray(parsed?.assets) ? parsed.assets.filter((a) => a && a.assetId) : [];
    return {
      generatedAt: parsed?.generatedAt || null,
      version: Number(parsed?.version || 1),
      assets,
    };
  } catch {
    return { generatedAt: null, version: 1, assets: [] };
  }
};

// Resolve previous deployable URLs after explicit hash-verified cleanup.
export const resolveLocalAssetAlias = (raw = '') => {
  const clean = stripQueryAndHash(raw);
  if (!/^\/(?:project-assets|images)\//.test(clean)) return '';
  try {
    const registry = JSON.parse(fs.readFileSync(CLIENT_REGISTRY_PATH, 'utf8'));
    let decoded = clean;
    try { decoded = decodeURIComponent(clean); } catch { /* keep encoded */ }
    const id = registry.aliasToId?.[clean] || registry.aliasToId?.[decoded];
    const entry = registry.assetsById?.[id];
    return entry?.status === 'active' && entry.url !== clean && entry.url !== decoded && entry.url.startsWith('/project-assets/') ? entry.url : '';
  } catch { return ''; }
};

const buildClientRegistryPayload = (registryAssets = [], generatedAt = new Date().toISOString()) => {
  const assetsById = {};
  const aliasToId = {};
  const ambiguousAliases = new Set();

  const registerAlias = (rawKey, assetId) => {
    const key = stripQueryAndHash(rawKey).trim();
    if (!key) return;
    if (ambiguousAliases.has(key)) return;
    if (aliasToId[key] && aliasToId[key] !== assetId) {
      if (assetsById[aliasToId[key]]?.url === assetsById[assetId]?.url) return;
      delete aliasToId[key];
      ambiguousAliases.add(key);
      return;
    }
    aliasToId[key] = assetId;
  };

  for (const entry of registryAssets) {
    if (!entry?.assetId) continue;
    assetsById[entry.assetId] = {
      id: entry.assetId,
      url: entry.url,
      version: entry.version || '',
      status: entry.status || 'active',
      relPath: entry.currentRelPath,
      sourceType: entry.sourceType,
      filename: entry.filename,
      folderPath: entry.folderPath,
      ...(entry.status === 'ambiguous' && Array.isArray(entry.candidates)
        ? {
            candidates: entry.candidates.map((c) => ({
              relPath: c.relPath,
              url: c.url,
              folderPath: c.folderPath,
              filename: c.filename,
            })),
          }
        : {}),
    };
    if (entry.status === 'active' || entry.status === 'missing' || entry.status === 'ambiguous') {
      registerAlias(entry.url, entry.assetId);
      registerAlias(entry.currentRelPath, entry.assetId);
      if (entry.sourceType === 'src_asset') {
        registerAlias(`src/assets/${entry.currentRelPath}`, entry.assetId);
      }
      for (const alias of Array.isArray(entry.aliases) ? entry.aliases : []) {
        registerAlias(alias, entry.assetId);
      }
    }
  }

  return {
    generatedAt,
    assetsById,
    aliasToId,
  };
};

const reconcileRegistryEntries = ({ existingAssets = [], diskFiles = [] }) => {
  const nowIso = new Date().toISOString();
  const usedIds = new Set(existingAssets.map((a) => a.assetId).filter(Boolean));
  const diskByKey = new Map(diskFiles.map((f) => [`${f.sourceType}:${f.rel}`, f]));
  const matchedDiskKeys = new Set();
  const matchedRegistryIds = new Set();
  const nextById = new Map();
  const reconciledMoves = [];
  const replacedInPlace = [];

  // Pass 1: exact (sourceType, currentRelPath) matches keep their stable assetId
  for (const prev of existingAssets) {
    const key = `${prev.sourceType}:${prev.currentRelPath}`;
    const live = diskByKey.get(key);
    if (!live) continue;
    matchedDiskKeys.add(key);
    matchedRegistryIds.add(prev.assetId);
    const hashChanged = Boolean(prev.sha256 && prev.sha256 !== live.sha256);
    if (hashChanged) {
      replacedInPlace.push({ assetId: prev.assetId, relPath: live.rel, oldHash: prev.sha256, newHash: live.sha256 });
    }
    const folderMeta = buildFolderMeta(live.sourceType, live.rel);
    const nextEntry = {
      assetId: prev.assetId,
      sourceType: live.sourceType,
      currentRelPath: live.rel,
      url: live.url,
      sha256: live.sha256,
      version: live.sha256.slice(0, 8),
      sizeBytes: live.sizeBytes,
      filename: live.name,
      folderPath: folderMeta.folderPath,
      folderSegments: folderMeta.folderSegments,
      extension: live.ext.slice(1).toLowerCase(),
      status: 'active',
      candidates: [],
      aliases: normalizeAliasList(prev.aliases, live.url, live.rel),
      replacedFromHash: hashChanged ? prev.sha256 : prev.replacedFromHash || null,
      updatedAt: hashChanged || prev.status !== 'active' ? nowIso : prev.updatedAt || nowIso,
    };
    nextById.set(prev.assetId, nextEntry);
  }

  // Group unmatched registry entries and unmatched disk files by (sourceType, sha256)
  const unmatchedRegByHash = new Map();
  for (const prev of existingAssets) {
    if (matchedRegistryIds.has(prev.assetId)) continue;
    const hKey = `${prev.sourceType}:${prev.sha256 || ''}`;
    if (!unmatchedRegByHash.has(hKey)) unmatchedRegByHash.set(hKey, []);
    unmatchedRegByHash.get(hKey).push(prev);
  }

  const unmatchedDiskByHash = new Map();
  for (const file of diskFiles) {
    const key = `${file.sourceType}:${file.rel}`;
    if (matchedDiskKeys.has(key)) continue;
    const hKey = `${file.sourceType}:${file.sha256}`;
    if (!unmatchedDiskByHash.has(hKey)) unmatchedDiskByHash.set(hKey, []);
    unmatchedDiskByHash.get(hKey).push(file);
  }

  const allDiskByHash = new Map();
  for (const file of diskFiles) {
    const hKey = `${file.sourceType}:${file.sha256}`;
    if (!allDiskByHash.has(hKey)) allDiskByHash.set(hKey, []);
    allDiskByHash.get(hKey).push(file);
  }

  const claimedDiskForAmbiguous = new Set();
  const supersededIds = new Set();

  // Pass 2: unique rename/move reconciliation (including copy-then-delete; never guesses on duplicates)
  for (const prev of existingAssets) {
    if (matchedRegistryIds.has(prev.assetId)) continue;
    const hKey = `${prev.sourceType}:${prev.sha256 || ''}`;
    const regMatches = prev.sha256 ? unmatchedRegByHash.get(hKey) || [] : [prev];
    const diskMatches = prev.sha256 ? unmatchedDiskByHash.get(hKey) || [] : [];

    if (regMatches.every((r) => r.currentRelPath === prev.currentRelPath) && diskMatches.length === 1) {
      const target = diskMatches[0];
      const dKey = `${target.sourceType}:${target.rel}`;
      matchedDiskKeys.add(dKey);
      const folderMeta = buildFolderMeta(target.sourceType, target.rel);
      const mergedAliases = normalizeAliasList(
        [...(Array.isArray(prev.aliases) ? prev.aliases : []), prev.currentRelPath, prev.url],
        target.url,
        target.rel
      );
      nextById.set(prev.assetId, {
        assetId: prev.assetId,
        sourceType: target.sourceType,
        currentRelPath: target.rel,
        url: target.url,
        sha256: target.sha256,
        version: target.sha256.slice(0, 8),
        sizeBytes: target.sizeBytes,
        filename: target.name,
        folderPath: folderMeta.folderPath,
        folderSegments: folderMeta.folderSegments,
        extension: target.ext.slice(1).toLowerCase(),
        status: 'active',
        candidates: [],
        aliases: mergedAliases,
        replacedFromHash: prev.replacedFromHash || null,
        updatedAt: nowIso,
      });
      reconciledMoves.push({
        assetId: prev.assetId,
        sourceType: target.sourceType,
        from: prev.currentRelPath,
        to: target.rel,
        fromUrl: prev.url,
        toUrl: target.url,
      });
    } else if (diskMatches.length > 0) {
      // Ambiguous duplicate move/rename — NEVER guess
      for (const d of diskMatches) {
        claimedDiskForAmbiguous.add(`${d.sourceType}:${d.rel}`);
      }
      nextById.set(prev.assetId, {
        ...prev,
        status: 'ambiguous',
        candidates: diskMatches.map((d) => {
          const fm = buildFolderMeta(d.sourceType, d.rel);
          return {
            relPath: d.rel,
            url: d.url,
            folderPath: fm.folderPath,
            filename: d.name,
            sizeBytes: d.sizeBytes,
            sha256: d.sha256,
          };
        }),
        updatedAt: nowIso,
      });
    } else {
      // Handle copy-then-delete moves: if the disappeared asset has exactly ONE matching file
      // anywhere on disk (and its auto-minted entry has no conflicting aliases), preserve the
      // original stable assetId instead of leaving a dead "missing" entry.
      const globalMatches = prev.sha256 ? allDiskByHash.get(hKey) || [] : [];
      if (regMatches.every((r) => r.currentRelPath === prev.currentRelPath) && globalMatches.length === 1) {
        const target = globalMatches[0];
        const existingTargetEntry = Array.from(nextById.values()).find(
          (e) =>
            e.assetId !== prev.assetId &&
            e.sourceType === target.sourceType &&
            e.currentRelPath === target.rel
        );
        if (existingTargetEntry && (!existingTargetEntry.aliases || existingTargetEntry.aliases.length === 0)) {
          supersededIds.add(existingTargetEntry.assetId);
        }
        const folderMeta = buildFolderMeta(target.sourceType, target.rel);
        const mergedAliases = normalizeAliasList(
          [...(Array.isArray(prev.aliases) ? prev.aliases : []), prev.currentRelPath, prev.url],
          target.url,
          target.rel
        );
        nextById.set(prev.assetId, {
          assetId: prev.assetId,
          sourceType: target.sourceType,
          currentRelPath: target.rel,
          url: target.url,
          sha256: target.sha256,
          version: target.sha256.slice(0, 8),
          sizeBytes: target.sizeBytes,
          filename: target.name,
          folderPath: folderMeta.folderPath,
          folderSegments: folderMeta.folderSegments,
          extension: target.ext.slice(1).toLowerCase(),
          status: 'active',
          candidates: [],
          aliases: mergedAliases,
          replacedFromHash: prev.replacedFromHash || null,
          updatedAt: nowIso,
        });
        reconciledMoves.push({
          assetId: prev.assetId,
          sourceType: target.sourceType,
          from: prev.currentRelPath,
          to: target.rel,
          fromUrl: prev.url,
          toUrl: target.url,
          via: 'copy-then-delete',
        });
      } else if (globalMatches.length > 1) {
        nextById.set(prev.assetId, {
          ...prev,
          status: 'ambiguous',
          candidates: globalMatches.map((d) => {
            const fm = buildFolderMeta(d.sourceType, d.rel);
            return {
              relPath: d.rel,
              url: d.url,
              folderPath: fm.folderPath,
              filename: d.name,
              sizeBytes: d.sizeBytes,
              sha256: d.sha256,
            };
          }),
          updatedAt: nowIso,
        });
      } else {
        // Disappeared with no matching disk file — keep entry flagged missing so references don't crash
        nextById.set(prev.assetId, {
          ...prev,
          status: 'missing',
          candidates: [],
          updatedAt: prev.status === 'missing' ? prev.updatedAt || nowIso : nowIso,
        });
      }
    }
  }

  for (const dropId of supersededIds) {
    nextById.delete(dropId);
  }

  // Pass 3: genuinely new disk files (not claimed by unique move or ambiguous duplicate group)
  for (const file of diskFiles) {
    const key = `${file.sourceType}:${file.rel}`;
    if (matchedDiskKeys.has(key) || claimedDiskForAmbiguous.has(key)) continue;
    const assetId = mintAssetId(file.sourceType, file.rel, usedIds);
    usedIds.add(assetId);
    const folderMeta = buildFolderMeta(file.sourceType, file.rel);
    nextById.set(assetId, {
      assetId,
      sourceType: file.sourceType,
      currentRelPath: file.rel,
      url: file.url,
      sha256: file.sha256,
      version: file.sha256.slice(0, 8),
      sizeBytes: file.sizeBytes,
      filename: file.name,
      folderPath: folderMeta.folderPath,
      folderSegments: folderMeta.folderSegments,
      extension: file.ext.slice(1).toLowerCase(),
      status: 'active',
      candidates: [],
      aliases: [],
      replacedFromHash: null,
      updatedAt: nowIso,
    });
  }

  const assets = Array.from(nextById.values()).sort((a, b) => {
    if (a.folderPath !== b.folderPath) {
      return a.folderPath.localeCompare(b.folderPath, undefined, { numeric: true });
    }
    if (a.filename !== b.filename) {
      return a.filename.localeCompare(b.filename, undefined, { numeric: true });
    }
    return a.assetId.localeCompare(b.assetId);
  });

  return { assets, reconciledMoves, replacedInPlace };
};

/**
 * Synchronizes every allowed image from client/src/assets into client/public/project-assets
 * preserving EXACT folder hierarchy, case, spaces, punctuation, brackets, hyphens, AND both PNG/WebP formats.
 * Reconciles the stable-ID Asset Registry using SHA-256 content hashing (never guesses duplicates).
 * Additive-only on published files: never renames, moves, or deletes original files.
 */
export const syncProjectAssets = ({
  srcAssetsDir = CLIENT_SRC_ASSETS_DIR,
  publicDir = CLIENT_PUBLIC_DIR,
  publishedSrcDir = PUBLISHED_SRC_DIR,
  manifestPath = MANIFEST_PATH,
  registryPath = null,
  clientRegistryPath = null,
  writeManifest = true,
} = {}) => {
  const isDefaultRepoPaths =
    srcAssetsDir === CLIENT_SRC_ASSETS_DIR &&
    publicDir === CLIENT_PUBLIC_DIR &&
    publishedSrcDir === PUBLISHED_SRC_DIR;
  const effectiveRegistryPath =
    registryPath !== null
      ? registryPath
      : isDefaultRepoPaths
        ? ASSET_REGISTRY_PATH
        : null;
  const effectiveClientRegistryPath =
    clientRegistryPath !== null
      ? clientRegistryPath
      : isDefaultRepoPaths
        ? CLIENT_REGISTRY_PATH
        : null;

  const diskFiles = [];
  const srcEntries = [];
  const pubEntries = [];
  let copiedCount = 0;

  if (fs.existsSync(srcAssetsDir)) {
    const srcFiles = walkAllowedImages(srcAssetsDir, srcAssetsDir);
    fs.mkdirSync(publishedSrcDir, { recursive: true });

    for (const file of srcFiles) {
      const dest = path.join(publishedSrcDir, ...file.rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const srcStat = fs.statSync(file.full);
      let needsCopy = !fs.existsSync(dest);
      if (!needsCopy) {
        const destStat = fs.statSync(dest);
        needsCopy = destStat.size !== srcStat.size || srcStat.mtimeMs > destStat.mtimeMs + 1;
      }
      if (needsCopy) {
        fs.copyFileSync(file.full, dest);
        copiedCount += 1;
      }

      const sha256 = computeFileSha256(file.full, srcStat);
      const url = encodePublicPath(`project-assets/${file.rel}`);
      diskFiles.push({
        sourceType: 'src_asset',
        rel: file.rel,
        name: file.name,
        ext: file.ext,
        url,
        sizeBytes: srcStat.size,
        sha256,
      });

      const folderMeta = buildFolderMeta('src_asset', file.rel);
      srcEntries.push({
        id: `src:${file.rel}`,
        name: file.name,
        filename: file.name,
        root: folderMeta.root,
        folder: folderMeta.folderPath,
        folderPath: folderMeta.folderPath,
        folderSegments: folderMeta.folderSegments,
        sourceType: 'src_asset',
        url,
        extension: file.ext.slice(1).toLowerCase(),
        sizeBytes: srcStat.size,
        version: sha256.slice(0, 8),
        displayUrl: appendCacheVersion(url, sha256.slice(0, 8)),
      });
    }
  }

  // Keep any existing previously published project-assets entries selectable & valid in manifest
  const seenUrls = new Set(srcEntries.map((item) => item.url));
  if (fs.existsSync(publishedSrcDir)) {
    const publishedFiles = walkAllowedImages(publishedSrcDir, publishedSrcDir);
    for (const file of publishedFiles) {
      const url = encodePublicPath(`project-assets/${file.rel}`);
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      let stat; try { stat = fs.statSync(file.full); } catch (error) { if (error?.code === "ENOENT") continue; throw error; }
      const sha256 = computeFileSha256(file.full, stat);
      // The repository now stores canonical assets directly in public/project-assets.
      if (isDefaultRepoPaths) diskFiles.push({ sourceType: 'src_asset', rel: file.rel, name: file.name, ext: file.ext, url, sizeBytes: stat.size, sha256 });
      const folderMeta = buildFolderMeta('src_asset', file.rel);
      srcEntries.push({
        id: `src:${file.rel}`,
        name: file.name,
        filename: file.name,
        root: folderMeta.root,
        folder: folderMeta.folderPath,
        folderPath: folderMeta.folderPath,
        folderSegments: folderMeta.folderSegments,
        sourceType: 'src_asset',
        url,
        extension: file.ext.slice(1).toLowerCase(),
        sizeBytes: stat.size,
        version: sha256.slice(0, 8),
        displayUrl: appendCacheVersion(url, sha256.slice(0, 8)),
        isLegacyCopy: true,
      });
    }
  }

  if (fs.existsSync(publicDir)) {
    for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      if (SKIP_TOP_PUBLIC.has(entry.name.toLowerCase())) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
      const full = path.join(publicDir, entry.name);
      if (!isWithinRoot(full, publicDir)) continue;
      const stat = fs.statSync(full);
      const sha256 = computeFileSha256(full, stat);
      const url = encodePublicPath(entry.name);
      diskFiles.push({
        sourceType: 'public',
        rel: entry.name,
        name: entry.name,
        ext,
        url,
        sizeBytes: stat.size,
        sha256,
      });
      const folderMeta = buildFolderMeta('public', entry.name);
      pubEntries.push({
        id: `pub:${entry.name}`,
        name: entry.name,
        filename: entry.name,
        root: folderMeta.root,
        folder: folderMeta.folderPath,
        folderPath: folderMeta.folderPath,
        folderSegments: folderMeta.folderSegments,
        sourceType: 'public',
        url,
        extension: ext.slice(1).toLowerCase(),
        sizeBytes: stat.size,
        version: sha256.slice(0, 8),
        displayUrl: appendCacheVersion(url, sha256.slice(0, 8)),
      });
    }

    for (const dirName of ALLOWED_SCAN_PUBLIC_SUBDIRS) {
      const dirFull = path.join(publicDir, dirName);
      for (const file of walkAllowedImages(dirFull, publicDir)) {
        let stat; try { stat = fs.statSync(file.full); } catch (error) { if (error?.code === "ENOENT") continue; throw error; }
        const sha256 = computeFileSha256(file.full, stat);
        const url = encodePublicPath(file.rel);
        diskFiles.push({
          sourceType: 'public',
          rel: file.rel,
          name: file.name,
          ext: file.ext,
          url,
          sizeBytes: stat.size,
          sha256,
        });
        const folderMeta = buildFolderMeta('public', file.rel);
        pubEntries.push({
          id: `pub:${file.rel}`,
          name: file.name,
          filename: file.name,
          root: folderMeta.root,
          folder: folderMeta.folderPath,
          folderPath: folderMeta.folderPath,
          folderSegments: folderMeta.folderSegments,
          sourceType: 'public',
          url,
          extension: file.ext.slice(1).toLowerCase(),
          sizeBytes: stat.size,
          version: sha256.slice(0, 8),
          displayUrl: appendCacheVersion(url, sha256.slice(0, 8)),
        });
      }
    }
  }

  // Reconcile stable-ID asset registry against authoritative source files only
  const prevRegistry = effectiveRegistryPath
    ? loadRegistryFile(effectiveRegistryPath)
    : { generatedAt: null, version: 1, assets: [] };
  const { assets: registryAssets, reconciledMoves, replacedInPlace } = reconcileRegistryEntries({
    existingAssets: prevRegistry.assets,
    diskFiles,
  });

  const regByUrl = new Map(
    registryAssets
      .filter((r) => r.status === 'active')
      .map((r) => [r.url, r])
  );

  const assets = [...pubEntries, ...srcEntries]
    .map((entry) => {
      const reg = regByUrl.get(entry.url);
      if (!reg) {
        return {
          ...entry,
          status: entry.isLegacyCopy ? 'legacy' : 'active',
        };
      }
      return {
        ...entry,
        assetId: reg.assetId,
        version: reg.version,
        displayUrl: appendCacheVersion(entry.url, reg.version),
        status: reg.status,
      };
    })
    .sort((a, b) => {
      if (a.folderPath !== b.folderPath) {
        return a.folderPath.localeCompare(b.folderPath, undefined, { numeric: true });
      }
      return a.filename.localeCompare(b.filename, undefined, { numeric: true });
    });

  const generatedAt = new Date().toISOString();
  const manifest = {
    generatedAt,
    allowedExtensions: [...ALLOWED_IMAGE_EXTS],
    assets,
  };
  const registryPayload = {
    generatedAt,
    version: 1,
    assets: registryAssets,
  };
  const clientRegistryPayload = buildClientRegistryPayload(registryAssets, generatedAt);

  let filesChanged = false;
  if (writeManifest) {
    const manifestUpdated = writeJsonAtomic(manifestPath, manifest);
    const registryUpdated = effectiveRegistryPath
      ? writeJsonAtomic(effectiveRegistryPath, registryPayload)
      : false;
    const clientUpdated = effectiveClientRegistryPath
      ? writeJsonAtomic(effectiveClientRegistryPath, clientRegistryPayload)
      : false;
    filesChanged = manifestUpdated || registryUpdated || clientUpdated;
  }

  if (isDefaultRepoPaths) {
    lastSyncedSignature = computeSourceSignature({ srcAssetsDir, publicDir }).key;
  }

  const missingCount = registryAssets.filter((a) => a.status === 'missing').length;
  const ambiguousCount = registryAssets.filter((a) => a.status === 'ambiguous').length;

  return {
    copiedCount,
    srcCount: srcEntries.length,
    publicCount: pubEntries.length,
    totalCount: assets.length,
    registryCount: registryAssets.length,
    reconciledMoves,
    replacedInPlace,
    missingCount,
    ambiguousCount,
    filesChanged,
    generatedAt,
    assets,
    registryAssets,
  };
};

/**
 * Resolves a missing or ambiguous managed asset explicitly chosen by an admin
 * while preserving its stable assetId and redirecting old aliases cleanly.
 */
export const resolveProjectAssetIssue = ({
  assetId,
  targetUrl = '',
  targetRelPath = '',
  registryPath = ASSET_REGISTRY_PATH,
  manifestPath = MANIFEST_PATH,
  clientRegistryPath = CLIENT_REGISTRY_PATH,
  srcAssetsDir = CLIENT_SRC_ASSETS_DIR,
  publicDir = CLIENT_PUBLIC_DIR,
  publishedSrcDir = PUBLISHED_SRC_DIR,
} = {}) => {
  const cleanId = String(assetId || '').trim();
  if (!cleanId) {
    return { ok: false, statusCode: 400, message: 'Asset ID is required.' };
  }

  const reg = loadRegistryFile(registryPath);
  const idx = reg.assets.findIndex((a) => a.assetId === cleanId);
  if (idx === -1) {
    return { ok: false, statusCode: 404, message: 'Managed asset not found.' };
  }

  const prev = reg.assets[idx];
  const candidateUrl = String(targetUrl || '').trim();
  const check = candidateUrl ? validateImageUrlOrPath(candidateUrl) : { valid: true, normalized: '' };
  if (candidateUrl && !check.valid) {
    return { ok: false, statusCode: 400, message: check.error || 'Invalid target image URL.' };
  }

  let nextRel = String(targetRelPath || '').trim();
  let nextUrl = stripQueryAndHash(check.normalized || '');
  let nextSourceType = prev.sourceType;
  let nextSha256 = prev.sha256 || '';
  let nextSizeBytes = prev.sizeBytes || 0;

  if (!nextRel && nextUrl.startsWith('/project-assets/')) {
    nextSourceType = 'src_asset';
    nextRel = decodeURIComponent(nextUrl.slice('/project-assets/'.length));
  } else if (!nextRel && nextUrl.startsWith('/')) {
    nextSourceType = 'public';
    nextRel = decodeURIComponent(nextUrl.slice(1));
  }

  if (nextUrl && /^https?:\/\//i.test(nextUrl)) {
    // External / Cloudinary URL replacement: preserve assetId, point to external URL unchanged
    const updated = {
      ...prev,
      url: nextUrl,
      status: 'active',
      candidates: [],
      aliases: normalizeAliasList(
        [...(prev.aliases || []), prev.url, prev.currentRelPath],
        nextUrl,
        prev.currentRelPath
      ),
      updatedAt: new Date().toISOString(),
    };
    reg.assets[idx] = updated;
    const generatedAt = new Date().toISOString();
    writeJsonAtomic(registryPath, { ...reg, generatedAt }, { skipIfUnchanged: false });
    if (clientRegistryPath) {
      writeJsonAtomic(clientRegistryPath, buildClientRegistryPayload(reg.assets, generatedAt), {
        skipIfUnchanged: false,
      });
    }
    return { ok: true, asset: updated };
  }

  let diskBase = nextSourceType === 'src_asset' ? srcAssetsDir : publicDir;
  if (nextSourceType === 'src_asset' && !fs.existsSync(path.join(diskBase, ...nextRel.split('/')))) diskBase = publishedSrcDir;
  const fullCandidate = nextRel ? path.join(diskBase, ...nextRel.split('/')) : '';
  if (!fullCandidate || !fs.existsSync(fullCandidate) || !isWithinRoot(fullCandidate, diskBase)) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Selected replacement file does not exist inside approved asset directories.',
    };
  }

  const stat = fs.statSync(fullCandidate);
  nextSha256 = computeFileSha256(fullCandidate, stat);
  nextSizeBytes = stat.size;
  const folderMeta = buildFolderMeta(nextSourceType, nextRel);
  nextUrl =
    nextSourceType === 'src_asset'
      ? encodePublicPath(`project-assets/${nextRel}`)
      : encodePublicPath(nextRel);

  const updated = {
    ...prev,
    sourceType: nextSourceType,
    currentRelPath: nextRel,
    url: nextUrl,
    sha256: nextSha256,
    version: nextSha256.slice(0, 8),
    sizeBytes: nextSizeBytes,
    filename: path.basename(nextRel),
    folderPath: folderMeta.folderPath,
    folderSegments: folderMeta.folderSegments,
    extension: path.extname(nextRel).slice(1).toLowerCase(),
    status: 'active',
    candidates: [],
    aliases: normalizeAliasList(
      [...(prev.aliases || []), prev.currentRelPath, prev.url],
      nextUrl,
      nextRel
    ),
    updatedAt: new Date().toISOString(),
  };

  reg.assets[idx] = updated;
  const generatedAt = new Date().toISOString();
  writeJsonAtomic(registryPath, { ...reg, generatedAt }, { skipIfUnchanged: false });
  syncProjectAssets({
    srcAssetsDir,
    publicDir,
    publishedSrcDir,
    manifestPath,
    registryPath,
    clientRegistryPath,
    writeManifest: true,
  });

  return { ok: true, asset: updated };
};

/**
 * Starts a debounced recursive file watcher over approved source asset directories
 * (never watches the generated output dir client/public/project-assets).
 */
export const startProjectAssetsWatcher = ({
  srcAssetsDir = CLIENT_SRC_ASSETS_DIR,
  publicDir = CLIENT_PUBLIC_DIR,
  publishedSrcDir = PUBLISHED_SRC_DIR,
  manifestPath = MANIFEST_PATH,
  registryPath = ASSET_REGISTRY_PATH,
  clientRegistryPath = null,
  debounceMs = 180,
  onSync = null,
} = {}) => {
  const watchers = [];
  let timer = null;
  let running = false;
  let pendingAgain = false;
  let closed = false;

  const runReconcile = () => {
    if (closed) return;
    if (running) {
      pendingAgain = true;
      return;
    }
    running = true;
    try {
      const result = syncProjectAssets({
        srcAssetsDir,
        publicDir,
        publishedSrcDir,
        manifestPath,
        registryPath,
        clientRegistryPath,
        writeManifest: true,
      });
      if (result.filesChanged || result.reconciledMoves.length > 0 || result.replacedInPlace.length > 0) {
        onSync?.(result);
      }
    } catch (err) {
      console.error('[projectAssets] Watch reconciliation error:', err?.message || err);
    } finally {
      running = false;
      if (pendingAgain && !closed) {
        pendingAgain = false;
        schedule();
      }
    }
  };

  const schedule = (filename = '') => {
    if (closed) return;
    const raw = String(filename || '');
    if (raw && (raw.endsWith('.tmp') || raw.includes('.tmp.'))) return;
    if (raw && raw.replace(/\\/g, '/').startsWith('project-assets/') && publishedSrcDir !== PUBLISHED_SRC_DIR) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(runReconcile, debounceMs);
  };

  const watchDir = (dir, recursive) => {
    if (!fs.existsSync(dir)) return;
    try {
      const w = fs.watch(dir, { recursive }, (_eventType, filename) => {
        schedule(filename || '');
      });
      w.on('error', (err) => {
        console.warn('[projectAssets] Watcher warning on', dir, err?.message || err);
      });
      watchers.push(w);
    } catch (err) {
      console.warn('[projectAssets] Could not watch', dir, err?.message || err);
    }
  };

  watchDir(srcAssetsDir, true);
  watchDir(publicDir, false);
  if (publishedSrcDir === PUBLISHED_SRC_DIR) watchDir(publishedSrcDir, true);
  for (const sub of ALLOWED_SCAN_PUBLIC_SUBDIRS) {
    watchDir(path.join(publicDir, sub), true);
  }

  return {
    close() {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      for (const w of watchers) {
        try {
          w.close();
        } catch {
          /* ignore */
        }
      }
    },
  };
};

const scanLivePublicAssets = (publicDir = CLIENT_PUBLIC_DIR) => {
  if (!fs.existsSync(publicDir)) return [];
  const entries = [];

  for (const entry of fs.readdirSync(publicDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    if (SKIP_TOP_PUBLIC.has(entry.name.toLowerCase())) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
    const full = path.join(publicDir, entry.name);
    if (!isWithinRoot(full, publicDir)) continue;
    const stat = fs.statSync(full);
    const folderMeta = buildFolderMeta('public', entry.name);
    entries.push({
      id: `pub:${entry.name}`,
      name: entry.name,
      filename: entry.name,
      root: folderMeta.root,
      folder: folderMeta.folderPath,
      folderPath: folderMeta.folderPath,
      folderSegments: folderMeta.folderSegments,
      sourceType: 'public',
      url: encodePublicPath(entry.name),
      extension: ext.slice(1).toLowerCase(),
      sizeBytes: stat.size,
    });
  }

  for (const dirName of ALLOWED_PUBLIC_SUBDIRS) {
    const dirFull = path.join(publicDir, dirName);
    const isPublishedSrc = dirName === 'project-assets';
    for (const file of walkAllowedImages(dirFull, publicDir)) {
      let stat; try { stat = fs.statSync(file.full); } catch (error) { if (error?.code === "ENOENT") continue; throw error; }
      const relForFolder = isPublishedSrc
        ? file.rel.replace(/^project-assets\//, '')
        : file.rel;
      const folderMeta = buildFolderMeta(isPublishedSrc ? 'src_asset' : 'public', relForFolder);
      entries.push({
        id: `${isPublishedSrc ? 'src' : 'pub'}:${relForFolder}`,
        name: file.name,
        filename: file.name,
        root: folderMeta.root,
        folder: folderMeta.folderPath,
        folderPath: folderMeta.folderPath,
        folderSegments: folderMeta.folderSegments,
        sourceType: isPublishedSrc ? 'src_asset' : 'public',
        url: encodePublicPath(file.rel),
        extension: file.ext.slice(1).toLowerCase(),
        sizeBytes: stat.size,
      });
    }
  }

  return entries;
};

/**
 * Builds a deterministic nested folder tree preserving exact names and recursive counts.
 */
export const buildAssetFolderTree = (assets = []) => {
  const rootMap = new Map();

  const ensureNode = (map, name, fullPath, parentPath) => {
    if (!map.has(name)) {
      map.set(name, {
        name,
        path: fullPath,
        parentPath,
        directCount: 0,
        totalCount: 0,
        childrenMap: new Map(),
      });
    }
    return map.get(name);
  };

  for (const asset of assets) {
    const segs = Array.isArray(asset.folderSegments) && asset.folderSegments.length > 0
      ? asset.folderSegments
      : String(asset.folderPath || asset.folder || 'public').split('/').filter(Boolean);

    let currentMap = rootMap;
    let currentPath = '';
    let parentPath = '';
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      currentPath = currentPath ? `${currentPath}/${seg}` : seg;
      const node = ensureNode(currentMap, seg, currentPath, parentPath);
      node.totalCount += 1;
      if (i === segs.length - 1) node.directCount += 1;
      parentPath = currentPath;
      currentMap = node.childrenMap;
    }
  }

  const finalize = (map) =>
    Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map(({ childrenMap, ...rest }) => ({
        ...rest,
        children: finalize(childrenMap),
      }));

  return finalize(rootMap);
};

/**
 * Returns allowlisted project assets from synced manifest + live public directories.
 * Automatically re-syncs when local source files change or refresh=true is requested.
 */
export const getAllowlistedProjectAssets = ({
  search = '',
  folder = '',
  recursive = false,
  refresh = false,
} = {}) => {
  let manifestInfo = null;
  let syncPerformed = false;

  if (hasLocalSrcAssetsDir() || hasLocalPublicDir()) {
    const currentSig = computeSourceSignature({
      srcAssetsDir: CLIENT_SRC_ASSETS_DIR,
      publicDir: CLIENT_PUBLIC_DIR,
    });
    const manifestExists = fs.existsSync(MANIFEST_PATH);
    if (refresh || !manifestExists || currentSig.key !== lastSyncedSignature) {
      const result = syncProjectAssets();
      manifestInfo = { generatedAt: result.generatedAt, assets: result.assets };
      syncPerformed = true;
    }
  }

  if (!manifestInfo) {
    manifestInfo = loadManifest();
  }

  const byUrl = new Map();
  for (const item of manifestInfo.assets) {
    byUrl.set(item.url, item);
  }
  for (const item of scanLivePublicAssets()) {
    const existing = byUrl.get(item.url);
    byUrl.set(item.url, existing ? { ...item, ...existing } : item);
  }

  const registry = loadRegistryFile(ASSET_REGISTRY_PATH);
  const regByUrl = new Map(
    registry.assets
      .filter((r) => r.status === 'active')
      .map((r) => [r.url, r])
  );
  const issues = registry.assets
    .filter((r) => r.status === 'missing' || r.status === 'ambiguous')
    .map((r) => ({
      assetId: r.assetId,
      sourceType: r.sourceType,
      status: r.status,
      relPath: r.currentRelPath,
      filename: r.filename,
      folderPath: r.folderPath,
      url: r.url,
      candidates: Array.isArray(r.candidates) ? r.candidates : [],
      aliases: Array.isArray(r.aliases) ? r.aliases : [],
      updatedAt: r.updatedAt || null,
    }));
  const issuesSummary = {
    missingCount: issues.filter((i) => i.status === 'missing').length,
    ambiguousCount: issues.filter((i) => i.status === 'ambiguous').length,
  };

  const customerOrigin = resolveCustomerOrigin();
  const serveLocally = hasLocalPublicDir();

  const fullList = Array.from(byUrl.values()).map((item) => {
    const reg = regByUrl.get(item.url);
    const version = reg?.version || item.version || '';
    const displayUrl = version ? appendCacheVersion(item.url, version) : item.url;
    return {
      ...item,
      assetId: reg?.assetId || item.assetId || item.id,
      version,
      displayUrl,
      status: reg?.status || item.status || 'active',
      previewUrl: serveLocally ? displayUrl : `${customerOrigin}${displayUrl}`,
    };
  });

  const folders = Array.from(new Set(fullList.map((a) => a.folderPath))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const folderTree = buildAssetFolderTree(fullList);

  let filtered = fullList;
  const cleanFolder = String(folder || '').trim().replace(/^\/+|\/+$/g, '');
  if (cleanFolder && cleanFolder.toLowerCase() !== 'all') {
    filtered = recursive
      ? filtered.filter(
          (a) => a.folderPath === cleanFolder || a.folderPath.startsWith(`${cleanFolder}/`)
        )
      : filtered.filter((a) => a.folderPath === cleanFolder);
  }

  const cleanSearch = String(search || '').trim().toLowerCase();
  if (cleanSearch) {
    filtered = filtered.filter(
      (a) =>
        a.name.toLowerCase().includes(cleanSearch) ||
        a.filename.toLowerCase().includes(cleanSearch) ||
        a.folderPath.toLowerCase().includes(cleanSearch) ||
        a.url.toLowerCase().includes(cleanSearch)
    );
  }

  filtered.sort((a, b) => {
    if (a.folderPath !== b.folderPath) {
      return a.folderPath.localeCompare(b.folderPath, undefined, { numeric: true });
    }
    return a.filename.localeCompare(b.filename, undefined, { numeric: true });
  });

  return {
    customerOrigin,
    serveLocally,
    syncPerformed,
    generatedAt: manifestInfo.generatedAt,
    folders,
    folderTree,
    issues,
    issuesSummary,
    totalAll: fullList.length,
    total: filtered.length,
    assets: filtered,
  };
};
