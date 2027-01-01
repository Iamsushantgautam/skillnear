import React, { useRef, useState } from 'react';
import { Upload, X, Star, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import api from '../../utils/api';

export const SHOP_MAX_IMAGES = 5;
export const SHOP_MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB per image
export const SHOP_MAX_TOTAL_BYTES = 10 * 1024 * 1024; // 10 MB total
export const SHOP_ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const validateCandidateFile = (file, existingTotalBytes, replacingBytes = 0) => {
  if (!file) return 'No file selected.';
  const mime = String(file.type || '').toLowerCase();
  const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
  if (!SHOP_ALLOWED_TYPES.has(normalizedMime)) {
    return `"${file.name}" must be a JPEG, PNG, or WebP image.`;
  }
  if (file.size > SHOP_MAX_IMAGE_BYTES) {
    return `"${file.name}" exceeds the 2 MB per-image limit.`;
  }
  const nextTotal = existingTotalBytes - replacingBytes + file.size;
  if (nextTotal > SHOP_MAX_TOTAL_BYTES) {
    return 'Total shop photos cannot exceed 10 MB.';
  }
  return '';
};

/**
 * Reusable 0-5 multi-photo uploader for shops (customer, provider, desktop & mobile).
 * Index 0 is always the cover photo. Uses POST /api/upload?purpose=shop for server-side
 * magic-byte validation, size enforcement, and WebP optimization (max 1600px long edge).
 */
const ShopPhotoUploader = ({
  photos = [], // array of { url: string, bytes?: number }
  onChange,
  disabled = false,
  onError,
  onUploadingChange,
}) => {
  const addInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const [replaceIndex, setReplaceIndex] = useState(null);
  const [uploadingCount, setUploadingCount] = useState(0);

  const isUploading = uploadingCount > 0;
  const totalBytes = photos.reduce((sum, p) => sum + Math.max(0, Number(p?.bytes || 0)), 0);

  const setBusy = (delta) => {
    setUploadingCount((prev) => {
      const next = Math.max(0, prev + delta);
      onUploadingChange?.(next > 0);
      return next;
    });
  };

  const uploadSingle = async (file, existingBytesForServer) => {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await api.post(
      `/api/upload?purpose=shop&existingTotalBytes=${Math.round(existingBytesForServer)}`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    if (!data?.url) {
      throw new Error('Upload did not return an image URL.');
    }
    return {
      url: data.url,
      bytes: Number.isFinite(Number(data.bytes)) ? Number(data.bytes) : file.size,
    };
  };

  const handleAddFiles = async (e) => {
    const selected = Array.from(e.target.files || []);
    if (addInputRef.current) addInputRef.current.value = '';
    if (selected.length === 0) return;

    const remainingSlots = SHOP_MAX_IMAGES - photos.length;
    if (remainingSlots <= 0) {
      onError?.(`You can upload at most ${SHOP_MAX_IMAGES} photos per shop.`);
      return;
    }

    const toProcess = selected.slice(0, remainingSlots);
    if (selected.length > remainingSlots) {
      onError?.(`Only ${remainingSlots} more ${remainingSlots === 1 ? 'photo' : 'photos'} allowed (max ${SHOP_MAX_IMAGES}).`);
    } else {
      onError?.('');
    }

    let runningBytes = totalBytes;
    const uploaded = [];
    setBusy(toProcess.length);
    try {
      for (const file of toProcess) {
        const validationErr = validateCandidateFile(file, runningBytes, 0);
        if (validationErr) {
          onError?.(validationErr);
          continue;
        }
        try {
          const item = await uploadSingle(file, runningBytes);
          runningBytes += item.bytes;
          uploaded.push(item);
        } catch (err) {
          onError?.(err?.response?.data?.message || `Could not upload "${file.name}".`);
        }
      }
      if (uploaded.length > 0) {
        onChange([...photos, ...uploaded].slice(0, SHOP_MAX_IMAGES));
      }
    } finally {
      setBusy(-toProcess.length);
    }
  };

  const handleReplaceFile = async (e) => {
    const file = e.target.files?.[0];
    const targetIdx = replaceIndex;
    setReplaceIndex(null);
    if (replaceInputRef.current) replaceInputRef.current.value = '';
    if (!file || targetIdx === null || !photos[targetIdx]) return;

    const oldBytes = Math.max(0, Number(photos[targetIdx]?.bytes || 0));
    const validationErr = validateCandidateFile(file, totalBytes, oldBytes);
    if (validationErr) {
      onError?.(validationErr);
      return;
    }

    onError?.('');
    setBusy(1);
    try {
      const nextItem = await uploadSingle(file, Math.max(0, totalBytes - oldBytes));
      const nextList = [...photos];
      nextList[targetIdx] = nextItem;
      onChange(nextList);
    } catch (err) {
      onError?.(err?.response?.data?.message || `Could not replace photo.`);
    } finally {
      setBusy(-1);
    }
  };

  const handleRemove = (idx) => {
    onError?.('');
    onChange(photos.filter((_, i) => i !== idx));
  };

  const handleSetCover = (idx) => {
    if (idx <= 0 || idx >= photos.length) return;
    const next = [...photos];
    const [cover] = next.splice(idx, 1);
    next.unshift(cover);
    onChange(next);
  };

  const handleMove = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  return (
    <div className="spu">
      <div className="spu__head">
        <span className="sfm-label">Shop photos (optional)</span>
        <span className="spu__count">
          {photos.length}/{SHOP_MAX_IMAGES}
        </span>
      </div>

      <input
        ref={addInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        disabled={disabled || isUploading}
        onChange={handleAddFiles}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        disabled={disabled || isUploading}
        onChange={handleReplaceFile}
      />

      <div className="spu__grid">
        {photos.map((photo, idx) => (
          <div key={`${photo.url}-${idx}`} className="spu__tile">
            <img src={photo.url} alt={`Shop photo ${idx + 1}`} className="spu__img" />
            {idx === 0 && <span className="spu__cover-badge">Cover</span>}

            <div className="spu__tile-actions">
              {idx > 0 && (
                <button
                  type="button"
                  className="spu__icon-btn"
                  title="Set as cover"
                  aria-label={`Set photo ${idx + 1} as cover`}
                  disabled={disabled || isUploading}
                  onClick={() => handleSetCover(idx)}
                >
                  <Star size={12} aria-hidden="true" />
                </button>
              )}
              {idx > 0 && (
                <button
                  type="button"
                  className="spu__icon-btn"
                  title="Move left"
                  aria-label={`Move photo ${idx + 1} left`}
                  disabled={disabled || isUploading}
                  onClick={() => handleMove(idx, -1)}
                >
                  <ChevronLeft size={12} aria-hidden="true" />
                </button>
              )}
              {idx < photos.length - 1 && (
                <button
                  type="button"
                  className="spu__icon-btn"
                  title="Move right"
                  aria-label={`Move photo ${idx + 1} right`}
                  disabled={disabled || isUploading}
                  onClick={() => handleMove(idx, 1)}
                >
                  <ChevronRight size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="spu__icon-btn"
                title="Replace photo"
                aria-label={`Replace photo ${idx + 1}`}
                disabled={disabled || isUploading}
                onClick={() => {
                  setReplaceIndex(idx);
                  replaceInputRef.current?.click();
                }}
              >
                <RefreshCw size={11} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="spu__icon-btn spu__icon-btn--danger"
                title="Remove photo"
                aria-label={`Remove photo ${idx + 1}`}
                disabled={disabled || isUploading}
                onClick={() => handleRemove(idx)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}

        {photos.length < SHOP_MAX_IMAGES && (
          <button
            type="button"
            className="spu__add-tile"
            disabled={disabled || isUploading}
            onClick={() => addInputRef.current?.click()}
          >
            <Upload size={18} aria-hidden="true" />
            <span>{isUploading ? 'Uploading…' : 'Add photo'}</span>
          </button>
        )}
      </div>

      <p className="spu__hint">
        JPEG, PNG, or WebP · max 2 MB each (10 MB total). First photo is the cover.
      </p>
    </div>
  );
};

export default ShopPhotoUploader;
