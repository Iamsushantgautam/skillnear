import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useNavigate, Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  MapPin,
  Loader2,
  ChevronDown,
  User,
  Phone,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import useCartStore, { computeCartSummary, getLineKey } from '../../store/useCartStore';
import { formatPlatformFeeLabel, getFeeBreakdownLines } from '../../hooks/useCartQuote';
import { getSelectableOptions, formatMoney } from '../../utils/serviceOptions';
import { buildItemImagePayload } from '../../utils/serviceImages';
import BillingBreakdown from '../../components/booking/BillingBreakdown';
import {
  extractUserCoords,
  getCheckoutAddressOptions,
  buildAddressGeocodeQuery,
  formatAddressLine,
  formatPhoneForInput,
} from '../../utils/addressUtils';
import {
  FIELD_LIMITS,
  clampPhoneDigits,
  validateFullName,
  validateIndianPhone,
  validatePincode,
  collectErrors,
} from '../../utils/validationRules';
import { isSupportedPincode } from '../../config/launchCity';
import { useBookingStatus } from '../../context/BookingStatusProvider';
import { useOnlineStatus } from '../../utils/pwa';
import MapPicker from '../../components/MapPicker';
import CheckoutAddressPicker from '../../components/booking/CheckoutAddressPicker';
import MobileCheckoutSheet from '../../components/booking/MobileCheckoutSheet';

import CheckoutContactAddressCards from '../../components/booking/CheckoutContactAddressCards';
import SelectedServiceCard from '../../components/booking/SelectedServiceCard';
import SlideToConfirmBooking from '../../components/booking/SlideToConfirmBooking';
import { ACTIVE_BOOKING_EXISTS_MESSAGE, CART_LOCKED_MESSAGE } from '../../utils/bookingStatus';
import ProviderFindingAnimation from '../../components/booking/ProviderFindingAnimation';
import EmptyState from '../../components/ui/EmptyState';
import Button from '../../components/ui/Button';
import '../../styles/ProductPages.css';
import '../../styles/MobileCheckout.css';

const CHECKOUT_MIN_QTY = 1;
const CHECKOUT_MAX_QTY = 10;

const createIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const mapServerFieldErrors = (rawErrors = {}) => {
  const mapped = {};
  for (const [key, msg] of Object.entries(rawErrors)) {
    if (!msg) continue;
    if (key === 'address.street') mapped.street = msg;
    else if (key === 'address.locality') mapped.locality = msg;
    else if (key === 'address.zipCode' || key === 'address.pincode') mapped.pincode = msg;
    else mapped[key] = msg;
  }
  return mapped;
};

