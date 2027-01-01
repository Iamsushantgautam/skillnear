import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELD_LIMITS } from './validationRules.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PRIVATE_DOCS_DIR = path.resolve(__dirname, '..', 'private_uploads', 'provider_docs');
export const MAX_DOC_BYTES = FIELD_LIMITS.VERIFICATION_DOC_MAX_BYTES; // 10 MB
export const MAX_PROFILE_IMAGE_BYTES = FIELD_LIMITS.PROFILE_IMAGE_MAX_BYTES; // 5 MB

export const ALLOWED_DOC_TYPES = Object.freeze([
    'aadhaar',
    'pan',
    'driving_licence',
    'voter_id',
    'skill_certificate',
    'supporting_document',
]);

export const IDENTITY_DOC_TYPES = Object.freeze([
    'aadhaar',
    'pan',
    'driving_licence',
    'voter_id',
]);

export const DOC_TYPE_LABELS = Object.freeze({
    aadhaar: 'Aadhaar Card',
    pan: 'PAN Card',
    driving_licence: 'Driving Licence',
    voter_id: 'Voter ID',
    skill_certificate: 'Skill / Professional Certificate',
    supporting_document: 'Supporting Document',
});

const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
]);

const EXT_BY_MIME = Object.freeze({
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
});

/**
 * Detects actual file MIME type via leading magic bytes so renamed scripts/binaries
 * cannot spoof PDF/JPG/PNG/WebP uploads.
 */
export const detectMimeByMagicBytes = (buffer) => {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

    // PDF: %PDF-
    if (
        buffer[0] === 0x25 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x44 &&
        buffer[3] === 0x46 &&
        buffer[4] === 0x2d
    ) {
        return 'application/pdf';
    }

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return 'image/png';
    }

    // WebP: RIFF....WEBP
    if (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
        return 'image/webp';
    }

    return null;
};

/**
 * Parses PNG, JPEG, and WebP header dimensions without decoding pixels
 * to reject decompression bombs and oversized images safely.
 */
export const getImageDimensions = (buffer, mimeType) => {
    if (!Buffer.isBuffer(buffer)) return null;
    try {
        if (mimeType === 'image/png' && buffer.length >= 24) {
            const width = buffer.readUInt32BE(16);
            const height = buffer.readUInt32BE(20);
            return { width, height };
        }
        if (mimeType === 'image/jpeg' && buffer.length >= 4) {
            let offset = 2;
            while (offset + 9 < buffer.length) {
                if (buffer[offset] !== 0xff) {
                    offset += 1;
                    continue;
                }
                const marker = buffer[offset + 1];
                if (marker === 0xd8 || marker === 0xd9) {
                    offset += 2;
                    continue;
                }
                const segLen = buffer.readUInt16BE(offset + 2);
                if (segLen < 2) break;
                // SOF0 / SOF1 / SOF2 markers carry dimensions
                if (marker >= 0xc0 && marker <= 0xc3) {
                    const height = buffer.readUInt16BE(offset + 5);
                    const width = buffer.readUInt16BE(offset + 7);
                    return { width, height };
                }
                offset += 2 + segLen;
            }
            return null;
        }
        if (mimeType === 'image/webp' && buffer.length >= 30) {
            const chunkType = buffer.subarray(12, 16).toString('ascii');
            if (chunkType === 'VP8X') {
                const width = 1 + buffer.readUIntLE(24, 3);
                const height = 1 + buffer.readUIntLE(27, 3);
                return { width, height };
            }
            if (chunkType === 'VP8 ' && buffer.length >= 30) {
                const width = buffer.readUInt16LE(26) & 0x3fff;
                const height = buffer.readUInt16LE(28) & 0x3fff;
                return { width, height };
            }
            if (chunkType === 'VP8L' && buffer.length >= 25) {
                const bits = buffer.readUInt32LE(21);
                const width = (bits & 0x3fff) + 1;
                const height = ((bits >> 14) & 0x3fff) + 1;
                return { width, height };
            }
        }
    } catch {
        return null;
    }
    return null;
};

export const validateImageDimensions = (buffer, mimeType) => {
    const dims = getImageDimensions(buffer, mimeType);
    if (!dims) return { valid: true, width: null, height: null };
    if (
        dims.width <= 0 ||
        dims.height <= 0 ||
        dims.width > FIELD_LIMITS.IMAGE_MAX_DIMENSION_PX ||
        dims.height > FIELD_LIMITS.IMAGE_MAX_DIMENSION_PX ||
        dims.width * dims.height > FIELD_LIMITS.IMAGE_MAX_PIXELS
    ) {
        return {
            valid: false,
            code: 'IMAGE_DIMENSIONS_EXCEEDED',
            message: `Image dimensions must not exceed ${FIELD_LIMITS.IMAGE_MAX_DIMENSION_PX}px or 40 MP.`,
        };
    }
    return { valid: true, ...dims };
};

