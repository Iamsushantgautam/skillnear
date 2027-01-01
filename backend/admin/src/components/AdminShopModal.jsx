import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, Upload, X, Star, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import Modal from './Modal';
import PageHeader from './PageHeader';
import Button from './Button';
import Dropdown from './Dropdown';
import {
  FieldError,
  clearFieldError,
  extractApiFieldErrors,
  focusFirstInvalidField,
} from './FormField';
import { ErrorBanner, LoadingState } from './Feedback';
import { showToast } from './DialogProvider';

const SHOP_MAX_IMAGES = 5;
const SHOP_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SHOP_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const SHOP_ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DEFAULT_CENTER = { lat: 26.8467, lng: 80.9462 };

const extractCoords = (shop) => {
  const coords = shop?.geoCoordinates?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (Math.abs(lat) > 0.0001 || Math.abs(lng) > 0.0001)) {
      return { lat, lng };
    }
  }
  return { lat: '', lng: '' };
};

const buildOsmEmbedUrl = (lat, lng, hasPin) => {
  const delta = hasPin ? 0.006 : 0.04;
  const bbox = `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`;
  const marker = hasPin ? `&marker=${lat},${lng}` : '';
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik${marker}`;
};

const validatePhotoFile = (file, existingTotal, replacingBytes = 0) => {
  const mime = String(file.type || '').toLowerCase();
  const norm = mime === 'image/jpg' ? 'image/jpeg' : mime;
  if (!SHOP_ALLOWED_TYPES.has(norm)) {
    return `"${file.name}" must be a JPEG, PNG, or WebP image.`;
  }
  if (file.size > SHOP_MAX_IMAGE_BYTES) {
    return `"${file.name}" exceeds the 2 MB per-image limit.`;
  }
  if (existingTotal - replacingBytes + file.size > SHOP_MAX_TOTAL_BYTES) {
    return 'Total shop photos cannot exceed 10 MB.';
  }
  return '';
};

const AdminShopMapPicker = ({ initialCenter, onClose, onConfirm }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [picked, setPicked] = useState(initialCenter);

  const handleSearch = async (e) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 3) return;
    setSearching(true);
    setSearchErr('');
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`
      );
      if (!resp.ok) throw new Error('Search failed');
      const data = await resp.json();
      setResults(Array.isArray(data) ? data : []);
      if (!Array.isArray(data) || data.length === 0) {
        setSearchErr('No matching places found.');
      }
    } catch {
      setSearchErr('Could not search locations right now.');
    } finally {
      setSearching(false);
    }
  };

  const selectResult = (item) => {
    const addr = item?.address || {};
    const latNum = Number(item.lat);
    const lngNum = Number(item.lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;
    setPicked({
      lat: Number(latNum.toFixed(6)),
      lng: Number(lngNum.toFixed(6)),
      address: String(item.display_name || '').trim(),
      city: addr.city || addr.town || addr.village || addr.state_district || '',
      area: addr.suburb || addr.neighbourhood || addr.quarter || addr.residential || '',
      pincode: String(addr.postcode || '').replace(/\D/g, '').slice(0, 6),
    });
    setResults([]);
  };

  const hasPin = Number.isFinite(Number(picked?.lat)) && Number.isFinite(Number(picked?.lng));

  return (
    <Modal title="Pick shop location" onClose={onClose} size="md">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8 }}>
          <input
            type="search"
            className="input-field"
            placeholder="Search shop street, landmark, or area in Lucknow"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1 }}
          />
          <Button type="submit" variant="secondary" loading={searching} icon={<Search size={14} />}>
            Search
          </Button>
        </form>

        {searchErr && <p className="text-small" style={{ color: '#b91c1c' }}>{searchErr}</p>}

        {results.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
            {results.map((r) => (
              <button
                key={r.place_id}
                type="button"
                className="input-field"
                style={{ textAlign: 'left', cursor: 'pointer', padding: '8px 10px', height: 'auto' }}
                onClick={() => selectResult(r)}
              >
                {r.display_name}
              </button>
            ))}
          </div>
        )}

        <div className="admin-shop-map-frame">
          <iframe
            title="Selected shop location preview"
            src={buildOsmEmbedUrl(
              hasPin ? Number(picked.lat) : DEFAULT_CENTER.lat,
              hasPin ? Number(picked.lng) : DEFAULT_CENTER.lng,
              hasPin
            )}
            loading="lazy"
          />
        </div>

        {picked?.address && (
          <p className="text-small" style={{ color: 'var(--color-muted)' }}>{picked.address}</p>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!hasPin}
            onClick={() => onConfirm(picked)}
          >
            Confirm location
          </Button>
        </div>
      </div>
    </Modal>
  );
};