const BookingFlow = () => {
  const { id } = useParams(); // present for direct /book/:id, undefined for /checkout
  const navigate = useNavigate();
  const location = useLocation();
  const { user, userLocation, updateUserInfo } = useAuthStore();
  const { hasActiveBooking, registerActiveBooking, refreshBooking } = useBookingStatus();
  const isOnline = useOnlineStatus();

  const {
    items: cartItems,
    setItemQuantity,
    removeItem,
    syncQuoteChanges,
    clearBookedItems,
  } = useCartStore();

  const isCartCheckout = !id;

  const addressOptionsData = useMemo(
    () => getCheckoutAddressOptions(user, userLocation),
    [user, userLocation]
  );
  const profileCoords = useMemo(() => extractUserCoords(user), [user]);

  const [directService, setDirectService] = useState(null);
  const [loadingDirect, setLoadingDirect] = useState(!isCartCheckout);

  const [customerName, setCustomerName] = useState(() => user?.fullName || user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(() => formatPhoneForInput(user?.phone || ''));
  const [selectedAddrKey, setSelectedAddrKey] = useState(
    () => addressOptionsData.initialSelection?.key || ''
  );
  const [street, setStreet] = useState(() => addressOptionsData.initialSelection?.street || '');
  const [landmark, setLandmark] = useState(() => addressOptionsData.initialSelection?.landmark || '');
  const [locality, setLocality] = useState(() => addressOptionsData.initialSelection?.locality || '');
  const [pincode, setPincode] = useState(() => addressOptionsData.initialSelection?.pincode || '');
  const [city] = useState('Lucknow');
  const [lat, setLat] = useState(() => profileCoords?.lat ?? null);
  const [lng, setLng] = useState(() => profileCoords?.lng ?? null);

  const [serverQuote, setServerQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteChanges, setQuoteChanges] = useState([]);
  const [quoteError, setQuoteError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBookingId, setConfirmedBookingId] = useState(null);
  const [directQty, setDirectQty] = useState(1);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [contactDraft, setContactDraft] = useState(null);
  const [contactErrors, setContactErrors] = useState({});
  const [savingContact, setSavingContact] = useState(false);
  const [addressDraft, setAddressDraft] = useState(null);
  const [addressErrors, setAddressErrors] = useState({});
  const [savingAddress, setSavingAddress] = useState(false);

  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const inFlightRef = useRef(false);
  const quoteReqSeqRef = useRef(0);
  const nameTouchedRef = useRef(false);
  const phoneTouchedRef = useRef(false);
  const addressTouchedRef = useRef(false);
  const coordsTouchedRef = useRef(false);

  const planName = new URLSearchParams(location.search).get('plan');

  useEffect(() => {
    if (!user) {
      navigate('/login', { state: { backgroundLocation: { pathname: '/' }, from: location.pathname } });
      return;
    }
    const profileName = user.fullName || user.name || '';
    const profilePhone = formatPhoneForInput(user.phone || '');
    if (!nameTouchedRef.current && profileName) {
      setCustomerName(profileName);
    }
    if (!phoneTouchedRef.current && profilePhone) {
      setCustomerPhone(profilePhone);
    }
  }, [user, navigate, location.pathname]);

  // Sync current / saved address & profile map coordinates until the user edits or picks manually
  useEffect(() => {
    if (!user || addressTouchedRef.current) return;
    const init = addressOptionsData.initialSelection;
    if (init) {
      setSelectedAddrKey(init.key);
      setStreet(init.street || '');
      setLandmark(init.landmark || '');
      setLocality(init.locality || '');
      setPincode(init.pincode || '');
    }
  }, [user, addressOptionsData.initialSelection]);

  useEffect(() => {
    if (!coordsTouchedRef.current && profileCoords) {
      setLat(profileCoords.lat);
      setLng(profileCoords.lng);
    }
  }, [profileCoords]);

  useEffect(() => {
    if (isCartCheckout) return;
    let cancelled = false;
    setLoadingDirect(true);
    api
      .get(`/api/services/${id}`)
      .then(({ data }) => {
        if (!cancelled) setDirectService(data);
      })
      .catch(() => {
        if (!cancelled) setDirectService(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDirect(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isCartCheckout]);

  const activeItems = useMemo(() => {
    if (isCartCheckout) return cartItems;
    if (!directService) return [];
    const options = getSelectableOptions(directService);
    const chosen =
      (planName
        ? options.find((o) => o.variantName.toLowerCase() === planName.toLowerCase())
        : null) || options[0];
    if (!chosen) return [];
    return [
      {
        serviceId: directService._id,
        serviceGroupId: directService._id,
        serviceTitle: directService.title,
        ...buildItemImagePayload(chosen),
        category: directService.category || '',
        providerId: directService.provider?._id || directService.provider || '',
        providerName: directService.provider?.name || 'Provider',
        variantId: chosen.variantId,
        variantName: chosen.variantName,
        unitPrice: chosen.unitPrice,
        currency: chosen.currency || directService.currency || 'INR',
        duration: chosen.duration || '',
        maxQuantity: Math.min(CHECKOUT_MAX_QTY, Math.max(CHECKOUT_MIN_QTY, Number(chosen.maxQuantity || CHECKOUT_MAX_QTY))),
        isAvailable: chosen.isAvailable !== false,
        quantity: Math.min(CHECKOUT_MAX_QTY, Math.max(CHECKOUT_MIN_QTY, directQty)),
      },
    ];
  }, [isCartCheckout, cartItems, directService, planName, directQty]);

  const summary = useMemo(() => computeCartSummary(activeItems), [activeItems]);

  const expectedPayload = useMemo(
    () => ({
      items: activeItems.map((item) => ({
        categoryId: item.categoryId || '',
        serviceGroupId: item.serviceGroupId || item.serviceId,
        serviceId: item.serviceId,
        subServiceId: item.subServiceId || '',
        variantId: item.variantId,
        providerId: item.providerId || '',
        isConsultation: Boolean(item.isConsultation),
        pricingBasis: item.pricingBasis || '',
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })),
      expectedItems: activeItems.map((item) => ({
        serviceGroupId: item.serviceGroupId || item.serviceId,
        serviceId: item.serviceId,
        subServiceId: item.subServiceId || '',
        variantId: item.variantId,
        providerId: item.providerId || '',
        isConsultation: Boolean(item.isConsultation),
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })),
    }),
    [activeItems]
  );

  const quoteItemsKey = useMemo(
    () =>
      JSON.stringify(
        activeItems.map((item) => [
          item.serviceGroupId || item.serviceId,
          item.subServiceId || '',
          item.variantId,
          item.quantity,
        ])
      ),
    [activeItems]
  );

  const revalidateQuote = useCallback(
    async (addressOverride = null) => {
      if (!user?.token || activeItems.length === 0 || hasActiveBooking) return;
      const reqId = quoteReqSeqRef.current + 1;
      quoteReqSeqRef.current = reqId;
      setQuoteLoading(true);
      setQuoteError('');
      try {
        const effectiveAddr = addressOverride || {
          street: street.trim(),
          locality: locality.trim(),
          city: city.trim(),
          state: 'Uttar Pradesh',
          zipCode: pincode.trim(),
          pincode: pincode.trim(),
          lat,
          lng,
        };
        const { data } = await api.post('/api/bookings/quote', {
          ...expectedPayload,
          paymentMethod: 'pending',
          address: effectiveAddr,
        });
        if (quoteReqSeqRef.current !== reqId) return;
        setServerQuote(data.quote);
        setQuoteChanges(Array.isArray(data.changes) ? data.changes : []);
        if (data.hasChanges && isCartCheckout) {
          syncQuoteChanges(data.quote, data.changes);
        }
      } catch (err) {
        if (quoteReqSeqRef.current !== reqId) return;
        if (err.response?.status === 409 && err.response?.data?.code === 'ACTIVE_BOOKING_EXISTS') {
          refreshBooking(err.response.data.activeBookingId || '');
          setQuoteError('');
          return;
        }
        setQuoteError(
          err.response?.data?.message || 'Could not verify latest prices. You can retry before booking.'
        );
      } finally {
        if (quoteReqSeqRef.current === reqId) {
          setQuoteLoading(false);
        }
      }
    },
    [
      user?.token,
      activeItems.length,
      hasActiveBooking,
      expectedPayload,
      street,
      locality,
      city,
      pincode,
      lat,
      lng,
      isCartCheckout,
      syncQuoteChanges,
      refreshBooking,
    ]
  );

  useEffect(() => {
    if (!user?.token || activeItems.length === 0 || hasActiveBooking) return undefined;
    const timer = window.setTimeout(() => {
      revalidateQuote();
    }, 120);
    return () => window.clearTimeout(timer);
    // Revalidate when checkout opens or any line item / quantity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.token, quoteItemsKey, hasActiveBooking, id]);

  useEffect(() => {
    if (!user?.token) return;
    refreshBooking();
    if (isCartCheckout) {
      useCartStore.getState().syncFromServer();
    }
  }, [user?.token, isCartCheckout, refreshBooking]);

  const openContactModal = useCallback(() => {
    setContactErrors({});
    setContactDraft({
      customerName,
      customerPhone,
    });
    setContactModalOpen(true);
  }, [customerName, customerPhone]);

  const openAddressModal = useCallback(() => {
    const matchedSaved = addressOptionsData.allOptions.find(
      (a) => a.key === selectedAddrKey && a._id
    );
    setAddressErrors({});
    setAddressDraft({
      selectedAddrKey,
      editingAddressId: matchedSaved?._id || '',
      label: matchedSaved?.label || 'Home',
      street,
      landmark,
      locality,
      pincode,
      lat,
      lng,
    });
    setAddressModalOpen(true);
  }, [addressOptionsData.allOptions, selectedAddrKey, street, landmark, locality, pincode, lat, lng]);

  const handleDraftSelectAddress = useCallback(
    (addr) => {
      setAddressDraft((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          selectedAddrKey: addr.key,
          editingAddressId: addr._id || '',
          label: addr.label && addr.label !== 'Current address' ? addr.label : 'Home',
          street: addr.street || '',
          landmark: addr.landmark || '',
          locality: addr.locality || '',
          pincode: addr.pincode || '',
          lat: addr.lat !== null && addr.lat !== undefined
            ? addr.lat
            : addr.isCurrent && profileCoords
              ? profileCoords.lat
              : null,
          lng: addr.lng !== null && addr.lng !== undefined
            ? addr.lng
            : addr.isCurrent && profileCoords
              ? profileCoords.lng
              : null,
        };
      });
      setAddressErrors({});
    },
    [profileCoords]
  );

  const handleDraftMapPick = useCallback(({ lat: nextLat, lng: nextLng }) => {
    setAddressDraft((prev) => (prev ? { ...prev, lat: nextLat, lng: nextLng } : prev));
  }, []);

  const handleDraftMapGeocode = useCallback(({ lat: nextLat, lng: nextLng }) => {
    setAddressDraft((prev) => {
      if (!prev || (prev.lat !== null && prev.lng !== null)) return prev;
      return { ...prev, lat: nextLat, lng: nextLng };
    });
  }, []);

  const handleSaveContact = useCallback(async () => {
    if (!contactDraft || savingContact) return;
    const cleanName = String(contactDraft.customerName || '').trim();
    const cleanPhone = String(contactDraft.customerPhone || '').trim();

    const errors = collectErrors({
      customerName: validateFullName(cleanName, { required: true, label: 'Full name' }),
      customerPhone: validateIndianPhone(cleanPhone, { required: true }),
    });
    if (Object.keys(errors).length > 0) {
      setContactErrors(errors);
      return;
    }

    setSavingContact(true);
    setContactErrors({});
    try {
      // Save ONLY contact fields; never send or overwrite address data
      const { data } = await api.put('/api/users/profile', {
        name: cleanName,
        phone: cleanPhone,
      });
      nameTouchedRef.current = true;
      phoneTouchedRef.current = true;
      setCustomerName(cleanName);
      setCustomerPhone(cleanPhone);
      updateUserInfo({
        name: data?.name || cleanName,
        fullName: data?.fullName || cleanName,
        phone: data?.phone || cleanPhone,
        ...(data?.profileVersion ? { profileVersion: data.profileVersion } : {}),
      });
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.customerName;
        delete next.customerPhone;
        return next;
      });
      setSubmitError('');
      setContactModalOpen(false);
      toast.success('Contact details updated');
    } catch (err) {
      const serverErrors = mapServerFieldErrors(err.response?.data?.errors || {});
      const message =
        err.response?.data?.message ||
        (!err.response
          ? 'Network error — could not save contact details.'
          : 'Could not update contact details.');
      setContactErrors({
        ...(serverErrors.customerName ? { customerName: serverErrors.customerName } : {}),
        ...(serverErrors.customerPhone ? { customerPhone: serverErrors.customerPhone } : {}),
        _form: message,
      });
    } finally {
      setSavingContact(false);
    }
  }, [contactDraft, savingContact, updateUserInfo]);

  const handleSaveAddress = useCallback(async () => {
    if (!addressDraft || savingAddress) return;
    const cleanStreet = String(addressDraft.street || '').trim();
    const cleanLandmark = String(addressDraft.landmark || '').trim();
    const cleanLocality = String(addressDraft.locality || '').trim();
    const cleanPin = String(addressDraft.pincode || '').trim();
    const cleanLabel = String(addressDraft.label || 'Home').trim().slice(0, 40) || 'Home';

    const errors = collectErrors({
      street: !cleanStreet ? 'Street / house address is required.' : null,
      pincode:
        validatePincode(cleanPin, { required: true }) ||
        (!isSupportedPincode(cleanPin) ? 'Currently available only in Lucknow PIN codes.' : null),
    });
    if (Object.keys(errors).length > 0) {
      setAddressErrors(errors);
      return;
    }

    setSavingAddress(true);
    setAddressErrors({});
    try {
      const addressBody = {
        label: cleanLabel,
        street: cleanStreet,
        landmark: cleanLandmark,
        locality: cleanLocality,
        city: city.trim(),
        state: 'Uttar Pradesh',
        pincode: cleanPin,
        ...(addressDraft.lat !== null && addressDraft.lng !== null
          ? { lat: addressDraft.lat, lng: addressDraft.lng }
          : {}),
      };

      // Save ONLY address data via existing saved-address API; never touches name or phone
      const { data } = addressDraft.editingAddressId
        ? await api.put(`/api/users/addresses/${addressDraft.editingAddressId}`, {
          ...addressBody,
          isDefault: true,
        })
        : await api.post('/api/users/addresses', addressBody);

      const savedList = Array.isArray(data?.addresses) ? data.addresses : [];
      const savedId =
        addressDraft.editingAddressId ||
        String(savedList[savedList.length - 1]?._id || 'current');

      addressTouchedRef.current = true;
      coordsTouchedRef.current = addressDraft.lat !== null && addressDraft.lng !== null;

      setSelectedAddrKey(savedId);
      setStreet(cleanStreet);
      setLandmark(cleanLandmark);
      setLocality(cleanLocality);
      setPincode(cleanPin);
      setLat(addressDraft.lat);
      setLng(addressDraft.lng);

      updateUserInfo({
        ...(data?.addresses ? { addresses: data.addresses } : {}),
        ...(data?.address ? { address: data.address } : {}),
        ...(data?.geoCoordinates ? { geoCoordinates: data.geoCoordinates } : {}),
        ...(data?.profileVersion ? { profileVersion: data.profileVersion } : {}),
      });

      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.street;
        delete next.locality;
        delete next.pincode;
        return next;
      });
      setSubmitError('');
      setAddressModalOpen(false);

      revalidateQuote({
        street: cleanStreet,
        landmark: cleanLandmark,
        locality: cleanLocality,
        city: city.trim(),
        state: 'Uttar Pradesh',
        zipCode: cleanPin,
        pincode: cleanPin,
        lat: addressDraft.lat,
        lng: addressDraft.lng,
      });
      toast.success('Service address updated');
    } catch (err) {
      const serverErrors = mapServerFieldErrors(err.response?.data?.errors || {});
      const message =
        err.response?.data?.message ||
        (!err.response
          ? 'Network error — could not save service address.'
          : 'Could not update service address.');
      setAddressErrors({
        ...serverErrors,
        _form: message,
      });
    } finally {
      setSavingAddress(false);
    }
  }, [addressDraft, savingAddress, city, updateUserInfo, revalidateQuote]);

  const handleQuantityChange = useCallback(
    (item, nextQty) => {
      if (hasActiveBooking || submitting) return;
      const itemMax = Math.min(
        CHECKOUT_MAX_QTY,
        Math.max(CHECKOUT_MIN_QTY, Number(item.maxQuantity || CHECKOUT_MAX_QTY))
      );
      const clamped = Math.min(itemMax, Math.max(CHECKOUT_MIN_QTY, Math.floor(Number(nextQty || CHECKOUT_MIN_QTY))));
      if (isCartCheckout) {
        const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
        const result = setItemQuantity(lineKey, clamped);
        if (result?.error === 'CART_LOCKED') {
          toast.error(result.message || CART_LOCKED_MESSAGE);
        }
      } else {
        setDirectQty(clamped);
      }
    },
    [hasActiveBooking, submitting, isCartCheckout, setItemQuantity]
  );

  const handleRemoveItem = useCallback(
    (item) => {
      if (hasActiveBooking || submitting || !isCartCheckout) return;
      const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
      const result = removeItem(lineKey);
      if (result?.error === 'CART_LOCKED') {
        toast.error(result.message || CART_LOCKED_MESSAGE);
        return;
      }
      quoteReqSeqRef.current += 1;
      setQuoteLoading(false);
      setServerQuote(null);
      setQuoteChanges([]);
      setQuoteError('');
    },
    [hasActiveBooking, submitting, isCartCheckout, removeItem]
  );

  const validateCheckoutInputs = () => {
    if (hasActiveBooking) {
      toast.error(ACTIVE_BOOKING_EXISTS_MESSAGE);
      return false;
    }
    if (inFlightRef.current || submitting) return false;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanStreet = street.trim();
    const cleanLocality = locality.trim();
    const effectiveStreet = cleanStreet || cleanLocality || city.trim();

    const clientErrors = collectErrors({
      customerName: validateFullName(cleanName, { required: true, label: 'Full name' }),
      customerPhone: validateIndianPhone(cleanPhone, { required: true }),
      street: !effectiveStreet ? 'Add or select an address in your profile before booking.' : null,
    });

    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setSubmitError('Please fix the highlighted contact or address fields below.');
      if (clientErrors.customerName || clientErrors.customerPhone) {
        setContactErrors({
          ...(clientErrors.customerName ? { customerName: clientErrors.customerName } : {}),
          ...(clientErrors.customerPhone ? { customerPhone: clientErrors.customerPhone } : {}),
        });
        setContactDraft({ customerName, customerPhone });
        setContactModalOpen(true);
      } else if (clientErrors.street || clientErrors.pincode) {
        const matchedSaved = addressOptionsData.allOptions.find(
          (a) => a.key === selectedAddrKey && a._id
        );
        setAddressErrors({
          ...(clientErrors.street ? { street: clientErrors.street } : {}),
          ...(clientErrors.pincode ? { pincode: clientErrors.pincode } : {}),
        });
        setAddressDraft({
          selectedAddrKey,
          editingAddressId: matchedSaved?._id || '',
          label: matchedSaved?.label || 'Home',
          street,
          landmark,
          locality,
          pincode,
          lat,
          lng,
        });
        setAddressModalOpen(true);
      }
      return false;
    }

    if (summary.hasMultipleCategories) {
      toast.error('Only one category is allowed per booking. Remove items from other categories first.');
      return false;
    }
    if (summary.hasMultipleProviders) {
      toast.error('Please keep items from a single provider in one booking.');
      return false;
    }
    if (activeItems.some((i) => i.isAvailable === false)) {
      toast.error('Remove unavailable options before booking.');
      return false;
    }
    return true;
  };

  const handleConfirm = async (e) => {
    e?.preventDefault?.();
    if (!validateCheckoutInputs()) return;
    await submitBooking();
  };

  const submitBooking = async () => {
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanStreet = street.trim();
    const cleanLocality = locality.trim();
    const cleanPincode = pincode.trim();
    const effectiveStreet = cleanStreet || cleanLocality || city.trim();
    if (inFlightRef.current || submitting) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    setFieldErrors({});

    const bookedKeys = activeItems.map((i) => getLineKey(i.serviceId, i.variantId, i.subServiceId));

    try {
      const payload = {
        items: activeItems.map((item) => ({
          categoryId: item.categoryId || '',
          serviceGroupId: item.serviceGroupId || item.serviceId,
          serviceId: item.serviceId,
          subServiceId: item.subServiceId || '',
          variantId: item.variantId,
          providerId: item.providerId || '',
          isConsultation: Boolean(item.isConsultation),
          pricingBasis: item.pricingBasis || '',
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        })),
        expectedItems: expectedPayload.expectedItems,
        expectedTotal: serverQuote ? serverQuote.totalPrice : undefined,
        date: new Date().toISOString(),
        timeSlot: 'As soon as available',
        address: {
          street: effectiveStreet,
          landmark: landmark.trim(),
          locality: cleanLocality,
          city: city.trim(),
          state: 'Uttar Pradesh',
          zipCode: cleanPincode,
          pincode: cleanPincode,
          lat,
          lng,
        },
        customerName: cleanName,
        customerPhone: cleanPhone,
        paymentMethod: 'pending',
        idempotencyKey: idempotencyKeyRef.current,
      };

      const { data } = await api.post('/api/bookings', payload);
      // Keep the successful booking handoff visible while the cart clears and the route loads.
      setConfirmedBookingId(data._id);
      if (isCartCheckout) {
        clearBookedItems(bookedKeys);
      }
      idempotencyKeyRef.current = createIdempotencyKey();
      registerActiveBooking(data);
      navigate(`/finding/${data._id}`, { replace: true });
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.code === 'PRICE_OR_AVAILABILITY_CHANGED') {
        const nextQuote = err.response.data.quote;
        const changes = err.response.data.changes || [];
        setServerQuote(nextQuote);
        setQuoteChanges(changes);
        if (isCartCheckout) {
          syncQuoteChanges(nextQuote, changes);
        }
        idempotencyKeyRef.current = createIdempotencyKey();
        toast.error('Prices or availability changed. Please review before confirming.');
      } else if (err.response?.data?.code === 'VALIDATION_ERROR' && err.response?.data?.errors) {
        const mapped = mapServerFieldErrors(err.response.data.errors);
        setFieldErrors(mapped);
        setSubmitError('');
        if (mapped.customerName || mapped.customerPhone) {
          setContactErrors({
            ...(mapped.customerName ? { customerName: mapped.customerName } : {}),
            ...(mapped.customerPhone ? { customerPhone: mapped.customerPhone } : {}),
          });
          setContactDraft({ customerName, customerPhone });
          setContactModalOpen(true);
        } else if (mapped.street || mapped.locality || mapped.pincode) {
          const matchedSaved = addressOptionsData.allOptions.find(
            (a) => a.key === selectedAddrKey && a._id
          );
          setAddressErrors(mapped);
          setAddressDraft({
            selectedAddrKey,
            editingAddressId: matchedSaved?._id || '',
            label: matchedSaved?.label || 'Home',
            street,
            landmark,
            locality,
            pincode,
            lat,
            lng,
          });
          setAddressModalOpen(true);
        }
        /* field errors displayed inline inside the contact/address editor */
      } else if (err.response?.status === 409 && err.response?.data?.code === 'ACTIVE_BOOKING_EXISTS') {
        const conflictId = err.response.data.activeBookingId || '';
        refreshBooking(conflictId);
        const msg = err.response.data.message || ACTIVE_BOOKING_EXISTS_MESSAGE;
        setSubmitError(msg);
        toast.error(msg);
      } else {
        const errCode = err.response?.data?.code || '';
        let message = err.response?.data?.message || 'Booking failed. Your selection is saved so you can retry.';
        if (errCode === 'MISSING_LOCATION' || errCode === 'CITY_NOT_SUPPORTED') {
          message = err.response?.data?.message || 'Please select a supported Lucknow locality and PIN code.';
        } else if (errCode === 'MIXED_SKILL_NO_SINGLE_PROVIDER') {
          message = err.response?.data?.message || 'These services require different specialist professions. Please book them separately or adjust your cart.';
        } else if (errCode === 'ITEM_PROFESSION_UNMAPPED') {
          message = err.response?.data?.message || 'One or more selected items are not currently mapped to an active provider profession. Please adjust your cart.';
        } else if (errCode === 'PROVIDER_UNAVAILABLE') {
          message = err.response?.data?.message || 'No eligible nearby provider is currently available for your selected service and area.';
        } else if (!err.response) {
          message = 'Network error while reaching SkillNear. Check your connection and retry — your selection is saved.';
        }
        setSubmitError(message);
        toast.error(message);
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  if (loadingDirect) {
    return (
      <div className="container" style={{ padding: '64px 16px', textAlign: 'center' }}>
        <Loader2 size={28} className="spin" style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
        <p className="text-small" style={{ marginTop: 10 }}>Loading checkout…</p>
      </div>
    );
  }

  if (confirmedBookingId) {
    return (
      <div className="container" style={{ padding: '32px 16px' }}>
        <ProviderFindingAnimation locality={locality} city={city} />
      </div>
    );
  }

  if (submitting && activeItems.length === 0) {
    return (
      <div className="container" role="status" style={{ padding: '64px 16px', textAlign: 'center' }}>
        <Loader2 size={28} className="spin" style={{ color: 'var(--color-accent)' }} aria-hidden="true" />
        <p className="text-small" style={{ marginTop: 10 }}>Confirming booking.</p>
      </div>
    );
  }

  if (activeItems.length === 0) {
    return (
      <div className="container" style={{ padding: '48px 16px' }}>
        <EmptyState
          title="Nothing to check out"
          description="Add service options to your cart before proceeding to checkout."
          action={
            <Link to="/" className="sn-btn sn-btn--primary">
              Browse services
            </Link>
          }
        />
      </div>
    );
  }

  const displaySubtotal = serverQuote ? serverQuote.subtotal : summary.subtotal;
  const displayTax =
    serverQuote && Number.isFinite(Number(serverQuote.tax))
      ? Number(serverQuote.tax)
      : null;
  const displayTotal = serverQuote
    ? serverQuote.totalPrice
    : displaySubtotal;
  const feeLines = getFeeBreakdownLines(serverQuote, displayTax);
  const feeLabel = formatPlatformFeeLabel();

  const hasBlockingUnavailable =
    activeItems.some((i) => i.isAvailable === false) ||
    quoteChanges.some((c) => c.type === 'unavailable');

  const fieldErrorList = Object.values(fieldErrors).filter(Boolean);

  const selectedAddressObj =
    addressOptionsData.allOptions.find((a) => a.key === selectedAddrKey) ||
    addressOptionsData.initialSelection ||
    null;
  const locationHeaderLabel =
    selectedAddressObj?.label || (locality.trim() ? locality.trim() : 'Service location');
  const fullAddressSummary = formatAddressLine({
    street,
    locality,
    city,
    state: 'Uttar Pradesh',
    pincode,
  });
  const isBookingBlocked =
    !isOnline ||
    activeItems.length === 0 ||
    hasActiveBooking ||
    submitting ||
    quoteLoading ||
    Boolean(quoteError) ||
    !serverQuote ||
    hasBlockingUnavailable ||
    summary.hasMultipleCategories ||
    summary.hasMultipleProviders ||
    quoteChanges.length > 0;

  const sliderDisabledLabel = !isOnline
    ? 'Offline — reconnect to confirm'
    : hasActiveBooking
      ? 'Active booking in progress'
      : hasBlockingUnavailable
        ? 'Remove unavailable items'
        : quoteChanges.length > 0
          ? 'Review price updates above'
          : quoteError
            ? 'Recheck availability to continue'
            : quoteLoading || !serverQuote
              ? 'Calculating final total…'
              : 'Complete details to confirm';

  const draftAddressQuery = addressDraft
    ? buildAddressGeocodeQuery({
      street: addressDraft.street,
      locality: addressDraft.locality,
      city,
      pincode: addressDraft.pincode,
    })
    : '';

  return (
    <>
      {/* =================================================================
          MOBILE CHECKOUT (<= 767px) — Dedicated App-Like Monochrome Flow
          ================================================================= */}
      <div className="mco-root">
        <header className="mco-header">
          <button
            type="button"
            className="mco-header__btn"
            onClick={openAddressModal}
            aria-label={`Service location: ${locationHeaderLabel}. Tap to edit address.`}
          >
            <span className="mco-header__pin" aria-hidden="true">
              <MapPin size={17} strokeWidth={2.2} />
            </span>
            <span className="mco-header__text">
              <span className="mco-header__label-row">
                <span className="mco-header__label">{locationHeaderLabel}</span>
                <ChevronDown size={15} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <span className="mco-header__addr">
                {fullAddressSummary || 'Tap to add your service address'}
              </span>
            </span>
          </button>
        </header>

        <div className="mco-body">
          {(quoteChanges.length > 0 || (quoteError && !hasActiveBooking) || submitError) && (
            <div className="mco-alerts">
              {quoteChanges.length > 0 && (
                <div className="sn-cart-warning" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    <p style={{ fontWeight: 600, marginBottom: 6, fontSize: 13 }}>
                      Prices or availability updated — review before confirming
                    </p>
                    <ul style={{ paddingLeft: 16, marginBottom: 10, fontSize: 12.5 }}>
                      {quoteChanges.map((change, idx) => (
                        <li key={idx}>{change.message}</li>
                      ))}
                    </ul>
                    <Button size="sm" variant="outline" onClick={() => setQuoteChanges([])}>
                      I have reviewed these updates
                    </Button>
                  </div>
                </div>
              )}

              {quoteError && !hasActiveBooking && (
                <div className="sn-cart-error" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    <p style={{ marginBottom: 8, fontSize: 12.5 }}>{quoteError}</p>
                    <Button size="sm" variant="outline" onClick={() => revalidateQuote()} loading={quoteLoading}>
                      Recheck availability
                    </Button>
                  </div>
                </div>
              )}

              {submitError && (
                <div className="checkout-validation-summary" role="alert">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    <p style={{ margin: 0, fontWeight: 600, fontSize: 13 }}>{submitError}</p>
                    {fieldErrorList.length > 0 && (
                      <ul style={{ fontSize: 12 }}>
                        {fieldErrorList.map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Selected Services */}
          <section className="mco-card" aria-label="Selected services">
            <div className="mco-card__head">
              <h2 className="mco-card__title">Selected services</h2>
              <span className="mco-card__meta">
                {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'} · {summary.unitCount}{' '}
                {summary.unitCount === 1 ? 'unit' : 'units'}
              </span>
            </div>

            <div className="ssc-list">
              {activeItems.map((item) => {
                const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
                return (
                  <SelectedServiceCard
                    key={lineKey}
                    item={item}
                    categoryFallback={directService?.category || ''}
                    minQty={CHECKOUT_MIN_QTY}
                    maxQty={CHECKOUT_MAX_QTY}
                    disabled={hasActiveBooking || submitting}
                    onDecrement={() => handleQuantityChange(item, item.quantity - 1)}
                    onIncrement={() => handleQuantityChange(item, item.quantity + 1)}
                    onRemove={isCartCheckout ? () => handleRemoveItem(item) : undefined}
                  />
                );
              })}
            </div>
          </section>

          {/* 3A. Contact Details Card (Mobile) */}
          <section className="mco-card" aria-label="Contact details">
            <div className="mco-card__head">
              <h2 className="mco-card__title">Contact details</h2>
              <button
                type="button"
                className="mco-text-btn"
                onClick={openContactModal}
              >
                Edit
              </button>
            </div>

            <div className="mco-contact">
              <div className="mco-contact__row">
                <User size={15} className="mco-contact__icon" aria-hidden="true" />
                <span className={customerName.trim() ? 'mco-contact__primary' : 'mco-contact__missing'}>
                  {customerName.trim() || 'Add your full name'}
                </span>
              </div>
              <div className="mco-contact__row">
                <Phone size={15} className="mco-contact__icon" aria-hidden="true" />
                <span className={customerPhone.trim() ? 'mco-contact__secondary' : 'mco-contact__missing'}>
                  {customerPhone.trim() || 'Add 10-digit mobile number'}
                </span>
              </div>
            </div>
          </section>

          {/* 3B. Service Address Card (Mobile) */}
          <section className="mco-card" aria-label="Service address">
            <div className="mco-card__head">
              <h2 className="mco-card__title">Service address</h2>
              <button
                type="button"
                className="mco-text-btn"
                onClick={openAddressModal}
              >
                Edit
              </button>
            </div>

            <div className="mco-contact">
              <div className="mco-contact__row">
                <MapPin size={15} className="mco-contact__icon" aria-hidden="true" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className={fullAddressSummary ? 'mco-contact__secondary' : 'mco-contact__missing'}>
                    {fullAddressSummary || 'Add complete service address'}
                  </div>
                  {(locality.trim() || pincode.trim() || landmark.trim()) && (
                    <div className="mco-contact__meta">
                      {locality.trim() && <span>{locality.trim()}</span>}
                      {locality.trim() && pincode.trim() && (
                        <span className="mco-contact__dot" aria-hidden="true">·</span>
                      )}
                      {pincode.trim() && <span>PIN {pincode.trim()}</span>}
                      {(locality.trim() || pincode.trim()) && landmark.trim() && (
                        <span className="mco-contact__dot" aria-hidden="true">·</span>
                      )}
                      {landmark.trim() && <span>Near {landmark.trim()}</span>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 4. Bill Details */}
          <section className="mco-card" aria-label="Bill details">
            <div className="mco-card__head">
              <h2 className="mco-card__title">Bill details</h2>
            </div>

            <BillingBreakdown
              subtotal={displaySubtotal}
              fallbackLines={feeLines}
              emptyFeeLabel={feeLabel}
              emptyFeeValue={quoteLoading ? 'Calculating…' : '—'}
              total={displayTotal}
              totalValue={quoteLoading && !serverQuote ? 'Calculating…' : ''}
              currency={summary.currency}
            />
          </section>
        </div>

        {/* 5. Fixed Bottom Booking Panel */}
        <div className="mco-bottom-panel" role="region" aria-label="Booking confirmation">
          <div className="mco-total-row">
            <span className="mco-total-row__label">Total payable</span>
            <span className="mco-total-row__value">
              {quoteLoading && !serverQuote
                ? 'Calculating…'
                : formatMoney(displayTotal, summary.currency)}
            </span>
          </div>

          <SlideToConfirmBooking
            onConfirm={handleConfirm}
            disabled={isBookingBlocked}
            loading={submitting}
            label="Slide to Confirm Booking"
            disabledLabel={sliderDisabledLabel}
          />
        </div>
      </div>

      {/* =================================================================
          DESKTOP CHECKOUT (>= 768px) — Existing Layout Unchanged
          ================================================================= */}
      <div className="container pp-page pp-page--checkout checkout-desktop-only">
        <h1 className="text-h1" style={{ marginBottom: 20 }}>Checkout</h1>

        {quoteChanges.length > 0 && (
          <div className="sn-cart-warning" role="alert" style={{ marginBottom: 20 }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <p style={{ fontWeight: 600, marginBottom: 6 }}>
                Prices or availability updated — please review before confirming
              </p>
              <ul style={{ paddingLeft: 18, marginBottom: 10 }}>
                {quoteChanges.map((change, idx) => (
                  <li key={idx}>{change.message}</li>
                ))}
              </ul>
              <Button size="sm" variant="outline" onClick={() => setQuoteChanges([])}>
                I have reviewed these updates
              </Button>
            </div>
          </div>
        )}

        {quoteError && !hasActiveBooking && (
          <div className="sn-cart-error" role="alert" style={{ marginBottom: 20 }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <p style={{ marginBottom: 8 }}>{quoteError}</p>
              <Button size="sm" variant="outline" onClick={revalidateQuote} loading={quoteLoading}>
                Recheck availability
              </Button>
            </div>
          </div>
        )}

        {submitError && (
          <div className="checkout-validation-summary" role="alert">
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontWeight: 600 }}>{submitError}</p>
              {fieldErrorList.length > 0 && (
                <ul>
                  {fieldErrorList.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        <form className="checkout-grid" onSubmit={handleConfirm} noValidate>
          <div style={{ minWidth: 0 }}>
            <section className="checkout-section" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <CheckoutContactAddressCards
                customerName={customerName}
                customerPhone={customerPhone}
                fullAddressSummary={fullAddressSummary}
                locality={locality}
                pincode={pincode}
                landmark={landmark}
                openContactModal={openContactModal}
                openAddressModal={openAddressModal}
              />
            </section>
          </div>

          <aside className="checkout-summary-aside">
            <div className="sn-cart-panel">
              <div className="sn-cart-heading-row">
                <h2 className="sn-cart-heading">Order summary</h2>
                <span className="sn-cart-counts">
                  {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'} · {summary.unitCount}{' '}
                  {summary.unitCount === 1 ? 'unit' : 'units'}
                </span>
              </div>

              <div className="ssc-list sn-cart-group">
                {activeItems.map((item) => {
                  const lineKey = getLineKey(item.serviceId, item.variantId, item.subServiceId);
                  return (
                    <SelectedServiceCard
                      key={lineKey}
                      item={item}
                      categoryFallback={directService?.category || ''}
                      minQty={CHECKOUT_MIN_QTY}
                      maxQty={CHECKOUT_MAX_QTY}
                      disabled={hasActiveBooking || submitting}
                      onDecrement={() => handleQuantityChange(item, item.quantity - 1)}
                      onIncrement={() => handleQuantityChange(item, item.quantity + 1)}
                      onRemove={isCartCheckout ? () => handleRemoveItem(item) : undefined}
                    />
                  );
                })}
              </div>

              <BillingBreakdown
                subtotal={displaySubtotal}
                fallbackLines={feeLines}
                emptyFeeLabel={feeLabel}
                emptyFeeValue={quoteLoading ? 'Calculating…' : '—'}
                total={displayTotal}
                totalValue={quoteLoading && !serverQuote ? 'Calculating…' : ''}
                currency={summary.currency}
                className="sn-cart-totals"
              />

              <div style={{ marginTop: 16 }}>
                <SlideToConfirmBooking
                  onConfirm={handleConfirm}
                  disabled={isBookingBlocked}
                  loading={submitting}
                  label="Slide to Confirm Booking"
                  disabledLabel={sliderDisabledLabel}
                />
              </div>
              <p className="sn-field-hint" style={{ textAlign: 'center', marginTop: 10 }}>
                Payment is collected after service completion. Final prices are verified by the server.
              </p>
            </div>
          </aside>
        </form>
      </div>

      {/* 1. Dedicated Contact Details Editor (Name + Mobile Number ONLY) */}
      <MobileCheckoutSheet
        open={contactModalOpen}
        desktopDialog
        title="Edit contact details"
        onClose={() => {
          if (savingContact) return;
          setContactModalOpen(false);
          setContactErrors({});
        }}
        footer={
          <>
            <Button
              variant="outline"
              disabled={savingContact}
              onClick={() => {
                setContactModalOpen(false);
                setContactErrors({});
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" loading={savingContact} onClick={handleSaveContact}>
              Save
            </Button>
          </>
        }
      >
        {contactDraft && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {contactErrors._form && (
              <p className="mco-form-error" role="alert">
                {contactErrors._form}
              </p>
            )}

            <div className="sn-field" style={{ marginBottom: 0 }}>
              <label htmlFor="checkout-edit-name" className="sn-label">Full name</label>
              <input
                id="checkout-edit-name"
                type="text"
                maxLength={FIELD_LIMITS.FULL_NAME_MAX}
                className={`input-field${contactErrors.customerName ? ' checkout-field-invalid is-invalid' : ''}`}
                aria-invalid={Boolean(contactErrors.customerName)}
                aria-describedby={contactErrors.customerName ? 'checkout-edit-name-err' : undefined}
                value={contactDraft.customerName}
                onChange={(e) => {
                  const value = e.target.value;
                  setContactDraft((prev) => (prev ? { ...prev, customerName: value } : prev));
                  setContactErrors((prev) => ({ ...prev, customerName: undefined, _form: undefined }));
                }}
              />
              {contactErrors.customerName && (
                <span id="checkout-edit-name-err" role="alert" className="sn-field-error">{contactErrors.customerName}</span>
              )}
            </div>

            <div className="sn-field" style={{ marginBottom: 0 }}>
              <label htmlFor="checkout-edit-phone" className="sn-label">Mobile number</label>
              <input
                id="checkout-edit-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={10}
                placeholder="9876543210"
                className={`input-field${contactErrors.customerPhone ? ' checkout-field-invalid is-invalid' : ''}`}
                aria-invalid={Boolean(contactErrors.customerPhone)}
                aria-describedby={contactErrors.customerPhone ? 'checkout-edit-phone-err' : undefined}
                value={contactDraft.customerPhone}
                onChange={(e) => {
                  const value = clampPhoneDigits(e.target.value);
                  setContactDraft((prev) => (prev ? { ...prev, customerPhone: value } : prev));
                  setContactErrors((prev) => ({ ...prev, customerPhone: undefined, _form: undefined }));
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  const value = clampPhoneDigits(e.clipboardData.getData('text'));
                  setContactDraft((prev) => (prev ? { ...prev, customerPhone: value } : prev));
                  setContactErrors((prev) => ({ ...prev, customerPhone: undefined, _form: undefined }));
                }}
              />
              {contactErrors.customerPhone && (
                <span id="checkout-edit-phone-err" role="alert" className="sn-field-error">{contactErrors.customerPhone}</span>
              )}
            </div>
          </div>
        )}
      </MobileCheckoutSheet>

      {/* 2. Dedicated Service Address Editor (Address fields & location picker ONLY) */}
      <MobileCheckoutSheet
        open={addressModalOpen}
        desktopDialog
        title="Edit service address"
        subtitle="Select a saved address or update your location details"
        onClose={() => {
          if (savingAddress) return;
          setAddressModalOpen(false);
          setAddressErrors({});
        }}
        footer={
          <>
            <Button
              variant="outline"
              disabled={savingAddress}
              onClick={() => {
                setAddressModalOpen(false);
                setAddressErrors({});
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" loading={savingAddress} onClick={handleSaveAddress}>
              Save
            </Button>
          </>
        }
      >
        {addressDraft && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {addressErrors._form && (
              <p className="mco-form-error" role="alert">
                {addressErrors._form}
              </p>
            )}

            {addressOptionsData.allOptions.length > 0 && (
              <CheckoutAddressPicker
                options={addressOptionsData.allOptions}
                selectedKey={addressDraft.selectedAddrKey}
                onSelect={handleDraftSelectAddress}
                showManageLink={false}
              />
            )}

            <div className="sn-field" style={{ marginBottom: 0 }}>
              <label htmlFor="checkout-edit-street" className="sn-label">House / Flat / Street</label>
              <input
                id="checkout-edit-street"
                type="text"
                maxLength={FIELD_LIMITS.ADDRESS_LINE_MAX}
                className={`input-field${addressErrors.street ? ' checkout-field-invalid is-invalid' : ''}`}
                aria-invalid={Boolean(addressErrors.street)}
                aria-describedby={addressErrors.street ? 'checkout-edit-street-err' : undefined}
                value={addressDraft.street}
                onChange={(e) => {
                  const value = e.target.value;
                  setAddressDraft((prev) =>
                    prev ? { ...prev, street: value, selectedAddrKey: 'custom' } : prev
                  );
                  setAddressErrors((prev) => ({ ...prev, street: undefined, _form: undefined }));
                }}
              />
              {addressErrors.street && (
                <span id="checkout-edit-street-err" role="alert" className="sn-field-error">{addressErrors.street}</span>
              )}
            </div>

            <div className="sn-field" style={{ marginBottom: 0 }}>
              <label htmlFor="checkout-edit-landmark" className="sn-label">Nearby landmark (optional)</label>
              <input
                id="checkout-edit-landmark"
                type="text"
                maxLength={FIELD_LIMITS.LANDMARK_MAX}
                placeholder="e.g., Near City Hospital"
                className="input-field"
                value={addressDraft.landmark || ''}
                onChange={(e) => {
                  const value = e.target.value;
                  setAddressDraft((prev) =>
                    prev ? { ...prev, landmark: value, selectedAddrKey: 'custom' } : prev
                  );
                }}
              />
            </div>

            <div className="checkout-two-col" style={{ gap: 10 }}>
              <div className="sn-field" style={{ marginBottom: 0 }}>
                <label htmlFor="checkout-edit-locality" className="sn-label">Locality / Area</label>
                <input
                  id="checkout-edit-locality"
                  type="text"
                  maxLength={FIELD_LIMITS.LOCATION_NAME_MAX}
                  className="input-field"
                  value={addressDraft.locality}
                  onChange={(e) => {
                    const value = e.target.value;
                    setAddressDraft((prev) =>
                      prev ? { ...prev, locality: value, selectedAddrKey: 'custom' } : prev
                    );
                  }}
                />
              </div>
              <div className="sn-field" style={{ marginBottom: 0 }}>
                <label htmlFor="checkout-edit-pincode" className="sn-label">PIN code</label>
                <input
                  id="checkout-edit-pincode"
                  type="tel"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="226001"
                  className={`input-field${addressErrors.pincode ? ' checkout-field-invalid is-invalid' : ''}`}
                  aria-invalid={Boolean(addressErrors.pincode)}
                  aria-describedby={addressErrors.pincode ? 'checkout-edit-pincode-err' : undefined}
                  value={addressDraft.pincode}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setAddressDraft((prev) =>
                      prev ? { ...prev, pincode: value, selectedAddrKey: 'custom' } : prev
                    );
                    setAddressErrors((prev) => ({ ...prev, pincode: undefined, _form: undefined }));
                  }}
                />
                {addressErrors.pincode && (
                  <span id="checkout-edit-pincode-err" role="alert" className="sn-field-error">{addressErrors.pincode}</span>
                )}
              </div>
            </div>

            <div className="mco-sheet-map">
              <MapPicker
                lat={addressDraft.lat}
                lng={addressDraft.lng}
                addressQuery={draftAddressQuery}
                onChange={handleDraftMapPick}
                onGeocode={handleDraftMapGeocode}
              />
            </div>
          </div>
        )}
      </MobileCheckoutSheet>

    </>
  );
};

export default BookingFlow;
