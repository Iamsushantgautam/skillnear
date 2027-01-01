import React, { useState, useEffect } from 'react';
import { X, MapPin, ArrowLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { DEFAULT_LOCATION } from '../../config/launchCity';
import {
  clampPhoneDigits,
  validateIndianPhone,
  validatePincode,
  focusFirstInvalidField,
} from '../../utils/validationRules';
import { clearFieldError, extractApiFieldErrors } from '../../utils/formErrors';
import AddressFlowPicker from '../address/AddressFlowPicker';
import ShopMapPreview from './ShopMapPreview';
import ShopPhotoUploader from './ShopPhotoUploader';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import { FieldError } from '../ui/FormField';
import './ShopFormModal.css';

const getActiveCategoryObjectId = (cat) => String(cat?.categoryRefId || cat?._id || '').trim();
const SHOP_FIELD_ID_MAP = {
  name: 'shop-name',
  categoryId: 'shop-category',
  address: 'shop-address',
  city: 'shop-city',
  area: 'shop-area',
  pincode: 'shop-pincode',
  publicPhone: 'shop-phone',
  description: 'shop-description',
};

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

/**
 * Single reusable Add / Edit Shop form for both customers and providers.
 * - `layout="page"`: dedicated full-page form (desktop default, natural scroll, no backdrop/dialog).
 * - `layout="modal"`: compact modal/bottom-sheet preserved for mobile.
 * All submissions and edits go through server-side ownership validation and
 * require admin approval before appearing in Nearby Shops.
 */
const ShopFormModal = ({
  open,
  layout = 'modal',
  editingShop = null,
  backLabel = 'Back to My Shop Listings',
  onClose,
  onSaved,
}) => {
  const isPage = layout === 'page';
  const isEditing = Boolean(editingShop?._id);

  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState('');
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [legacyCategoryLabel, setLegacyCategoryLabel] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(DEFAULT_LOCATION.city);
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [publicPhone, setPublicPhone] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState([]);
  const [coords, setCoords] = useState({ lat: '', lng: '' });
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setCategoriesLoading(true);
    setCategoriesError('');
    api
      .get('/api/catalog/categories?includeEmpty=true', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const list = (Array.isArray(data?.categories) ? data.categories : []).filter(
          (c) => c && c.isActive === true && /^[a-f0-9]{24}$/i.test(getActiveCategoryObjectId(c))
        );
        setCategories(list);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setCategories([]);
        setCategoriesError('Unable to load active categories right now.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setCategoriesLoading(false);
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setFieldErrors({});
    setShowMapPicker(false);
    if (editingShop) {
      setName(editingShop.title || '');
      const catObj = typeof editingShop.categoryId === 'object' ? editingShop.categoryId : null;
      const existingCatId = catObj ? catObj._id || '' : editingShop.categoryId || '';
      const storedCatDisabled = catObj && catObj.isActive === false;
      setLegacyCategoryLabel(storedCatDisabled ? (catObj.name || editingShop.category || '') : '');
      setCategoryId(storedCatDisabled ? '' : String(existingCatId || ''));
      setAddress(editingShop.location?.address || '');
      setCity(editingShop.location?.city || DEFAULT_LOCATION.city);
      setArea(editingShop.shopDetails?.area || '');
      setPincode(editingShop.location?.zipCode || '');
      setPublicPhone(clampPhoneDigits(editingShop.shopDetails?.publicPhone || ''));
      setDescription(editingShop.description || '');
      const savedImages = Array.isArray(editingShop.images)
        ? editingShop.images.filter(Boolean)
        : editingShop.image
          ? [editingShop.image]
          : [];
      setPhotos(savedImages.map((url) => ({ url, bytes: 0 })));
      setCoords(extractCoords(editingShop));
    } else {
      setName('');
      setCategoryId('');
      setLegacyCategoryLabel('');
      setAddress('');
      setCity(DEFAULT_LOCATION.city);
      setArea('');
      setPincode('');
      setPublicPhone('');
      setDescription('');
      setPhotos([]);
      setCoords({ lat: '', lng: '' });
    }
  }, [open, editingShop]);

  useEffect(() => {
    if (!open || categoriesLoading || categories.length === 0) return;
    if (categoryId) {
      const stillActive = categories.some((c) => getActiveCategoryObjectId(c) === String(categoryId));
      if (!stillActive) {
        if (isEditing && editingShop?.category) setLegacyCategoryLabel(editingShop.category);
        setCategoryId('');
      }
      return;
    }
    if (isEditing && !legacyCategoryLabel && editingShop?.category) {
      const matched = categories.find(
        (c) => String(c.name || '').toLowerCase() === String(editingShop.category).toLowerCase()
      );
      if (matched) setCategoryId(getActiveCategoryObjectId(matched));
      else setLegacyCategoryLabel(editingShop.category);
    }
  }, [open, categoriesLoading, isEditing, categoryId, legacyCategoryLabel, categories, editingShop]);

  useEffect(() => {
    if (!open || isPage) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !showMapPicker) onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, isPage, showMapPicker, onClose]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanName = name.trim();
    const cleanAddress = address.trim();
    const cleanCity = city.trim() || DEFAULT_LOCATION.city;
    const cleanPin = String(pincode).replace(/\D/g, '').slice(0, 6);
    const cleanPhone = clampPhoneDigits(publicPhone);

    const nextErrors = {};
    if (cleanName.length < 2) {
      nextErrors.name = 'Please enter your shop name.';
    }
    const validSelectedCat = categories.some((c) => getActiveCategoryObjectId(c) === String(categoryId));
    if (!categoryId || !validSelectedCat) {
      nextErrors.categoryId = categories.length === 0
        ? 'No active categories are available right now.'
        : 'Please select an active category from the catalog.';
    }
    if (cleanAddress.length < 5) {
      nextErrors.address = 'Please enter the complete business address.';
    }
    const pinErr = validatePincode(cleanPin);
    if (pinErr) {
      nextErrors.pincode = pinErr;
    }
    if (cleanPhone) {
      const phoneErr = validateIndianPhone(cleanPhone, { required: false });
      if (phoneErr) {
        nextErrors.publicPhone = phoneErr;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(nextErrors, SHOP_FIELD_ID_MAP);
      return;
    }
    setFieldErrors({});

    const orderedUrls = photos.map((p) => p.url).filter(Boolean).slice(0, 5);
    const payload = {
      name: cleanName,
      categoryId,
      address: cleanAddress,
      city: cleanCity,
      area: area.trim(),
      pincode: cleanPin,
      publicPhone: cleanPhone,
      description: description.trim(),
      images: orderedUrls,
      coverIndex: 0,
      lat: coords.lat !== '' ? Number(coords.lat) : null,
      lng: coords.lng !== '' ? Number(coords.lng) : null,
    };

    setSaving(true);
    try {
      const res = isEditing
        ? await api.put(`/api/services/shops/${editingShop._id}`, payload)
        : await api.post('/api/services/shops', payload);
      toast.success(res.data?.message || 'Shop submitted for admin approval.');
      onSaved?.(res.data?.shop || null);
      onClose?.();
    } catch (err) {
      if (err?.response?.data?.code === 'SHOP_LIMIT_REACHED') {
        setFieldErrors({});
        setError(err.response.data.message || 'You can add up to 3 shops.');
        return;
      }
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not save shop listing.',
        messageMatchers: [
          { field: 'categoryId', pattern: /category/i },
          { field: 'publicPhone', pattern: /phone|mobile/i },
          { field: 'pincode', pattern: /pin\s*code/i },
          { field: 'address', pattern: /address/i },
          { field: 'name', pattern: /shop name|already exists/i },
          { field: 'photos', pattern: /photo|image/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, SHOP_FIELD_ID_MAP);
      }
    } finally {
      setSaving(false);
    }
  };

  const hasValidCoords =
    coords.lat !== '' && coords.lng !== '' &&
    Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng));

  const subtitleText = isEditing
    ? (editingShop?.isApproved && editingShop?.isActive)
      ? 'Your approved shop stays live in Nearby Shops while an admin reviews your proposed update.'
      : 'Saving edits sends this listing back to admin review before changes appear publicly.'
    : 'New shop listings are reviewed by an admin before appearing in Nearby Shops.';

  const formFields = (
    <>
      <p className="sfm-note">{subtitleText}</p>

      {error && (
        <p className="sfm-error" role="alert">
          {error}
        </p>
      )}

      <div className="sfm-grid-2">
        <div className="sfm-field">
          <label htmlFor="shop-name" className="sfm-label">Shop name *</label>
          <input
            id="shop-name"
            type="text"
            className={`sfm-input${fieldErrors.name ? ' is-invalid' : ''}`}
            maxLength={120}
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? 'shop-name-err' : undefined}
            placeholder="e.g. Sharma Hardware & Sanitary"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setFieldErrors((prev) => clearFieldError(prev, 'name'));
            }}
            required
          />
          <FieldError id="shop-name-err" error={fieldErrors.name} />
        </div>

        <div className="sfm-field">
          <label htmlFor="shop-category" className="sfm-label">Category *</label>
          <Dropdown
            id="shop-category"
            value={categoryId}
            loading={categoriesLoading}
            disabled={categoriesLoading || categories.length === 0}
            placeholder={
              categories.length === 0
                ? (categoriesError || 'No active categories available')
                : 'Select category'
            }
            emptyMessage="No active categories available"
            error={fieldErrors.categoryId}
            onChange={(val) => {
              setCategoryId(val);
              setLegacyCategoryLabel('');
              setFieldErrors((prev) => clearFieldError(prev, 'categoryId'));
            }}
            options={categories.map((cat) => ({
              value: getActiveCategoryObjectId(cat),
              label: cat.name,
            }))}
            required
          />
          {legacyCategoryLabel && !categoryId && (
            <span className="sn-field-hint">
              Previous category &ldquo;{legacyCategoryLabel}&rdquo; is disabled. Choose an active category to save changes.
            </span>
          )}
        </div>
      </div>

      <div className="sfm-field">
        <label htmlFor="shop-address" className="sfm-label">Business address *</label>
        <input
          id="shop-address"
          type="text"
          className={`sfm-input${fieldErrors.address ? ' is-invalid' : ''}`}
          maxLength={300}
          aria-invalid={Boolean(fieldErrors.address)}
          aria-describedby={fieldErrors.address ? 'shop-address-err' : undefined}
          placeholder="Shop number, building, street"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setFieldErrors((prev) => clearFieldError(prev, 'address'));
          }}
          required
        />
        <FieldError id="shop-address-err" error={fieldErrors.address} />
      </div>

      <div className="sfm-grid-3">
        <div className="sfm-field">
          <label htmlFor="shop-city" className="sfm-label">City *</label>
          <input
            id="shop-city"
            type="text"
            className={`sfm-input${fieldErrors.city ? ' is-invalid' : ''}`}
            aria-invalid={Boolean(fieldErrors.city)}
            aria-describedby={fieldErrors.city ? 'shop-city-err' : undefined}
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setFieldErrors((prev) => clearFieldError(prev, 'city'));
            }}
            required
          />
          <FieldError id="shop-city-err" error={fieldErrors.city} />
        </div>

        <div className="sfm-field">
          <label htmlFor="shop-area" className="sfm-label">Area / Locality</label>
          <input
            id="shop-area"
            type="text"
            className="sfm-input"
            placeholder="e.g. Gomti Nagar"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          />
        </div>

        <div className="sfm-field">
          <label htmlFor="shop-pincode" className="sfm-label">PIN code *</label>
          <input
            id="shop-pincode"
            type="text"
            inputMode="numeric"
            className={`sfm-input${fieldErrors.pincode ? ' is-invalid' : ''}`}
            maxLength={6}
            aria-invalid={Boolean(fieldErrors.pincode)}
            aria-describedby={fieldErrors.pincode ? 'shop-pincode-err' : undefined}
            placeholder="226001"
            value={pincode}
            onChange={(e) => {
              setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
              setFieldErrors((prev) => clearFieldError(prev, 'pincode'));
            }}
            required
          />
          <FieldError id="shop-pincode-err" error={fieldErrors.pincode} />
        </div>
      </div>

      <div className="sfm-field">
        <div className="sfm-map-head">
          <span className="sfm-label">Map</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowMapPicker(true)}
          >
            <MapPin size={14} aria-hidden="true" />
            <span>Pick on map</span>
          </Button>
        </div>
        <ShopMapPreview
          lat={coords.lat}
          lng={coords.lng}
          onOpenPicker={() => setShowMapPicker(true)}
        />
        <FieldError id="shop-location-err" error={fieldErrors.location} />
      </div>

      <div className="sfm-field">
        <label htmlFor="shop-phone" className="sfm-label">Public phone</label>
        <input
          id="shop-phone"
          type="tel"
          inputMode="numeric"
          className={`sfm-input${fieldErrors.publicPhone ? ' is-invalid' : ''}`}
          maxLength={10}
          aria-invalid={Boolean(fieldErrors.publicPhone)}
          aria-describedby={fieldErrors.publicPhone ? 'shop-phone-err' : undefined}
          placeholder="10-digit number (optional)"
          value={publicPhone}
          onChange={(e) => {
            setPublicPhone(clampPhoneDigits(e.target.value));
            setFieldErrors((prev) => clearFieldError(prev, 'publicPhone'));
          }}
        />
        <FieldError id="shop-phone-err" error={fieldErrors.publicPhone} />
      </div>

      <ShopPhotoUploader
        photos={photos}
        onChange={(next) => {
          setPhotos(next);
          setFieldErrors((prev) => clearFieldError(prev, 'photos'));
        }}
        disabled={saving}
        onError={(msg) => setFieldErrors((prev) => ({ ...prev, photos: msg }))}
        onUploadingChange={setUploading}
      />
      <FieldError id="shop-photos-err" error={fieldErrors.photos} />

      <div className="sfm-field">
        <label htmlFor="shop-description" className="sfm-label">Short description (optional)</label>
        <textarea
          id="shop-description"
          className="sfm-textarea"
          maxLength={600}
          placeholder="Key products, walk-in hours, or services offered"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </>
  );

  const formActions = (
    <>
      <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" variant="primary" loading={saving} disabled={uploading}>
        {isEditing ? 'Save & Submit' : 'Submit for approval'}
      </Button>
    </>
  );

  return (
    <>
      {isPage ? (
        <section className="sfm-page" aria-labelledby="sfm-page-title">
          <div className="sfm-page-head">
            <button
              type="button"
              className="sfm-back-btn"
              onClick={onClose}
              disabled={saving}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
            <h1 id="sfm-page-title" className="sfm-page-title">
              {isEditing ? 'Edit Shop Listing' : 'Add Shop'}
            </h1>
          </div>

          <form className="sfm-page-form" onSubmit={handleSubmit} noValidate>
            <div className="sfm-page-fields">{formFields}</div>
            <div className="sfm-page-actions">{formActions}</div>
          </form>
        </section>
      ) : (
        <div
          className="sfm-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sfm-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) onClose?.();
          }}
        >
          <form className="sfm-dialog" onSubmit={handleSubmit} noValidate>
            <div className="sfm-head">
              <h2 id="sfm-dialog-title" className="sfm-title">
                {isEditing ? 'Edit Shop Listing' : 'Add Shop'}
              </h2>
              <button
                type="button"
                className="sfm-close"
                aria-label="Close"
                onClick={onClose}
                disabled={saving}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>

            <div className="sfm-body">{formFields}</div>
            <div className="sfm-foot">{formActions}</div>
          </form>
        </div>
      )}

      {showMapPicker && (
        <div className="sfm-map-overlay" role="dialog" aria-modal="true" aria-label="Pick shop location on map">
          <AddressFlowPicker
            mode="location"
            initialCoords={hasValidCoords ? { lat: Number(coords.lat), lng: Number(coords.lng) } : null}
            initialLocation={{ city, locality: area, pincode }}
            onClose={() => setShowMapPicker(false)}
            onConfirmLocation={(picked) => {
              if (picked?.lat && picked?.lng) {
                setCoords({
                  lat: Number(Number(picked.lat).toFixed(6)),
                  lng: Number(Number(picked.lng).toFixed(6)),
                });
              }
              if (picked?.city) setCity(picked.city);
              if (picked?.locality) setArea(picked.locality);
              if (picked?.pincode) setPincode(String(picked.pincode).replace(/\D/g, '').slice(0, 6));
              if (!address.trim() && picked?.fullAddress) setAddress(picked.fullAddress);
              setShowMapPicker(false);
            }}
          />
        </div>
      )}
    </>
  );
};

export default ShopFormModal;