export const validateUploadBuffer = (
    buffer,
    declaredMime = '',
    maxBytes = MAX_DOC_BYTES,
    { imagesOnly = false } = {}
) => {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return { valid: false, code: 'EMPTY_FILE', message: 'Uploaded file is empty.' };
    }
    if (buffer.length > maxBytes) {
        const mb = Math.round(maxBytes / (1024 * 1024));
        return {
            valid: false,
            code: 'FILE_TOO_LARGE',
            message: `File exceeds the ${mb} MB limit.`,
        };
    }
    const detected = detectMimeByMagicBytes(buffer);
    const allowedSet = imagesOnly ? ALLOWED_IMAGE_MIME_TYPES : ALLOWED_MIME_TYPES;
    if (!detected || !allowedSet.has(detected)) {
        return {
            valid: false,
            code: 'INVALID_MIME',
            message: imagesOnly
                ? 'Only genuine JPG, PNG, and WebP images are allowed.'
                : 'Only genuine PDF, JPG, PNG, and WebP files are allowed.',
        };
    }
    if (declaredMime) {
        const norm = String(declaredMime).toLowerCase().trim();
        const compat = norm === 'image/jpg' ? 'image/jpeg' : norm;
        if (compat !== detected) {
            return {
                valid: false,
                code: 'MIME_MISMATCH',
                message: 'File content does not match the declared file type.',
            };
        }
    }
    if (detected.startsWith('image/')) {
        const dimCheck = validateImageDimensions(buffer, detected);
        if (!dimCheck.valid) return dimCheck;
        return {
            valid: true,
            mimeType: detected,
            ext: EXT_BY_MIME[detected],
            width: dimCheck.width,
            height: dimCheck.height,
        };
    }
    return { valid: true, mimeType: detected, ext: EXT_BY_MIME[detected] };
};

/**
 * Masks sensitive government identifiers so raw full numbers are never persisted or exposed.
 */
export const maskDocumentId = (docType, rawValue = '') => {
    const clean = String(rawValue || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
    if (!clean) return '';

    const tail = clean.slice(-4);
    if (docType === 'aadhaar') {
        const digits = clean.replace(/\D/g, '');
        if (!digits) return '';
        return `XXXX-XXXX-${digits.slice(-4)}`;
    }
    if (docType === 'pan') {
        return `${'X'.repeat(Math.max(0, clean.length - 4))}${tail}`;
    }
    if (clean.length <= 4) {
        return `XXXX${tail}`;
    }
    return `${'X'.repeat(Math.min(8, clean.length - 4))}${tail}`;
};

const getVaultKey = () => {
    const secret =
        process.env.DOCUMENT_ENCRYPTION_KEY ||
        process.env.JWT_SECRET ||
        process.env.OTP_SECRET ||
        '';
    if (!secret) {
        throw new Error('DOCUMENT_ENCRYPTION_KEY or JWT_SECRET is required for encrypted document storage.');
    }
    return crypto.createHash('sha256').update(`skillnear-doc-vault:${secret}`).digest();
};

const resolveSafeStoragePath = (storageKey) => {
    const cleanKey = path.basename(String(storageKey || ''));
    if (!cleanKey || !/^[a-f0-9-]+\.enc$/i.test(cleanKey)) {
        throw new Error('Invalid private document storage key.');
    }
    const target = path.resolve(PRIVATE_DOCS_DIR, cleanKey);
    if (!target.startsWith(PRIVATE_DOCS_DIR + path.sep)) {
        throw new Error('Blocked invalid private storage path.');
    }
    return target;
};

export const encryptDocumentBuffer = (buffer, keyOverride = null) => {
    const key = keyOverride || getVaultKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, ciphertext]);
};

export const decryptDocumentBuffer = (packed, keyOverride = null) => {
    if (!Buffer.isBuffer(packed) || packed.length < 29) {
        throw new Error('Encrypted document payload is invalid or corrupted.');
    }
    const key = keyOverride || getVaultKey();
    const iv = packed.subarray(0, 12);
    const authTag = packed.subarray(12, 28);
    const ciphertext = packed.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
};

export const saveEncryptedDocument = async (buffer) => {
    await fs.mkdir(PRIVATE_DOCS_DIR, { recursive: true });
    const storageKey = `${crypto.randomUUID()}.enc`;
    const filePath = resolveSafeStoragePath(storageKey);
    const encrypted = encryptDocumentBuffer(buffer);
    await fs.writeFile(filePath, encrypted, { mode: 0o600 });
    return storageKey;
};

export const readDecryptedDocument = async (storageKey) => {
    const filePath = resolveSafeStoragePath(storageKey);
    const packed = await fs.readFile(filePath);
    return decryptDocumentBuffer(packed);
};

export const deleteEncryptedDocument = async (storageKey) => {
    try {
        const filePath = resolveSafeStoragePath(storageKey);
        await fs.unlink(filePath);
    } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
    }
};
