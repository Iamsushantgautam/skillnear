import express from 'express';
import { profileUploadOptions } from '../utils/profileMedia.js';
import multer from 'multer';
import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import { protect } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';
import { validateUploadBuffer, MAX_PROFILE_IMAGE_BYTES, MAX_DOC_BYTES } from '../utils/documentVault.js';
import {
    SHOP_MAX_IMAGE_BYTES,
    SHOP_MAX_TOTAL_BYTES,
    SHOP_IMAGE_MAX_EDGE_PX,
} from '../utils/shopMedia.js';

dotenv.config();

const router = express.Router();

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

const uploadLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 40,
    message: 'Too many uploads. Please wait a few minutes and try again.',
});

const memoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_DOC_BYTES + 1024 },
});

const ALLOWED_AUDIO_MIMES = new Set(['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/m4a']);

router.post('/', protect, uploadLimiter, (req, res, next) => {
    memoryUpload.single('file')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({
                    success: false,
                    code: 'FILE_TOO_LARGE',
                    message: 'Uploaded file exceeds the 10 MB limit.',
                });
            }
            return res.status(400).json({
                success: false,
                code: 'UPLOAD_ERROR',
                message: err.message || 'Invalid file upload.',
            });
        }
        return next();
    });
}, (req, res) => {
    if (!req.file?.buffer) {
        return res.status(400).json({
            success: false,
            code: 'EMPTY_FILE',
            message: 'Please select a file to upload.',
        });
    }

    const declaredMime = String(req.file.mimetype || '').toLowerCase();
    const purpose = String(req.query?.purpose || req.body?.purpose || '').trim().toLowerCase();
    const isShopPhoto = purpose === 'shop';
    const isProfilePhoto = purpose === 'profile';
    if (isProfilePhoto && !declaredMime.startsWith('image/')) {
        return res.status(400).json({ success: false, code: 'INVALID_PROFILE_IMAGE', message: 'Please select a profile image.' });
    }
    const isAudio = !isShopPhoto && !isProfilePhoto && ALLOWED_AUDIO_MIMES.has(declaredMime);
    const isImage = isShopPhoto || declaredMime.startsWith('image/');

    if (!isAudio) {
        const maxBytes = isShopPhoto
            ? SHOP_MAX_IMAGE_BYTES
            : isImage
                ? MAX_PROFILE_IMAGE_BYTES
                : MAX_DOC_BYTES;
        const check = validateUploadBuffer(req.file.buffer, declaredMime, maxBytes, {
            imagesOnly: isImage,
        });
        if (!check.valid) {
            const status = check.code === 'FILE_TOO_LARGE' ? 413 : 400;
            return res.status(status).json({
                success: false,
                code: check.code,
                message: isShopPhoto && check.code === 'FILE_TOO_LARGE'
                    ? `Each shop photo must be ${Math.round(SHOP_MAX_IMAGE_BYTES / (1024 * 1024))} MB or smaller.`
                    : check.message,
            });
        }
        if (isShopPhoto) {
            const existingTotal = Math.max(0, Number(req.query?.existingTotalBytes || req.body?.existingTotalBytes || 0));
            if (Number.isFinite(existingTotal) && existingTotal + req.file.buffer.length > SHOP_MAX_TOTAL_BYTES) {
                return res.status(413).json({
                    success: false,
                    code: 'TOTAL_SIZE_EXCEEDED',
                    message: `Total shop photos cannot exceed ${Math.round(SHOP_MAX_TOTAL_BYTES / (1024 * 1024))} MB.`,
                });
            }
        }
    } else if (req.file.buffer.length > MAX_DOC_BYTES) {
        return res.status(413).json({
            success: false,
            code: 'FILE_TOO_LARGE',
            message: 'Audio file exceeds the 10 MB limit.',
        });
    }

    const uploadOptions = isShopPhoto
        ? {
              folder: 'skillnear/shops',
              resource_type: 'image',
              format: 'webp',
              quality: 'auto',
              transformation: [
                  {
                      width: SHOP_IMAGE_MAX_EDGE_PX,
                      height: SHOP_IMAGE_MAX_EDGE_PX,
                      crop: 'limit',
                  },
              ],
          }
        : isProfilePhoto
        ? profileUploadOptions(req.user)
        : {
              folder: 'skillnear',
              resource_type: isAudio ? 'video' : 'auto',
          };

    const uploadStream = cloudinary.uploader.upload_stream(
        uploadOptions,
        (error, result) => {
            if (error || !result?.secure_url) {
                return res.status(500).json({
                    success: false,
                    code: 'UPLOAD_FAILED',
                    message: 'Could not upload file to storage.',
                });
            }
            return res.json({
                url: result.secure_url,
                format: result.format,
                resource_type: result.resource_type,
                bytes: result.bytes,
                ...(result.width ? { width: result.width } : {}),
                ...(result.height ? { height: result.height } : {}),
            });
        }
    );
    uploadStream.end(req.file.buffer);
});

export default router;
