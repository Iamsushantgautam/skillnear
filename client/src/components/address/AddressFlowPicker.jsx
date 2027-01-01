import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  X,
  Search,
  LocateFixed,
  MapPin,
  Home,
  Briefcase,
  Send,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  DEFAULT_LOCATION,
  LUCKNOW_LOCALITIES,
  isSupportedCity,
  isSupportedPincode,
  UNSUPPORTED_CITY_MESSAGE,
} from '../../config/launchCity';
import { LUCKNOW_CENTER } from '../../utils/addressUtils';
import { clampPhoneDigits, validateIndianPhone, validatePincode, focusFirstInvalidField } from '../../utils/validationRules';
import { FieldError } from '../ui/FormField';
import './AddressFlowPicker.css';

const ADDR_FIELD_IDS = {
  houseFlat: 'sn-addr-house',
  pincode: 'sn-addr-pin',
  receiverName: 'sn-addr-rname',
  receiverPhone: 'sn-addr-rphone',
  saveAsLabel: 'sn-addr-saveas',
};

const TYPE_OPTIONS = [
  { key: 'House', label: 'House', defaultSaveAs: 'Home', icon: Home },
  { key: 'Office', label: 'Office', defaultSaveAs: 'Office', icon: Briefcase },
  { key: 'Other', label: 'Other', defaultSaveAs: 'Other', icon: Send },
];

const BLUE_PIN_ICON = L.divIcon({
  className: 'sn-addr-pin-marker',
  html: `<svg width="34" height="44" viewBox="0 0 34 44" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M17 0C7.611 0 0 7.611 0 17c0 12.25 15.2 25.55 15.847 26.108a1.75 1.75 0 0 0 2.306 0C18.8 42.55 34 29.25 34 17 34 7.611 26.389 0 17 0Z" fill="#000000"/>
    <circle cx="17" cy="17" r="6.5" fill="#ffffff"/>
  </svg>`,
  iconSize: [34, 44],
  iconAnchor: [17, 42],
});

const parseNominatimResult = (data, lat, lng) => {
  const addr = data?.address || {};
  const city =
    addr.city || addr.town || addr.village || addr.municipality || addr.state_district || 'Lucknow';
  const state = addr.state || 'Uttar Pradesh';
  const rawPin = String(addr.postcode || '').replace(/\D/g, '').slice(0, 6);
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.residential ||
    addr.city_district ||
    addr.hamlet ||
    '';
  const roadParts = [addr.house_number, addr.road, addr.suburb].filter(Boolean);
  const building = addr.building || addr.amenity || addr.road || '';
  const matchedPinLoc = rawPin ? LUCKNOW_LOCALITIES.find((l) => l.pincode === rawPin) : null;
  const resolvedLocality = locality || matchedPinLoc?.name || '';
  const title =
    resolvedLocality ||
    addr.road ||
    String(data?.display_name || '').split(',')[0]?.trim() ||
    city;
  const fullAddress =
    String(data?.display_name || '').trim() ||
    [roadParts.join(', '), resolvedLocality, city, state, rawPin, 'India'].filter(Boolean).join(', ');
  const inLaunchArea = isSupportedCity(city) || isSupportedPincode(rawPin);

  return {
    title,
    fullAddress,
    street: [addr.house_number, addr.road].filter(Boolean).join(', '),
    landmark: building && building !== addr.road ? building : addr.road || '',
    locality: resolvedLocality,
    city: inLaunchArea ? 'Lucknow' : city,
    state: inLaunchArea ? 'Uttar Pradesh' : state,
    pincode: isSupportedPincode(rawPin) ? rawPin : rawPin,
    lat: Number(lat),
    lng: Number(lng),
    inLaunchArea,
  };
};

const MapViewportController = ({ center, zoom }) => {
  const map = useMap();
  const [lat, lng] = center;

  useEffect(() => {
    map.setView([lat, lng], zoom, { animate: true });
  }, [map, lat, lng, zoom]);

  useEffect(() => {
    const t = window.setTimeout(() => map.invalidateSize(), 120);
    return () => window.clearTimeout(t);
  }, [map]);

  return null;
};

const MapClickWatcher = ({ onPick }) => {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
};