const AdminShopForm = ({ editingShop = null, onCancel, onSaved, isPage = false }) => {
  const isEditing = Boolean(editingShop?._id);
  const addInputRef = useRef(null);
  const replaceInputRef = useRef(null);
  const [replaceIndex, setReplaceIndex] = useState(null);

  const [categories, setCategories] = useState([]);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [legacyCategoryLabel, setLegacyCategoryLabel] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Lucknow');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [publicPhone, setPublicPhone] = useState('');
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [photos, setPhotos] = useState([]);
  const [description, setDescription] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const isUploading = uploadingCount > 0;
  const totalBytes = photos.reduce((s, p) => s + Math.max(0, Number(p?.bytes || 0)), 0);

  useEffect(() => {
    api
      .get('/api/admin/catalog/categories')
      .then(({ data }) => {
        const all = Array.isArray(data?.categories) ? data.categories : Array.isArray(data) ? data : [];
        setCategories(all.filter((c) => c && c.isActive === true));
      })
      .catch((err) => {
        setCategories([]);
        setError(formatAdminApiError(err, 'Could not load active categories.'));
      });
  }, []);

  useEffect(() => {
    setError('');
    setFieldErrors({});
    if (editingShop) {
      setName(editingShop.title || '');
      const catObj = typeof editingShop.categoryId === 'object' ? editingShop.categoryId : null;
      const existingCatId = catObj ? catObj._id || '' : editingShop.categoryId || '';
      const storedCatDisabled = catObj && catObj.isActive === false;
      setLegacyCategoryLabel(storedCatDisabled ? (catObj.name || editingShop.category || '') : '');
      setCategoryId(storedCatDisabled ? '' : String(existingCatId || ''));
      setAddress(editingShop.location?.address || '');
      setCity(editingShop.location?.city || 'Lucknow');
      setArea(editingShop.shopDetails?.area || '');
      setPincode(editingShop.location?.zipCode || '');
      setPublicPhone(String(editingShop.shopDetails?.publicPhone || '').replace(/\D/g, '').slice(0, 10));
      setCoords(extractCoords(editingShop));
      const saved = Array.isArray(editingShop.images)
        ? editingShop.images.filter(Boolean)
        : editingShop.image
          ? [editingShop.image]
          : [];
      setPhotos(saved.map((url) => ({ url, bytes: 0 })));
      setDescription(editingShop.description || '');
    } else {
      setName('');
      setCategoryId('');
      setLegacyCategoryLabel('');
      setAddress('');
      setCity('Lucknow');
      setArea('');
      setPincode('');
      setPublicPhone('');
      setCoords({ lat: '', lng: '' });
      setPhotos([]);
      setDescription('');
    }
  }, [editingShop]);

  useEffect(() => {
    if (!isEditing || categories.length === 0) return;
    if (categoryId) {
      const active = categories.some((c) => String(c._id) === String(categoryId));
      if (!active) {
        if (editingShop?.category) setLegacyCategoryLabel(editingShop.category);
        setCategoryId('');
      }
      return;
    }
    if (!legacyCategoryLabel && editingShop?.category) {
      const matched = categories.find(
        (c) => String(c.name || '').toLowerCase() === String(editingShop.category).toLowerCase()
      );
      if (matched?._id) setCategoryId(String(matched._id));
      else setLegacyCategoryLabel(editingShop.category);
    }
  }, [isEditing, categoryId, legacyCategoryLabel, categories, editingShop]);

  const uploadSingle = async (file, existingBytes) => {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await api.post(
      `/api/upload?purpose=shop&existingTotalBytes=${Math.round(existingBytes)}`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    if (!data?.url) throw new Error('Upload failed.');
    return {
      url: data.url,
      bytes: Number.isFinite(Number(data.bytes)) ? Number(data.bytes) : file.size,
    };
  };

  const handleAddFiles = async (e) => {
    const selected = Array.from(e.target.files || []);
    if (addInputRef.current) addInputRef.current.value = '';
    if (selected.length === 0) return;
    const remaining = SHOP_MAX_IMAGES - photos.length;
    if (remaining <= 0) {
      setError(`You can upload at most ${SHOP_MAX_IMAGES} photos per shop.`);
      return;
    }
    const batch = selected.slice(0, remaining);
    setError(
      selected.length > remaining
        ? `Only ${remaining} more ${remaining === 1 ? 'photo' : 'photos'} allowed (max ${SHOP_MAX_IMAGES}).`
        : ''
    );
    let running = totalBytes;
    const added = [];
    setUploadingCount((c) => c + batch.length);
    try {
      for (const file of batch) {
        const msg = validatePhotoFile(file, running, 0);
        if (msg) {
          setError(msg);
          continue;
        }
        try {
          const item = await uploadSingle(file, running);
          running += item.bytes;
          added.push(item);
        } catch (err) {
          setError(formatAdminApiError(err, `Could not upload "${file.name}".`));
        }
      }
      if (added.length > 0) setPhotos((prev) => [...prev, ...added].slice(0, SHOP_MAX_IMAGES));
    } finally {
      setUploadingCount((c) => Math.max(0, c - batch.length));
    }
  };

  const handleReplaceFile = async (e) => {
    const file = e.target.files?.[0];
    const idx = replaceIndex;
    setReplaceIndex(null);
    if (replaceInputRef.current) replaceInputRef.current.value = '';
    if (!file || idx === null || !photos[idx]) return;
    const oldBytes = Math.max(0, Number(photos[idx]?.bytes || 0));
    const msg = validatePhotoFile(file, totalBytes, oldBytes);
    if (msg) {
      setError(msg);
      return;
    }
    setError('');
    setUploadingCount((c) => c + 1);
    try {
      const nextItem = await uploadSingle(file, Math.max(0, totalBytes - oldBytes));
      setPhotos((prev) => prev.map((p, i) => (i === idx ? nextItem : p)));
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not replace photo.'));
    } finally {
      setUploadingCount((c) => Math.max(0, c - 1));
    }
  };

  const setCover = (idx) => {
    if (idx <= 0 || idx >= photos.length) return;
    setPhotos((prev) => {
      const next = [...prev];
      const [cover] = next.splice(idx, 1);
      next.unshift(cover);
      return next;
    });
  };

  const movePhoto = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= photos.length) return;
    setPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || isUploading) return;
    setError('');
    const cleanPhone = publicPhone.replace(/\D/g, '').slice(0, 10);
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
    const nextErrors = {};
    if (name.trim().length < 2) nextErrors.name = 'Shop name must be between 2 and 120 characters.';
    if (!categoryId || !categories.some((c) => String(c._id) === String(categoryId))) {
      nextErrors.categoryId = categories.length === 0
        ? 'No active categories available.'
        : 'Please select an active category.';
    }
    if (address.trim().length < 5) nextErrors.address = 'Business address must be at least 5 characters.';
    if (!/^\d{6}$/.test(cleanPin)) nextErrors.pincode = 'Please enter a valid 6-digit PIN code.';
    if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      nextErrors.publicPhone = 'Enter a valid 10-digit Indian mobile number.';
    }

    const fieldMap = {
      name: 'admin-shop-name',
      categoryId: 'admin-shop-category',
      address: 'admin-shop-address',
      pincode: 'admin-shop-pin',
      publicPhone: 'admin-shop-phone',
    };
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(nextErrors, fieldMap);
      return;
    }
    setFieldErrors({});

    const payload = {
      name: name.trim(),
      categoryId,
      address: address.trim(),
      city: city.trim() || 'Lucknow',
      area: area.trim(),
      pincode: cleanPin,
      publicPhone: cleanPhone,
      lat: coords.lat !== '' ? Number(coords.lat) : null,
      lng: coords.lng !== '' ? Number(coords.lng) : null,
      images: photos.map((p) => p.url).filter(Boolean).slice(0, SHOP_MAX_IMAGES),
      coverIndex: 0,
      description: description.trim(),
    };

    setSaving(true);
    try {
      const { data } = isEditing
        ? await api.put(`/api/admin/shops/${editingShop._id}`, payload)
        : await api.post('/api/admin/shops', payload);
      onSaved?.(data?.shop || null);
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not save shop listing.',
        messageMatchers: [
          { field: 'categoryId', pattern: /category/i },
          { field: 'publicPhone', pattern: /phone|mobile/i },
          { field: 'pincode', pattern: /pin\s*code/i },
          { field: 'address', pattern: /address/i },
          { field: 'name', pattern: /shop name|already exists/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, fieldMap);
      }
    } finally {
      setSaving(false);
    }
  };

  const hasSavedPin =
    coords.lat !== '' &&
    coords.lng !== '' &&
    Number.isFinite(Number(coords.lat)) &&
    Number.isFinite(Number(coords.lng));

  return (
    <>
      <form
        onSubmit={handleSubmit}
        noValidate
        className={isPage ? 'cat-editor__form' : 'auth-form'}
        style={isPage ? { maxWidth: 780, display: 'flex', flexDirection: 'column', gap: 16 } : undefined}
      >
        {error && <ErrorBanner message={error} />}

        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor="admin-shop-name" className="form-label">Shop name *</label>
            <input
              id="admin-shop-name"
              className={`input-field${fieldErrors.name ? ' is-invalid' : ''}`}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'admin-shop-name-err' : undefined}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFieldErrors((prev) => clearFieldError(prev, 'name'));
              }}
              required
            />
            <FieldError id="admin-shop-name-err" error={fieldErrors.name} />
          </div>

          <div className="form-field">
            <label htmlFor="admin-shop-category" className="form-label">Category *</label>
            <Dropdown
              id="admin-shop-category"
              value={categoryId}
              disabled={categories.length === 0}
              placeholder={categories.length === 0 ? 'No active categories available' : 'Select category'}
              emptyMessage="No active categories available"
              error={fieldErrors.categoryId}
              onChange={(val) => {
                setCategoryId(val);
                setLegacyCategoryLabel('');
                setFieldErrors((prev) => clearFieldError(prev, 'categoryId'));
              }}
              options={categories.map((cat) => ({
                value: String(cat._id),
                label: cat.name,
              }))}
            />
            {legacyCategoryLabel && !categoryId && (
              <span className="form-hint">
                Previous category &ldquo;{legacyCategoryLabel}&rdquo; is disabled. Choose an active category to save changes.
              </span>
            )}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="admin-shop-address" className="form-label">Business address *</label>
          <input
            id="admin-shop-address"
            className={`input-field${fieldErrors.address ? ' is-invalid' : ''}`}
            aria-invalid={Boolean(fieldErrors.address)}
            aria-describedby={fieldErrors.address ? 'admin-shop-address-err' : undefined}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setFieldErrors((prev) => clearFieldError(prev, 'address'));
            }}
            required
          />
          <FieldError id="admin-shop-address-err" error={fieldErrors.address} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          <div className="form-field">
            <label htmlFor="admin-shop-city" className="form-label">City *</label>
            <input
              id="admin-shop-city"
              className="input-field"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="admin-shop-area" className="form-label">Area / Locality</label>
            <input
              id="admin-shop-area"
              className="input-field"
              value={area}
              onChange={(e) => setArea(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="admin-shop-pin" className="form-label">PIN code *</label>
            <input
              id="admin-shop-pin"
              className={`input-field${fieldErrors.pincode ? ' is-invalid' : ''}`}
              aria-invalid={Boolean(fieldErrors.pincode)}
              aria-describedby={fieldErrors.pincode ? 'admin-shop-pin-err' : undefined}
              maxLength={6}
              value={pincode}
              onChange={(e) => {
                setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                setFieldErrors((prev) => clearFieldError(prev, 'pincode'));
              }}
              required
            />
            <FieldError id="admin-shop-pin-err" error={fieldErrors.pincode} />
          </div>
        </div>

        <div className="form-field">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span className="form-label">Map</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<MapPin size={14} />}
              onClick={() => setPickerOpen(true)}
            >
              Pick on map
            </Button>
          </div>
          <div className="admin-shop-map-frame">
            <iframe
              title="Shop map preview"
              src={buildOsmEmbedUrl(
                hasSavedPin ? Number(coords.lat) : DEFAULT_CENTER.lat,
                hasSavedPin ? Number(coords.lng) : DEFAULT_CENTER.lng,
                hasSavedPin
              )}
              loading="lazy"
            />
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="admin-shop-phone" className="form-label">Public phone</label>
          <input
            id="admin-shop-phone"
            className={`input-field${fieldErrors.publicPhone ? ' is-invalid' : ''}`}
            aria-invalid={Boolean(fieldErrors.publicPhone)}
            aria-describedby={fieldErrors.publicPhone ? 'admin-shop-phone-err' : undefined}
            maxLength={10}
            value={publicPhone}
            onChange={(e) => {
              setPublicPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
              setFieldErrors((prev) => clearFieldError(prev, 'publicPhone'));
            }}
            placeholder="10-digit number"
          />
          <FieldError id="admin-shop-phone-err" error={fieldErrors.publicPhone} />
        </div>

        <div className="form-field">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="form-label">Shop photos (optional)</span>
            <span className="text-small num">{photos.length}/{SHOP_MAX_IMAGES}</span>
          </div>
          <input ref={addInputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={handleAddFiles} />
          <input ref={replaceInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handleReplaceFile} />
          <div className="admin-spu-grid">
            {photos.map((photo, idx) => (
              <div key={`${photo.url}-${idx}`} className="admin-spu-tile">
                <img src={photo.url} alt={`Shop photo ${idx + 1}`} />
                {idx === 0 && <span className="admin-spu-cover">Cover</span>}
                <div className="admin-spu-actions">
                  {idx > 0 && (
                    <button type="button" title="Set as cover" onClick={() => setCover(idx)}>
                      <Star size={12} />
                    </button>
                  )}
                  {idx > 0 && (
                    <button type="button" title="Move left" onClick={() => movePhoto(idx, -1)}>
                      <ChevronLeft size={12} />
                    </button>
                  )}
                  {idx < photos.length - 1 && (
                    <button type="button" title="Move right" onClick={() => movePhoto(idx, 1)}>
                      <ChevronRight size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Replace photo"
                    onClick={() => {
                      setReplaceIndex(idx);
                      replaceInputRef.current?.click();
                    }}
                  >
                    <RefreshCw size={11} />
                  </button>
                  <button
                    type="button"
                    title="Remove photo"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
            {photos.length < SHOP_MAX_IMAGES && (
              <button
                type="button"
                className="admin-spu-add"
                disabled={saving || isUploading}
                onClick={() => addInputRef.current?.click()}
              >
                <Upload size={16} />
                <span>{isUploading ? 'Uploading…' : 'Add photo'}</span>
              </button>
            )}
          </div>
          <span className="text-small" style={{ color: 'var(--color-muted)' }}>
            JPEG, PNG, or WebP · max 2 MB each (10 MB total). First photo is the cover.
          </span>
        </div>

        <div className="form-field">
          <label htmlFor="admin-shop-desc" className="form-label">Description (optional)</label>
          <textarea
            id="admin-shop-desc"
            className="input-field"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={isUploading}>
            {isEditing ? 'Save changes' : 'Create & publish'}
          </Button>
        </div>
      </form>

      {pickerOpen && (
        <AdminShopMapPicker
          initialCenter={hasSavedPin ? { lat: Number(coords.lat), lng: Number(coords.lng) } : null}
          onClose={() => setPickerOpen(false)}
          onConfirm={(picked) => {
            if (Number.isFinite(Number(picked?.lat)) && Number.isFinite(Number(picked?.lng))) {
              setCoords({ lat: Number(picked.lat), lng: Number(picked.lng) });
            }
            if (picked?.city) setCity(picked.city);
            if (picked?.area) setArea(picked.area);
            if (picked?.pincode) setPincode(picked.pincode);
            if (!address.trim() && picked?.address) setAddress(picked.address);
            setPickerOpen(false);
          }}
        />
      )}
    </>
  );
};

export const AdminShopPage = () => {
  const navigate = useNavigate();
  const { shopId } = useParams();
  const isEditing = Boolean(shopId);
  const [editingShop, setEditingShop] = useState(null);
  const [loading, setLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (!isEditing) {
      setLoading(false);
      setEditingShop(null);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setLoadError('');
    api
      .get('/api/admin/services?businessType=shop')
      .then(({ data }) => {
        if (!active) return;
        const found = (Array.isArray(data) ? data : []).find((s) => String(s._id) === String(shopId));
        if (!found) {
          setLoadError('Shop listing not found.');
        } else {
          setEditingShop(found);
        }
      })
      .catch((err) => {
        if (active) setLoadError(formatAdminApiError(err, 'Could not load shop listing.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isEditing, shopId]);

  const goBackToShops = () => navigate('/shops');

  return (
    <div className="page-stack">
      <PageHeader
        title={isEditing ? 'Edit shop listing' : 'Add Shop'}
        description="Admin-created shop listings publish immediately to Nearby Shops after validation."
        back={
          <button type="button" className="cat-editor__back" onClick={goBackToShops}>
            <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to Shops</span>
          </button>
        }
      />

      {loading ? (
        <LoadingState label="Loading shop…" />
      ) : loadError ? (
        <ErrorBanner message={loadError} onRetry={goBackToShops} />
      ) : (
        <AdminShopForm
          editingShop={editingShop}
          isPage
          onCancel={goBackToShops}
          onSaved={() => {
            showToast({
              message: isEditing ? 'Shop listing updated.' : 'Shop created and published.',
              tone: 'success',
            });
            goBackToShops();
          }}
        />
      )}
    </div>
  );
};

const AdminShopModal = ({ editingShop = null, onClose, onSaved }) => {
  const isEditing = Boolean(editingShop?._id);
  return (
    <Modal title={isEditing ? 'Edit shop listing' : 'Add shop listing'} onClose={onClose} size="md">
      <AdminShopForm
        editingShop={editingShop}
        onCancel={onClose}
        onSaved={(shop) => {
          onSaved?.(shop);
          onClose?.();
        }}
      />
    </Modal>
  );
};

export default AdminShopModal;
