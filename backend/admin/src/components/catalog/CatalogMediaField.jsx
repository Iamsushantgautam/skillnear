import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Upload,
  Cloud,
  FolderOpen,
  X,
  ImageIcon,
  Check,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import Button from '../Button';
import MultiSourceImagePickerModal from './MultiSourceImagePicker';
import {
  validateAdminImageUrl,
  detectImageSourceLabel,
  resolveAdminPreviewUrl,
  MAX_SERVICE_IMAGE_BYTES,
  ALLOWED_UPLOAD_MIME_TYPES,
} from '../../utils/mediaUrl';
import { formatAdminApiError } from '../../utils/adminErrors';

const ALLOWED_EXT_RE = /\.(png|jpe?g|webp|avif)$/i;

const CatalogMediaField = ({
  label,
  value,
  onChange,
  onUpload,
  onError,
  fieldId,
  externalError = '',
  placeholder = 'https://… or /images/file.webp',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, minWidth: 210 });
  const [pickerSource, setPickerSource] = useState(null); // 'cloudinary' | 'project' | null

  // Upload lifecycle state
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null); // 0..100 or null (indeterminate)
  const [uploadError, setUploadError] = useState('');
  const [failedFile, setFailedFile] = useState(null);
  const [justUploaded, setJustUploaded] = useState(false);

  // Preview load state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [imgBroken, setImgBroken] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [customerOrigin, setCustomerOrigin] = useState('');
  const [previewBust, setPreviewBust] = useState('');

  const fileInputRef = useRef(null);
  const triggerBtnRef = useRef(null);
  const menuRef = useRef(null);
  const successTimerRef = useRef(null);

  const trimmed = String(value || '').trim();
  const validation = validateAdminImageUrl(trimmed);
  const basePreviewSrc = validation.valid && trimmed ? resolveAdminPreviewUrl(trimmed, customerOrigin) : '';
  const previewSrc =
    basePreviewSrc && previewBust && !/^https?:\/\//i.test(basePreviewSrc)
      ? `${basePreviewSrc}${basePreviewSrc.includes('?') ? '&' : '?'}v=${encodeURIComponent(previewBust)}`
      : basePreviewSrc;
  const sourceLabel = validation.valid && trimmed ? detectImageSourceLabel(trimmed) : '';

  useEffect(() => {
    setImgBroken(false);
    setUrlError(validation.valid ? '' : validation.error);
    if (validation.valid && trimmed) {
      setPreviewLoading(true);
    } else {
      setPreviewLoading(false);
    }
  }, [trimmed, validation.valid, validation.error]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  const updateMenuPosition = useCallback(() => {
    const el = triggerBtnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 216;
    const margin = 8;
    const estimatedHeight = 148;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= estimatedHeight + margin
        ? rect.bottom + 6
        : Math.max(margin, rect.top - estimatedHeight - 6);
    const left = Math.min(
      Math.max(margin, rect.right - width),
      Math.max(margin, window.innerWidth - width - margin)
    );
    setMenuPos({ top, left, width });
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    updateMenuPosition();
    const onPointerDown = (e) => {
      if (
        menuRef.current?.contains(e.target) ||
        triggerBtnRef.current?.contains(e.target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', updateMenuPosition, true);
    window.addEventListener('resize', updateMenuPosition);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', updateMenuPosition, true);
      window.removeEventListener('resize', updateMenuPosition);
    };
  }, [menuOpen, updateMenuPosition]);

  const runUpload = useCallback(
    async (file) => {
      if (!file || uploading) return;

      const mime = String(file.type || '').toLowerCase();
      if (
        !ALLOWED_UPLOAD_MIME_TYPES.has(mime) &&
        !ALLOWED_EXT_RE.test(String(file.name || ''))
      ) {
        const msg = 'Select a PNG, JPG, WebP, or AVIF image.';
        setUploadError(msg);
        setFailedFile(null);
        onError?.(msg);
        return;
      }
      if (file.size > MAX_SERVICE_IMAGE_BYTES) {
        const msg = 'Image must be 5 MB or smaller.';
        setUploadError(msg);
        setFailedFile(null);
        onError?.(msg);
        return;
      }

      setUploading(true);
      setUploadProgress(0);
      setUploadError('');
      setFailedFile(null);
      setJustUploaded(false);

      try {
        let reportedProgress = false;
        const url = await onUpload(file, {
          onProgress: (pct) => {
            reportedProgress = true;
            if (typeof pct === 'number' && Number.isFinite(pct)) {
              setUploadProgress(Math.min(100, Math.max(0, Math.round(pct))));
            } else {
              setUploadProgress(null);
            }
          },
        });
        if (!reportedProgress) setUploadProgress(null);

        if (url) {
          onChange(url);
          setJustUploaded(true);
          if (successTimerRef.current) window.clearTimeout(successTimerRef.current);
          successTimerRef.current = window.setTimeout(() => setJustUploaded(false), 2400);
        } else {
          throw new Error('Upload succeeded without returning an image URL.');
        }
      } catch (err) {
        const msg = err?.response
          ? formatAdminApiError(err, 'Image upload failed. Please retry.')
          : err?.code === 'ECONNABORTED' || err?.request
            ? formatAdminApiError(err, 'Image upload failed. Please retry.')
            : err?.message || 'Image upload failed. Please retry.';
        setUploadError(msg);
        setFailedFile(file);
        onError?.(msg);
      } finally {
        setUploading(false);
        setUploadProgress(null);
      }
    },
    [uploading, onUpload, onChange, onError]
  );

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    runUpload(file);
  };

  const handleClear = () => {
    setUploadError('');
    setFailedFile(null);
    setJustUploaded(false);
    setUrlError('');
    onChange('');
  };

  const handlePickerSelect = ({ url, version, customerOrigin: nextOrigin }) => {
    setPickerSource(null);
    setUploadError('');
    setFailedFile(null);
    setJustUploaded(false);
    setPreviewBust(version || String(Date.now()));
    if (nextOrigin) setCustomerOrigin(nextOrigin);
    onChange(url);
  };

  const activeError = uploadError || urlError || externalError || '';
  const showCheckmark = justUploaded && !uploading && !imgBroken && Boolean(previewSrc);

  return (
    <div className="media-field">
      <div className="media-field__label-row">
        <label htmlFor={fieldId} className="media-field__label">
          {label}
        </label>
        {sourceLabel && !uploading && !activeError && (
          <span className="media-field__source" title={previewSrc || trimmed}>
            {sourceLabel}
          </span>
        )}
      </div>

      <div className="media-field__row">
        <div
          className={`media-field__preview${uploading ? ' is-uploading' : ''}${
            showCheckmark ? ' is-success' : ''
          }`}
          aria-hidden="true"
        >
          {previewSrc && !imgBroken ? (
            <>
              {previewLoading && !uploading && (
                <span className="sn-skel media-field__preview-skel" />
              )}
              <img
                src={previewSrc}
                alt=""
                width="52"
                height="52"
                className={previewLoading ? 'is-loading' : 'is-loaded'}
                onLoad={() => setPreviewLoading(false)}
                onError={() => {
                  setPreviewLoading(false);
                  setImgBroken(true);
                }}
              />
            </>
          ) : (
            <ImageIcon size={18} strokeWidth={1.5} />
          )}

          {uploading && (
            <div className="media-field__overlay">
              <span className="media-field__spinner" />
              {typeof uploadProgress === 'number' && uploadProgress > 0 && (
                <span className="media-field__pct">{uploadProgress}%</span>
              )}
            </div>
          )}

          {showCheckmark && (
            <span className="media-field__ok-badge">
              <Check size={11} strokeWidth={3} />
            </span>
          )}
        </div>

        <div className="media-field__controls">
          <div className="media-field__input-line">
            <input
              id={fieldId}
              type="text"
              className={`input-field${activeError ? ' is-invalid' : ''}`}
              placeholder={placeholder}
              value={value || ''}
              disabled={uploading}
              onChange={(e) => {
                setUploadError('');
                setFailedFile(null);
                setJustUploaded(false);
                onChange(e.target.value);
              }}
            />

            <button
              ref={triggerBtnRef}
              type="button"
              disabled={uploading}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className={`sn-btn sn-btn--secondary sn-btn--sm media-field__upload${
                uploading ? ' is-loading' : ''
              }`}
              onClick={() => {
                if (!uploading) setMenuOpen((prev) => !prev);
              }}
            >
              {uploading ? (
                <>
                  <span className="sn-btn__spinner" aria-hidden="true" />
                  <span>
                    {typeof uploadProgress === 'number' && uploadProgress > 0
                      ? `${uploadProgress}%`
                      : 'Uploading…'}
                  </span>
                </>
              ) : (
                <>
                  <Upload size={13} strokeWidth={1.6} aria-hidden="true" />
                  <span>Upload</span>
                  <ChevronDown size={12} strokeWidth={1.8} aria-hidden="true" />
                </>
              )}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif"
              hidden
              disabled={uploading}
              onChange={handleFile}
            />

            {trimmed && !uploading && (
              <Button
                variant="icon"
                title={`Remove ${label.toLowerCase()}`}
                onClick={handleClear}
                icon={<X size={15} strokeWidth={1.5} />}
              />
            )}
          </div>

          {uploading && (
            <div
              className="media-field__progress"
              role="progressbar"
              aria-label={`Uploading ${label.toLowerCase()}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={typeof uploadProgress === 'number' ? uploadProgress : undefined}
            >
              <span
                className={`media-field__progress-fill${
                  typeof uploadProgress === 'number' && uploadProgress > 0
                    ? ''
                    : ' is-indeterminate'
                }`}
                style={
                  typeof uploadProgress === 'number' && uploadProgress > 0
                    ? { width: `${uploadProgress}%` }
                    : undefined
                }
              />
            </div>
          )}

          {activeError && (
            <div className="media-field__error-row" role="alert">
              <span className="sn-field-error" style={{ marginTop: 0 }}>
                {activeError}
              </span>
              {failedFile && (
                <button
                  type="button"
                  className="media-field__retry"
                  disabled={uploading}
                  onClick={() => runUpload(failedFile)}
                >
                  <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {!activeError && imgBroken && trimmed && !uploading && (
            <p className="media-field__broken">
              Preview could not be loaded. Verify the path exists on the customer site.
            </p>
          )}
        </div>
      </div>

      {menuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="mpi-menu"
            style={{
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="mpi-menu__item"
              onClick={() => {
                setMenuOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <Upload size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Upload from Device</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="mpi-menu__item"
              onClick={() => {
                setMenuOpen(false);
                setPickerSource('cloudinary');
              }}
            >
              <Cloud size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Cloudinary Gallery</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="mpi-menu__item"
              onClick={() => {
                setMenuOpen(false);
                setPickerSource('project');
              }}
            >
              <FolderOpen size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Project Assets</span>
            </button>
          </div>,
          document.body
        )}

      {pickerSource && (
        <MultiSourceImagePickerModal
          initialSource={pickerSource}
          currentValue={trimmed}
          fieldLabel={label}
          onSelect={handlePickerSelect}
          onClose={() => setPickerSource(null)}
        />
      )}
    </div>
  );
};

const CatalogImageSlot = ({ src, label }) => {
  const [broken, setBroken] = useState(false);
  const trimmed = String(src || '').trim();
  const resolved = trimmed ? resolveAdminPreviewUrl(trimmed) : '';

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  const hasValidImg = Boolean(resolved && !broken);
  const stateTitle = hasValidImg
    ? `${label} image`
    : broken
      ? `${label} image failed to load`
      : `${label} image missing`;

  return (
    <span className="media-slot" title={stateTitle}>
      <span
        className={`media-slot__box${hasValidImg ? '' : ' is-empty'}`}
        aria-hidden="true"
      >
        {hasValidImg ? (
          <img
            src={resolved}
            alt=""
            width="38"
            height="38"
            loading="lazy"
            onError={() => setBroken(true)}
          />
        ) : (
          <ImageIcon size={14} strokeWidth={1.5} />
        )}
      </span>
      <span className={`media-slot__label${hasValidImg ? '' : ' is-missing'}`}>
        {label}
      </span>
    </span>
  );
};

export const CatalogImageSlotPair = ({ primaryValue, secondaryValue }) => (
  <span className="media-slot-pair" aria-hidden="true">
    <CatalogImageSlot src={primaryValue} label="Primary" />
    <CatalogImageSlot src={secondaryValue} label="Secondary" />
  </span>
);

export const CatalogMediaPair = ({
  idPrefix,
  primaryValue,
  secondaryValue,
  onPrimaryChange,
  onSecondaryChange,
  onUpload,
  onError,
  primaryError = '',
  secondaryError = '',
  primaryLabel = 'Primary image',
  secondaryLabel = 'Secondary cover image',
  hint = '',
}) => (
  <div className="media-pair-wrap">
    <div className="media-pair">
      <CatalogMediaField
        fieldId={`${idPrefix}-primary`}
        label={primaryLabel}
        value={primaryValue}
        onChange={onPrimaryChange}
        onUpload={onUpload}
        onError={onError}
        externalError={primaryError}
      />
      <CatalogMediaField
        fieldId={`${idPrefix}-secondary`}
        label={secondaryLabel}
        value={secondaryValue}
        onChange={onSecondaryChange}
        onUpload={onUpload}
        onError={onError}
        externalError={secondaryError}
      />
    </div>
    {hint && <p className="media-pair__hint">{hint}</p>}
  </div>
);

export default CatalogMediaField;
