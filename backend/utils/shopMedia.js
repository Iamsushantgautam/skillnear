const parsePositiveMb = (val, fallbackMb) => {
    const num = Number(val);
    return Number.isFinite(num) && num > 0 && num <= 20 ? num : fallbackMb;
};

export const SHOP_MAX_IMAGES = 5;
export const SHOP_MAX_IMAGE_BYTES = Math.round(
    parsePositiveMb(process.env.SHOP_MAX_IMAGE_MB, 2) * 1024 * 1024
);
export const SHOP_MAX_TOTAL_BYTES = Math.round(
    parsePositiveMb(process.env.SHOP_MAX_TOTAL_IMAGE_MB, 10) * 1024 * 1024
);
export const SHOP_IMAGE_MAX_EDGE_PX = 1600;
export const SHOP_ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const SAFE_IMAGE_URL_RE = /^(https?:\/\/|\/(?!\/))/i;

/**
 * Validates and normalizes shop photos (0..5), supporting legacy single `image`
 * string alongside `images` arrays and optional `coverIndex` / `coverImage`.
 * The cover photo is always persisted at index `0`.
 */
export const validateShopImagesInput = (body = {}) => {
    let rawList = [];
    if (Array.isArray(body.images)) {
        rawList = body.images;
    } else if (body.image !== undefined && body.image !== null && String(body.image).trim() !== '') {
        rawList = [body.image];
    }

    const cleaned = [];
    const seen = new Set();
    for (const entry of rawList) {
        const url = typeof entry === 'string' ? entry.trim() : String(entry?.url || '').trim();
        if (!url) continue;
        if (url.includes('..') || url.includes('\\') || !SAFE_IMAGE_URL_RE.test(url)) {
            return {
                images: [],
                code: 'INVALID_IMAGE_URL',
                error: 'Each shop photo must be a valid HTTP(S) or relative image path.',
            };
        }
        if (!seen.has(url)) {
            seen.add(url);
            cleaned.push(url);
        }
    }

    if (cleaned.length > SHOP_MAX_IMAGES) {
        return {
            images: [],
            code: 'TOO_MANY_IMAGES',
            error: `You can upload at most ${SHOP_MAX_IMAGES} photos per shop.`,
        };
    }

    // Apply cover selection while preserving relative order of remaining photos
    const rawCoverUrl = typeof body.coverImage === 'string' ? body.coverImage.trim() : '';
    const rawCoverIdx = body.coverIndex !== undefined && body.coverIndex !== null && body.coverIndex !== ''
        ? Number(body.coverIndex)
        : -1;

    if (rawCoverUrl && cleaned.includes(rawCoverUrl)) {
        const idx = cleaned.indexOf(rawCoverUrl);
        if (idx > 0) {
            const [cover] = cleaned.splice(idx, 1);
            cleaned.unshift(cover);
        }
    } else if (Number.isInteger(rawCoverIdx) && rawCoverIdx > 0 && rawCoverIdx < cleaned.length) {
        const [cover] = cleaned.splice(rawCoverIdx, 1);
        cleaned.unshift(cover);
    }

    return { images: cleaned, code: null, error: null };
};