/**
 * Single reusable map-first Address & Location picker used across:
 * - Navbar LocationModal (`mode="location"` -> Step 1 Map only)
 * - Profile / Account Saved Addresses (`mode="address"` -> Step 1 Map -> Step 2 Details form)
 */
const AddressFlowPicker = ({
  mode = 'address', // 'location' | 'address'
  user = null,
  initialCoords = null,
  initialLocation = null,
  editingAddress = null,
  saving = false,
  onConfirmLocation,
  onSaveAddress,
  onClose,
}) => {
  const isEditing = Boolean(editingAddress);
  const editLat = Number(editingAddress?.lat);
  const editLng = Number(editingAddress?.lng);
  const hasEditCoords =
    isEditing &&
    editingAddress?.lat !== null &&
    editingAddress?.lat !== undefined &&
    editingAddress?.lng !== null &&
    editingAddress?.lng !== undefined &&
    Number.isFinite(editLat) &&
    Number.isFinite(editLng) &&
    (Math.abs(editLat) > 0.0001 || Math.abs(editLng) > 0.0001);

  const startLat = hasEditCoords ? editLat : Number(initialCoords?.lat ?? initialLocation?.lat);
  const startLng = hasEditCoords ? editLng : Number(initialCoords?.lng ?? initialLocation?.lng);
  const hasStartCoords =
    Number.isFinite(startLat) &&
    Number.isFinite(startLng) &&
    (Math.abs(startLat) > 0.0001 || Math.abs(startLng) > 0.0001);

  const [step, setStep] = useState(isEditing ? 'details' : 'map'); // 'map' | 'details'
  const [coords, setCoords] = useState(() =>
    hasStartCoords
      ? { lat: startLat, lng: startLng }
      : { lat: LUCKNOW_CENTER.lat, lng: LUCKNOW_CENTER.lng }
  );
  const [mapZoom, setMapZoom] = useState(hasStartCoords ? 16 : 13);
  const [resolved, setResolved] = useState(() => {
    if (isEditing) {
      const eLoc = String(editingAddress?.locality || '').trim();
      const eCity = String(editingAddress?.city || 'Lucknow').trim() || 'Lucknow';
      const eState = String(editingAddress?.state || 'Uttar Pradesh').trim() || 'Uttar Pradesh';
      const ePin = String(editingAddress?.pincode || '').trim();
      return {
        title: eLoc || eCity,
        fullAddress: [eLoc, eCity, eState, ePin, 'India'].filter(Boolean).join(', '),
        street: String(editingAddress?.street || '').trim(),
        landmark: String(editingAddress?.landmark || '').trim(),
        locality: eLoc,
        city: eCity,
        state: eState,
        pincode: ePin,
        lat: hasStartCoords ? startLat : LUCKNOW_CENTER.lat,
        lng: hasStartCoords ? startLng : LUCKNOW_CENTER.lng,
        inLaunchArea: true,
      };
    }
    const initLoc = String(initialLocation?.locality || '').trim();
    const initPin = String(initialLocation?.pincode || '').trim();
    return {
      title: initLoc || 'Lucknow',
      fullAddress: [initLoc, 'Lucknow, Uttar Pradesh', initPin, 'India']
        .filter(Boolean)
        .join(', '),
      street: '',
      landmark: '',
      locality: initLoc,
      city: 'Lucknow',
      state: 'Uttar Pradesh',
      pincode: initPin,
      lat: hasStartCoords ? startLat : LUCKNOW_CENTER.lat,
      lng: hasStartCoords ? startLng : LUCKNOW_CENTER.lng,
      inLaunchArea: true,
    };
  });

  const [detectingAddress, setDetectingAddress] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);

  // Step 2 manual editing fields
  const [addressType, setAddressType] = useState(() => {
    if (!isEditing) return 'House';
    const lbl = String(editingAddress?.label || '').trim().toLowerCase();
    if (lbl === 'home' || lbl === 'house') return 'House';
    if (lbl === 'office' || lbl === 'work') return 'Office';
    return 'Other';
  });
  const [houseFlat, setHouseFlat] = useState(() => {
    if (!isEditing) return '';
    const s = String(editingAddress?.street || '').trim();
    const f = String(editingAddress?.floor || '').trim();
    const suffix = f ? `, Floor ${f}` : '';
    if (suffix && s.toLowerCase().endsWith(suffix.toLowerCase())) {
      return s.slice(0, s.length - suffix.length).trim();
    }
    return s;
  });
  const [floor, setFloor] = useState(() => (isEditing ? String(editingAddress?.floor || '').trim() : ''));
  const [buildingStreet, setBuildingStreet] = useState(() =>
    isEditing ? String(editingAddress?.landmark || '').trim() : ''
  );
  const [pincodeInput, setPincodeInput] = useState(() =>
    isEditing ? String(editingAddress?.pincode || '').trim() : ''
  );
  const [useAccountDetails, setUseAccountDetails] = useState(() => {
    if (!isEditing) return true;
    const rName = String(editingAddress?.receiverName || '').trim();
    const rPhone = clampPhoneDigits(editingAddress?.receiverPhone || '');
    const uName = String(user?.name || '').trim();
    const uPhone = clampPhoneDigits(user?.phone || '');
    if (!rName && !rPhone) return true;
    return (!rName || rName === uName) && (!rPhone || rPhone === uPhone);
  });
  const [receiverName, setReceiverName] = useState(() =>
    isEditing ? String(editingAddress?.receiverName || '').trim() : ''
  );
  const [receiverPhone, setReceiverPhone] = useState(() =>
    isEditing ? clampPhoneDigits(editingAddress?.receiverPhone || '') : ''
  );
  const [saveAsLabel, setSaveAsLabel] = useState(() =>
    isEditing ? String(editingAddress?.label || 'Home').trim() || 'Home' : 'Home'
  );
  const [instructions, setInstructions] = useState(() =>
    isEditing ? String(editingAddress?.instructions || '').trim() : ''
  );
  const [fieldErrors, setFieldErrors] = useState({});

  const reverseAbortRef = useRef(null);

  const reverseGeocode = useCallback(async (lat, lng) => {
    if (reverseAbortRef.current) reverseAbortRef.current.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    setDetectingAddress(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error('Reverse geocode failed');
      const data = await res.json();
      if (controller.signal.aborted) return;
      const parsed = parseNominatimResult(data, lat, lng);
      setResolved(parsed);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setResolved((prev) => ({
        ...prev,
        lat: Number(lat),
        lng: Number(lng),
        fullAddress: `Pinned location (${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)})`,
      }));
    } finally {
      if (!controller.signal.aborted) setDetectingAddress(false);
    }
  }, []);

  useEffect(() => {
    if (!isEditing || (!editingAddress?.locality && !editingAddress?.pincode)) {
      reverseGeocode(coords.lat, coords.lng);
    }
    return () => {
      if (reverseAbortRef.current) reverseAbortRef.current.abort();
    };
    // Run once on initial mount for the starting pin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced search autocomplete via Nominatim
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&addressdetails=1&q=${encodeURIComponent(`${q}, Lucknow`)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const rows = await res.json();
        if (!controller.signal.aborted) {
          setSuggestions(Array.isArray(rows) ? rows : []);
        }
      } catch {
        if (!controller.signal.aborted) setSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 420);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const handleMapPick = useCallback(
    (lat, lng, zoom = 16) => {
      setCoords({ lat, lng });
      setMapZoom(zoom);
      setSuggestions([]);
      reverseGeocode(lat, lng);
    },
    [reverseGeocode]
  );

  const handleCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        handleMapPick(pos.coords.latitude, pos.coords.longitude, 17);
      },
      () => {
        setLocatingGps(false);
        toast.error('Location access denied or unavailable.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [handleMapPick]);

  const handleSelectSuggestion = (item) => {
    const lat = Number(item?.lat);
    const lng = Number(item?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setSearchQuery('');
    setSuggestions([]);
    setCoords({ lat, lng });
    setMapZoom(17);
    const parsed = parseNominatimResult(item, lat, lng);
    setResolved(parsed);
  };

  const markerEventHandlers = useMemo(
    () => ({
      dragend(e) {
        const pt = e.target.getLatLng();
        handleMapPick(pt.lat, pt.lng, mapZoom);
      },
    }),
    [handleMapPick, mapZoom]
  );

  const handleConfirmMap = async () => {
    if (mode === 'location') {
      if (!resolved.inLaunchArea) {
        toast(UNSUPPORTED_CITY_MESSAGE);
      }
      const safePin = isSupportedPincode(resolved.pincode) ? resolved.pincode : '';
      const matched = safePin ? LUCKNOW_LOCALITIES.find((l) => l.pincode === safePin) : null;
      await onConfirmLocation?.({
        ...DEFAULT_LOCATION,
        locality: resolved.locality || matched?.name || resolved.title || '',
        pincode: safePin,
        lat: coords.lat,
        lng: coords.lng,
        fullAddress: resolved.fullAddress,
      });
      return;
    }

    // Populate Step 2 manual form automatically from the map selection
    const autoStreet = [resolved.street, resolved.locality].filter(Boolean).join(', ');
    setHouseFlat((prev) => prev || resolved.street || resolved.title || '');
    setBuildingStreet((prev) => prev || resolved.landmark || autoStreet || '');
    setPincodeInput((prev) =>
      isSupportedPincode(resolved.pincode) ? resolved.pincode : prev || resolved.pincode || ''
    );
    setFieldErrors({});
    setStep('details');
  };

  const handleSelectType = (typeKey) => {
    setAddressType(typeKey);
    const found = TYPE_OPTIONS.find((t) => t.key === typeKey);
    if (found) setSaveAsLabel(found.defaultSaveAs);
  };

  const handleSubmitDetails = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!houseFlat.trim()) errs.houseFlat = 'This field is mandatory';
    const pin = String(pincodeInput || resolved.pincode || '').replace(/\D/g, '').slice(0, 6);
    const pinErr = validatePincode(pin, { required: true });
    if (pinErr) errs.pincode = pinErr;
    if (!saveAsLabel.trim()) errs.saveAsLabel = 'This field is mandatory';
    if (!useAccountDetails && !receiverName.trim()) {
      errs.receiverName = 'Enter receiver name';
    }
    const cleanReceiverPhone = useAccountDetails
      ? clampPhoneDigits(user?.phone || '')
      : clampPhoneDigits(receiverPhone);
    if (!useAccountDetails && receiverPhone.trim() && validateIndianPhone(cleanReceiverPhone, { required: false })) {
      errs.receiverPhone = 'Enter a valid 10-digit Indian mobile number.';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      focusFirstInvalidField(errs, ADDR_FIELD_IDS);
      return;
    }

    const combinedStreet = [houseFlat.trim(), floor.trim() ? `Floor ${floor.trim()}` : '']
      .filter(Boolean)
      .join(', ');

    await onSaveAddress?.({
      label: saveAsLabel.trim(),
      street: combinedStreet,
      floor: floor.trim(),
      landmark: buildingStreet.trim(),
      locality: resolved.locality || resolved.title || '',
      city: resolved.city || 'Lucknow',
      state: resolved.state || 'Uttar Pradesh',
      pincode: pin,
      receiverName: useAccountDetails ? user?.name || '' : receiverName.trim(),
      receiverPhone: cleanReceiverPhone,
      instructions: instructions.trim(),
      lat: coords.lat,
      lng: coords.lng,
    });
  };

  if (step === 'details') {
    const accountLine = [user?.name, user?.phone].filter(Boolean).join(', ');
    return (
      <div className="sn-addr-flow">
        <div className="sn-addr-details-topbar">
          <button
            type="button"
            className="sn-addr-icon-plain"
            aria-label="Back to map"
            onClick={() => setStep('map')}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <h3 className="sn-addr-details-topbar__title">
            {isEditing ? 'Edit Address' : 'Location Details'}
          </h3>
          {onClose ? (
            <button
              type="button"
              className="sn-addr-icon-plain"
              aria-label="Close address form"
              onClick={onClose}
            >
              <X size={20} aria-hidden="true" />
            </button>
          ) : (
            <span style={{ width: 36 }} aria-hidden="true" />
          )}
        </div>

        <form
          id="sn-addr-details-form"
          className="sn-addr-details-scroll"
          onSubmit={handleSubmitDetails}
          noValidate
        >
          <div className="sn-addr-card">
            <div className="sn-addr-type-tabs" role="tablist" aria-label="Address type">
              {TYPE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = addressType === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`sn-addr-type-tab${active ? ' is-active' : ''}`}
                    onClick={() => handleSelectType(opt.key)}
                  >
                    <Icon size={15} strokeWidth={2} aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="sn-addr-field">
              <label
                htmlFor="sn-addr-house"
                className={`sn-addr-field__label${fieldErrors.houseFlat ? ' is-error' : ''}`}
              >
                House / Flat Number *
              </label>
              <input
                id="sn-addr-house"
                type="text"
                aria-invalid={Boolean(fieldErrors.houseFlat)}
                aria-describedby={fieldErrors.houseFlat ? 'sn-addr-house-err' : undefined}
                className={`sn-addr-field__input${fieldErrors.houseFlat ? ' is-error is-invalid' : ''}`}
                value={houseFlat}
                onChange={(e) => {
                  setHouseFlat(e.target.value);
                  if (fieldErrors.houseFlat) setFieldErrors((p) => ({ ...p, houseFlat: '' }));
                }}
                placeholder="House no., flat, block"
              />
              <FieldError id="sn-addr-house-err" error={fieldErrors.houseFlat} />
            </div>

            <div className="sn-addr-row-2">
              <div className="sn-addr-field">
                <label htmlFor="sn-addr-floor" className="sn-addr-field__label">
                  Floor Number
                </label>
                <input
                  id="sn-addr-floor"
                  type="text"
                  className="sn-addr-field__input"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  placeholder="e.g. Ground / 2"
                />
              </div>

              <div className="sn-addr-field">
                <label
                  htmlFor="sn-addr-pin"
                  className={`sn-addr-field__label${fieldErrors.pincode ? ' is-error' : ''}`}
                >
                  PIN code *
                </label>
                <input
                  id="sn-addr-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  aria-invalid={Boolean(fieldErrors.pincode)}
                  aria-describedby={fieldErrors.pincode ? 'sn-addr-pin-err' : undefined}
                  className={`sn-addr-field__input${fieldErrors.pincode ? ' is-error is-invalid' : ''}`}
                  value={pincodeInput}
                  onChange={(e) => {
                    setPincodeInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (fieldErrors.pincode) setFieldErrors((p) => ({ ...p, pincode: '' }));
                  }}
                  placeholder="226001"
                />
                <FieldError id="sn-addr-pin-err" error={fieldErrors.pincode} />
              </div>
            </div>

            <div className="sn-addr-field">
              <label htmlFor="sn-addr-building" className="sn-addr-field__label">
                Building / Street (Recommended)
              </label>
              <input
                id="sn-addr-building"
                type="text"
                className="sn-addr-field__input"
                value={buildingStreet}
                onChange={(e) => setBuildingStreet(e.target.value)}
                placeholder="Nearby landmark or street"
              />
            </div>

            <div className="sn-addr-area-row">
              <div className="sn-addr-field" style={{ flex: 1, minWidth: 0 }}>
                <span className="sn-addr-field__label">Area / Locality</span>
                <div className="sn-addr-area-box">
                  <div>{resolved.fullAddress}</div>
                  <div style={{ fontSize: '0.72rem', color: '#6b7280', marginTop: 3, fontFamily: 'ui-monospace, monospace' }}>
                    {Number(coords.lat).toFixed(5)}, {Number(coords.lng).toFixed(5)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="sn-addr-edit-map-btn"
                onClick={() => setStep('map')}
                aria-label="Edit pin on map"
              >
                <MapPin size={18} strokeWidth={2.2} aria-hidden="true" />
                <span>Edit</span>
              </button>
            </div>
          </div>

          <div>
            <p className="sn-addr-section-label">Receiver Details</p>
            <div className="sn-addr-card">
              {user && (
                <label className="sn-addr-check-row">
                  <input
                    type="checkbox"
                    checked={useAccountDetails}
                    onChange={(e) => setUseAccountDetails(e.target.checked)}
                  />
                  <span>
                    <span className="sn-addr-check-title">Use my account details</span>
                    {accountLine && (
                      <span className="sn-addr-check-sub">{accountLine}</span>
                    )}
                  </span>
                </label>
              )}

              {(!user || !useAccountDetails) && (
                <div className="sn-addr-row-2">
                  <div className="sn-addr-field">
                    <label
                      htmlFor="sn-addr-rname"
                      className={`sn-addr-field__label${fieldErrors.receiverName ? ' is-error' : ''}`}
                    >
                      Receiver Name *
                    </label>
                    <input
                      id="sn-addr-rname"
                      type="text"
                      aria-invalid={Boolean(fieldErrors.receiverName)}
                      aria-describedby={fieldErrors.receiverName ? 'sn-addr-rname-err' : undefined}
                      className={`sn-addr-field__input${fieldErrors.receiverName ? ' is-error is-invalid' : ''}`}
                      value={receiverName}
                      onChange={(e) => {
                        setReceiverName(e.target.value);
                        if (fieldErrors.receiverName) {
                          setFieldErrors((p) => ({ ...p, receiverName: '' }));
                        }
                      }}
                      placeholder="Full name"
                    />
                    <FieldError id="sn-addr-rname-err" error={fieldErrors.receiverName} />
                  </div>
                  <div className="sn-addr-field">
                    <label
                      htmlFor="sn-addr-rphone"
                      className={`sn-addr-field__label${fieldErrors.receiverPhone ? ' is-error' : ''}`}
                    >
                      Phone
                    </label>
                    <input
                      id="sn-addr-rphone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={10}
                      pattern="[0-9]{10}"
                      aria-invalid={Boolean(fieldErrors.receiverPhone)}
                      aria-describedby={fieldErrors.receiverPhone ? 'sn-addr-rphone-err' : undefined}
                      className={`sn-addr-field__input${fieldErrors.receiverPhone ? ' is-error is-invalid' : ''}`}
                      value={receiverPhone}
                      onChange={(e) => {
                        setReceiverPhone(clampPhoneDigits(e.target.value));
                        if (fieldErrors.receiverPhone) {
                          setFieldErrors((p) => ({ ...p, receiverPhone: '' }));
                        }
                      }}
                      onPaste={(e) => {
                        e.preventDefault();
                        setReceiverPhone(clampPhoneDigits(e.clipboardData.getData('text')));
                        if (fieldErrors.receiverPhone) {
                          setFieldErrors((p) => ({ ...p, receiverPhone: '' }));
                        }
                      }}
                      placeholder="10-digit mobile"
                    />
                    <FieldError id="sn-addr-rphone-err" error={fieldErrors.receiverPhone} />
                  </div>
                </div>
              )}

              <div className="sn-addr-field">
                <label
                  htmlFor="sn-addr-saveas"
                  className={`sn-addr-field__label${fieldErrors.saveAsLabel ? ' is-error' : ''}`}
                >
                  Save address as *
                </label>
                <input
                  id="sn-addr-saveas"
                  type="text"
                  maxLength={40}
                  aria-invalid={Boolean(fieldErrors.saveAsLabel)}
                  aria-describedby={fieldErrors.saveAsLabel ? 'sn-addr-saveas-err' : undefined}
                  className={`sn-addr-field__input${fieldErrors.saveAsLabel ? ' is-error is-invalid' : ''}`}
                  value={saveAsLabel}
                  onChange={(e) => {
                    setSaveAsLabel(e.target.value);
                    if (fieldErrors.saveAsLabel) {
                      setFieldErrors((p) => ({ ...p, saveAsLabel: '' }));
                    }
                  }}
                  placeholder="Home"
                />
                <FieldError id="sn-addr-saveas-err" error={fieldErrors.saveAsLabel} />
              </div>
            </div>
          </div>

          <div>
            <p className="sn-addr-section-label">Instructions</p>
            <div className="sn-addr-card">
              <div className="sn-addr-field">
                <label htmlFor="sn-addr-instr" className="sn-addr-field__label">
                  Instructions to reach
                </label>
                <input
                  id="sn-addr-instr"
                  type="text"
                  maxLength={240}
                  className="sn-addr-field__input"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Gate color, landmark, directions…"
                />
              </div>
            </div>
          </div>
        </form>

        <div className="sn-addr-details-footer">
          <button
            type="submit"
            form="sn-addr-details-form"
            className="sn-addr-primary-btn"
            disabled={saving}
          >
            {saving ? 'Saving…' : isEditing ? 'Update address' : 'Save address'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sn-addr-flow">
      <div className="sn-addr-map-stage">
        <div className="sn-addr-map-top">
          {onClose && (
            <button
              type="button"
              className="sn-addr-circle-btn"
              aria-label="Close location map"
              onClick={onClose}
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          )}
          <div className="sn-addr-search-wrap">
            <div className="sn-addr-search-box">
              <Search size={16} color="#6b7280" aria-hidden="true" />
              <input
                type="search"
                className="sn-addr-search-input"
                placeholder="Search an area or address"
                aria-label="Search an area or address"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (val.trim().length < 3) {
                    setSuggestions([]);
                    setSearching(false);
                  }
                }}
              />
            </div>

            {(suggestions.length > 0 || searching) && (
              <div className="sn-addr-suggestions" role="listbox" aria-label="Address suggestions">
                {searching && suggestions.length === 0 && (
                  <div className="sn-addr-suggestion" style={{ cursor: 'default', color: '#6b7280', fontSize: 13 }}>
                    Searching…
                  </div>
                )}
                {suggestions.map((item) => {
                  const shortTitle = String(item.display_name || '').split(',')[0] || item.name || 'Location';
                  return (
                    <button
                      key={item.place_id || item.display_name}
                      type="button"
                      className="sn-addr-suggestion"
                      onClick={() => handleSelectSuggestion(item)}
                    >
                      <MapPin size={15} color="#000000" style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
                      <span style={{ minWidth: 0 }}>
                        <span className="sn-addr-suggestion__title">{shortTitle}</span>
                        <span className="sn-addr-suggestion__sub">{item.display_name}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <MapContainer
          center={[coords.lat, coords.lng]}
          zoom={mapZoom}
          className="sn-addr-map-canvas"
          zoomControl={false}
        >
          <MapViewportController center={[coords.lat, coords.lng]} zoom={mapZoom} />
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          <Marker
            position={[coords.lat, coords.lng]}
            icon={BLUE_PIN_ICON}
            draggable
            eventHandlers={markerEventHandlers}
          />
          <MapClickWatcher onPick={(lat, lng) => handleMapPick(lat, lng, mapZoom)} />
        </MapContainer>

        <button
          type="button"
          className="sn-addr-locate-btn"
          onClick={handleCurrentLocation}
          disabled={locatingGps}
        >
          <LocateFixed size={16} className={locatingGps ? 'spin' : ''} aria-hidden="true" />
          <span>{locatingGps ? 'Locating…' : 'Current location'}</span>
        </button>
      </div>

      <div className="sn-addr-map-sheet">
        <div className="sn-addr-picked">
          <MapPin size={20} strokeWidth={2.2} className="sn-addr-picked__icon" aria-hidden="true" />
          <div className="sn-addr-picked__text">
            <h3 className="sn-addr-picked__title">
              {detectingAddress ? 'Detecting location…' : resolved.title || 'Selected location'}
            </h3>
            <p className="sn-addr-picked__sub">
              {detectingAddress ? 'Finding exact address from map pin…' : resolved.fullAddress}
            </p>
            <p
              className="sn-addr-picked__sub"
              style={{ marginTop: 2, fontSize: '0.72rem', fontFamily: 'ui-monospace, monospace', color: '#6b7280' }}
            >
              {Number(coords.lat).toFixed(5)}, {Number(coords.lng).toFixed(5)}
            </p>
          </div>
        </div>

        {!detectingAddress && !resolved.inLaunchArea && (
          <p className="sn-addr-notice" role="status">
            {UNSUPPORTED_CITY_MESSAGE}
          </p>
        )}

        <button
          type="button"
          className="sn-addr-primary-btn"
          onClick={handleConfirmMap}
          disabled={detectingAddress || saving}
        >
          Confirm &amp; proceed
        </button>
      </div>
    </div>
  );
};

export default AddressFlowPicker;
