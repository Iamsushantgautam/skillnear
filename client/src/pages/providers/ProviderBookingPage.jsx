import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import Button from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import Dropdown from '../../components/ui/Dropdown';
import { LoadingBoundary, SkeletonButton, SkeletonText } from '../../components/ui/Skeleton';
import MapPicker from '../../components/MapPicker';
import CheckoutAddressPicker from '../../components/booking/CheckoutAddressPicker';
import CheckoutContactAddressCards from '../../components/booking/CheckoutContactAddressCards';
import MobileCheckoutSheet from '../../components/booking/MobileCheckoutSheet';
import SelectedServicesSummaryCard from '../../components/booking/SelectedServicesSummaryCard';
import SelectedServiceCard from '../../components/booking/SelectedServiceCard';
import BillingBreakdown from '../../components/booking/BillingBreakdown';
import { useBookingStatus } from '../../context/BookingStatusProvider';
import { ACTIVE_BOOKING_EXISTS_MESSAGE } from '../../utils/bookingStatus';
import { formatMoney } from '../../utils/serviceOptions';
import { buildItemImagePayload } from '../../utils/serviceImages';
import { formatCustomerFeeLabel } from '../../utils/billingLabels';
import {
  extractUserCoords,
  getCheckoutAddressOptions,
  buildAddressGeocodeQuery,
  formatPhoneForInput,
  formatAddressLine,
} from '../../utils/addressUtils';
import {
  FIELD_LIMITS,
  clampPhoneDigits,
  validateFullName,
  validateIndianPhone,
  collectErrors,
  focusFirstInvalidField,
} from '../../utils/validationRules';
import '../../styles/Dashboard.css';
import { getIstDateKey } from '../../utils/bookingTime';
import '../../styles/ProductPages.css';
import '../../styles/MobileCheckout.css';
import '../../styles/ProviderMarketplace.css';

const getTodayIso = () => getIstDateKey(new Date());

const FIELD_ID_MAP = {
  customerName: 'hb-name',
  customerPhone: 'hb-phone',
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

const ProviderBookingPage = () => {
  const { providerId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, userLocation } = useAuthStore();
  const { hasActiveBooking, registerActiveBooking, refreshBooking } = useBookingStatus();

  const addressOptionsData = useMemo(
    () => getCheckoutAddressOptions(user, userLocation),
    [user, userLocation]
  );
  const profileCoords = useMemo(() => extractUserCoords(user), [user]);

  const [providerData, setProviderData] = useState(null);
  const [loadedId, setLoadedId] = useState('');
  const [error, setError] = useState('');

  const [offeringId, setOfferingId] = useState(searchParams.get('offeringId') || '');
  const [dateStr, setDateStr] = useState(getTodayIso());
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);

  const [customerName, setCustomerName] = useState(() => user?.fullName || user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(() => formatPhoneForInput(user?.phone || ''));
  const [selectedAddrKey, setSelectedAddrKey] = useState(
    () => addressOptionsData.initialSelection?.key || ''
  );
  const [street, setStreet] = useState(() => addressOptionsData.initialSelection?.street || '');
  const [locality, setLocality] = useState(() => addressOptionsData.initialSelection?.locality || '');
  const [pincode, setPincode] = useState(() => addressOptionsData.initialSelection?.pincode || '');
  const [lat, setLat] = useState(() => profileCoords?.lat ?? null);
  const [lng, setLng] = useState(() => profileCoords?.lng ?? null);
  const [paymentMethod, setPaymentMethod] = useState('cash_on_delivery');
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [contactEditorOpen, setContactEditorOpen] = useState(false);
  const [addressEditorOpen, setAddressEditorOpen] = useState(false);
  const [summarySheetOpen, setSummarySheetOpen] = useState(false);

  const nameTouchedRef = useRef(false);
  const phoneTouchedRef = useRef(false);
  const addressTouchedRef = useRef(false);
  const coordsTouchedRef = useRef(false);

  const loading = loadedId !== providerId;

  useEffect(() => {
    if (!user?.token) return;
    refreshBooking();
  }, [user?.token, refreshBooking]);

  useEffect(() => {
    if (!user) return;
    if (!nameTouchedRef.current && (user.fullName || user.name)) {
      setCustomerName(user.fullName || user.name);
    }
    if (!phoneTouchedRef.current && user.phone) {
      setCustomerPhone(formatPhoneForInput(user.phone));
    }
  }, [user]);

  useEffect(() => {
    if (!user || addressTouchedRef.current) return;
    const init = addressOptionsData.initialSelection;
    if (init) {
      setSelectedAddrKey(init.key);
      setStreet(init.street || '');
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

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (submitError) setSubmitError('');
  };

  const handleSelectAddressOption = (addr) => {
    addressTouchedRef.current = true;
    setSelectedAddrKey(addr.key);
    setStreet(addr.street || '');
    setLocality(addr.locality || '');
    setPincode(addr.pincode || '');
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next.street;
      delete next.locality;
      delete next.pincode;
      return next;
    });
    setSubmitError('');

    if (addr.isCurrent && profileCoords) {
      coordsTouchedRef.current = false;
      setLat(profileCoords.lat);
      setLng(profileCoords.lng);
    } else {
      coordsTouchedRef.current = false;
      setLat(null);
      setLng(null);
    }
  };

  const handleMapPick = useCallback(({ lat: nextLat, lng: nextLng }) => {
    coordsTouchedRef.current = true;
    setLat(nextLat);
    setLng(nextLng);
  }, []);

  const handleMapGeocode = useCallback(({ lat: nextLat, lng: nextLng }) => {
    if (!coordsTouchedRef.current) {
      setLat(nextLat);
      setLng(nextLng);
    }
  }, []);

  const addressQuery = useMemo(
    () => buildAddressGeocodeQuery({ street, locality, city: 'Lucknow', pincode }),
    [street, locality, pincode]
  );

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/api/providers/${providerId}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setProviderData(res.data);
        const initialId = searchParams.get('offeringId') || res.data?.offerings?.[0]?._id || '';
        setOfferingId(initialId);
        const initialOff = (res.data?.offerings || []).find((o) => o._id === initialId);
        if (initialOff?.minimumBookingMinutes) {
          setDurationMinutes(initialOff.minimumBookingMinutes);
        }
        setLoadedId(providerId);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setError(err?.response?.data?.message || 'Could not load provider.');
        setLoadedId(providerId);
      });
    return () => controller.abort();
  }, [providerId, searchParams]);

  useEffect(() => {
    if (!providerId || !dateStr) return undefined;
    const controller = new AbortController();
    api.get(
      `/api/providers/${providerId}/availability?date=${encodeURIComponent(dateStr)}&durationMinutes=${durationMinutes}`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextSlots = Array.isArray(res.data?.slots) ? res.data.slots : [];
        setSlots(nextSlots);
        setSelectedSlot(nextSlots[0] || null);
        setSlotsLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSlots([]);
          setSelectedSlot(null);
          setSlotsLoading(false);
        }
      });
    return () => controller.abort();
  }, [providerId, dateStr, durationMinutes]);

  const offerings = useMemo(() => providerData?.offerings || [], [providerData]);
  const selectedOffering = offerings.find((o) => o._id === offeringId) || offerings[0] || null;

  const durationOptions = useMemo(() => {
    if (!selectedOffering) return [60, 120, 180];
    const minM = selectedOffering.minimumBookingMinutes || 60;
    const maxM = selectedOffering.maximumBookingMinutes || 480;
    const incM = selectedOffering.bookingIncrementMinutes || 60;
    const list = [];
    for (let m = minM; m <= maxM; m += incM) list.push(m);
    return list;
  }, [selectedOffering]);

  const [serverQuote, setServerQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  useEffect(() => {
    if (!user?.token || !selectedOffering?._id || !durationMinutes) {
      setServerQuote(null);
      setQuoteError('');
      return undefined;
    }
    const controller = new AbortController();
    setQuoteLoading(true);
    setQuoteError('');
    api
      .post(
        '/api/provider-bookings/quote',
        {
          offeringId: selectedOffering._id,
          durationMinutes,
          paymentMethod,
          city: 'Lucknow',
          pincode: pincode || '',
        },
        { signal: controller.signal }
      )
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setServerQuote(data?.quote || null);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setServerQuote(null);
        setQuoteError(
          err?.response?.data?.message || 'Unable to verify pricing from the server.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setQuoteLoading(false);
      });
    return () => controller.abort();
  }, [user?.token, selectedOffering?._id, durationMinutes, paymentMethod, pincode]);

  const previewQuote = useMemo(() => {
    if (!selectedOffering) return null;
    if (serverQuote) {
      const feeBreakdown = Array.isArray(serverQuote.feeBreakdown)
        ? serverQuote.feeBreakdown
        : [];
      return {
        subtotal: Number(serverQuote.subtotal ?? 0),
        tax: Number(serverQuote.tax ?? 0),
        total: Number(serverQuote.totalPrice ?? 0),
        feeBreakdown,
        isAuthoritative: true,
      };
    }
    const subtotalPaise = Math.round((selectedOffering.hourlyRateInPaise * durationMinutes) / 60);
    return {
      subtotal: subtotalPaise / 100,
      tax: null,
      total: subtotalPaise / 100,
      feeBreakdown: [],
      isAuthoritative: false,
    };
  }, [selectedOffering, durationMinutes, serverQuote]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) {
      navigate('/login');
      return;
    }
    if (hasActiveBooking) {
      toast.error(ACTIVE_BOOKING_EXISTS_MESSAGE);
      return;
    }
    if (!selectedOffering || !selectedSlot) {
      toast.error('Select a service and an available time slot.');
      return;
    }

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanStreet = street.trim();
    const cleanLocality = locality.trim();
    const cleanPincode = pincode.trim();
    const effectiveStreet = cleanStreet || cleanLocality || 'Lucknow';

    const clientErrors = collectErrors({
      customerName: validateFullName(cleanName, { required: true, label: 'Full name' }),
      customerPhone: validateIndianPhone(cleanPhone, { required: true }),
      street: !effectiveStreet ? 'Add or select an address in your profile before booking.' : null,
    });

    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setSubmitError('Please fix the highlighted contact or address fields below.');
      if (clientErrors.customerName || clientErrors.customerPhone) setContactEditorOpen(true);
      focusFirstInvalidField(clientErrors, FIELD_ID_MAP);
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    setFieldErrors({});
    try {
      const idempotencyKey = `hr-${providerId}-${selectedOffering._id}-${selectedSlot.scheduledStart}`;
      const { data: createdHourly } = await api.post('/api/provider-bookings', {
        providerId,
        offeringId: selectedOffering._id,
        scheduledStart: selectedSlot.scheduledStart,
        durationMinutes,
        address: {
          street: effectiveStreet,
          locality: cleanLocality,
          city: 'Lucknow',
          state: 'Uttar Pradesh',
          zipCode: cleanPincode,
          pincode: cleanPincode,
          lat,
          lng,
        },
        customerName: cleanName,
        customerPhone: cleanPhone,
        paymentMethod,
        idempotencyKey,
      });
      if (createdHourly?._id) {
        registerActiveBooking(createdHourly);
      }
      toast.success('Direct booking request sent to the provider.');
      navigate('/bookings');
    } catch (err) {
      if (err?.response?.status === 409 && err?.response?.data?.code === 'ACTIVE_BOOKING_EXISTS') {
        const conflictId = err.response.data.activeBookingId || '';
        refreshBooking(conflictId);
        const message = err.response.data.message || ACTIVE_BOOKING_EXISTS_MESSAGE;
        setSubmitError(message);
        toast.error(message);
      } else if (err?.response?.data?.code === 'VALIDATION_ERROR' && err?.response?.data?.errors) {
        const mapped = mapServerFieldErrors(err.response.data.errors);
        setFieldErrors(mapped);
        setSubmitError(err.response.data.message || 'Please fix the highlighted fields below.');
        if (mapped.customerName || mapped.customerPhone) setContactEditorOpen(true);
        focusFirstInvalidField(mapped, FIELD_ID_MAP);
        toast.error(Object.values(mapped)[0] || err.response.data.message);
      } else {
        const message = err?.response?.data?.message || 'Unable to send booking request.';
        setSubmitError(message);
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading booking options" className="pm-page">
        <div className="pm-container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <SkeletonText loading width="42%" height={24} />
          <SkeletonText loading lines={2} width="78%" lastLineWidth="52%" height={14} gap={8} />
          <SkeletonText loading lines={3} width="100%" lastLineWidth="68%" height={16} gap={12} />
          <SkeletonButton loading width={160} height={42} />
        </div>
      </LoadingBoundary>
    );
  }

  if (error || !providerData?.provider) {
    return (
      <div className="pm-page">
        <div className="pm-container">
          <ErrorState title="Could not open booking" message={error} onRetry={() => navigate('/providers')} />
        </div>
      </div>
    );
  }

  const { provider } = providerData;
  const fieldErrorList = Object.values(fieldErrors).filter(Boolean);
  const hourlyCategory = selectedOffering?.categoryId?.name || selectedOffering?.categoryName || 'Hourly service';
  const hourlyDuration = durationMinutes % 60 === 0 ? durationMinutes / 60 + ' hr' : durationMinutes + ' min';
  const hourlySnapshot = previewQuote && selectedOffering ? {
    itemCount: 1,
    unitCount: 1,
    categoryLabel: hourlyCategory,
    totalLabel: previewQuote.isAuthoritative ? 'Total payable' : 'Estimated total',
    totalPayable: previewQuote.total,
    currency: selectedOffering.currency || 'INR',
    summaryStatusLabel: hourlyDuration,
  } : null;

  return (
    <div className="pm-page">
      <div className="pm-container">
        <h1 className="dash-title">Book {provider.name}</h1>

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

        <form onSubmit={handleSubmit} className="pm-profile-layout" noValidate>
          <div className="pm-profile-main">
            <section className="dash-section">
              <h2 className="dash-section-title">1. Service &amp; duration</h2>
              <div className="dash-form-grid">
                <div className="dash-field">
                  <label htmlFor="hb-off" className="dash-field__label">Service</label>
                  <Dropdown
                    id="hb-off"
                    value={selectedOffering?._id || ''}
                    onChange={(val) => {
                      const next = offerings.find((o) => o._id === val);
                      setOfferingId(val);
                      if (next?.minimumBookingMinutes) setDurationMinutes(next.minimumBookingMinutes);
                    }}
                    options={offerings.map((o) => ({
                      value: String(o._id),
                      label: `${o.title} — ${formatMoney(o.hourlyRate, 'INR')}/hr`,
                    }))}
                  />
                </div>

                <div className="dash-field">
                  <label htmlFor="hb-dur" className="dash-field__label">Duration</label>
                  <Dropdown
                    id="hb-dur"
                    value={String(durationMinutes)}
                    onChange={(val) => {
                      setSlotsLoading(true);
                      setDurationMinutes(Number(val));
                    }}
                    options={durationOptions.map((mins) => ({
                      value: String(mins),
                      label: mins % 60 === 0 ? `${mins / 60} ${mins === 60 ? 'hour' : 'hours'}` : `${mins} minutes`,
                    }))}
                  />
                </div>
              </div>
            </section>

            <section className="dash-section">
              <h2 className="dash-section-title">2. Choose date &amp; time</h2>
              <div className="dash-field" style={{ maxWidth: 240 }}>
                <label htmlFor="hb-date" className="dash-field__label">Preferred date</label>
                <input
                  id="hb-date"
                  type="date"
                  min={getTodayIso()}
                  className="dash-input"
                  value={dateStr}
                  onChange={(e) => {
                    setSlotsLoading(true);
                    setDateStr(e.target.value);
                  }}
                />
              </div>

              {slotsLoading ? (
                <p className="dash-section-desc">Loading open time slots…</p>
              ) : slots.length === 0 ? (
                <p className="dash-section-desc">No open slots on this date for {durationMinutes} min. Try another day.</p>
              ) : (
                <div className="pm-slots-grid" role="group" aria-label="Available slots">
                  {slots.map((slot) => (
                    <button
                      key={slot.scheduledStart}
                      type="button"
                      className={`pm-slot-btn${selectedSlot?.scheduledStart === slot.scheduledStart ? ' is-selected' : ''}`}
                      onClick={() => setSelectedSlot(slot)}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="dash-section">
              <h2 className="dash-section-title">3. Service address &amp; contact</h2>

              <CheckoutContactAddressCards
                customerName={customerName}
                customerPhone={customerPhone}
                fullAddressSummary={(street || locality || pincode) ? formatAddressLine({ street, locality, city: 'Lucknow', state: 'Uttar Pradesh', pincode }) : ''}
                locality={locality}
                pincode={pincode}
                openContactModal={() => setContactEditorOpen(true)}
                openAddressModal={() => setAddressEditorOpen(true)}
              />
              {(fieldErrors.customerName || fieldErrors.customerPhone) && (
                <p className="sn-field-error" role="alert">{fieldErrors.customerName || fieldErrors.customerPhone}</p>
              )}

              <MobileCheckoutSheet
                open={contactEditorOpen}
                desktopDialog
                title="Edit contact details"
                onClose={() => setContactEditorOpen(false)}
                footer={<Button type="button" variant="primary" onClick={() => setContactEditorOpen(false)}>Done</Button>}
              >
              <div className="dash-form-grid" style={{ marginBottom: 'var(--space-4)' }}>
                <div className="dash-field">
                  <label htmlFor="hb-name" className="dash-field__label">Full name</label>
                  <input
                    id="hb-name"
                    maxLength={FIELD_LIMITS.FULL_NAME_MAX}
                    className={`dash-input${fieldErrors.customerName ? ' checkout-field-invalid is-invalid' : ''}`}
                    aria-invalid={Boolean(fieldErrors.customerName)}
                    aria-describedby={fieldErrors.customerName ? 'hb-name-err' : undefined}
                    required
                    value={customerName}
                    onChange={(e) => {
                      nameTouchedRef.current = true;
                      setCustomerName(e.target.value);
                      clearFieldError('customerName');
                    }}
                  />
                  {fieldErrors.customerName && (
                    <span id="hb-name-err" role="alert" className="sn-field-error">{fieldErrors.customerName}</span>
                  )}
                </div>
                <div className="dash-field">
                  <label htmlFor="hb-phone" className="dash-field__label">Phone number</label>
                  <input
                    id="hb-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    className={`dash-input${fieldErrors.customerPhone ? ' checkout-field-invalid is-invalid' : ''}`}
                    aria-invalid={Boolean(fieldErrors.customerPhone)}
                    aria-describedby={fieldErrors.customerPhone ? 'hb-phone-err' : undefined}
                    placeholder="10-digit mobile number"
                    required
                    value={customerPhone}
                    onChange={(e) => {
                      phoneTouchedRef.current = true;
                      setCustomerPhone(clampPhoneDigits(e.target.value));
                      clearFieldError('customerPhone');
                    }}
                    onPaste={(e) => {
                      e.preventDefault();
                      phoneTouchedRef.current = true;
                      setCustomerPhone(clampPhoneDigits(e.clipboardData.getData('text')));
                      clearFieldError('customerPhone');
                    }}
                  />
                  {fieldErrors.customerPhone && (
                    <span id="hb-phone-err" role="alert" className="sn-field-error">{fieldErrors.customerPhone}</span>
                  )}
                </div>
              </div>

              </MobileCheckoutSheet>

              <MobileCheckoutSheet
                open={addressEditorOpen}
                desktopDialog
                title="Edit service address"
                onClose={() => setAddressEditorOpen(false)}
                footer={<Button type="button" variant="primary" onClick={() => setAddressEditorOpen(false)}>Done</Button>}
              >
              <CheckoutAddressPicker
                options={addressOptionsData.allOptions}
                selectedKey={selectedAddrKey}
                onSelect={handleSelectAddressOption}
              />

              {addressOptionsData.allOptions.length === 0 && (
                <p className="sn-field-hint" style={{ marginBottom: 'var(--space-3)' }}>
                  No saved address found on your profile yet.{' '}
                  <Link to="/account/addresses" className="checkout-address-manage">
                    Add address in profile
                  </Link>
                </p>
              )}

              <div className="checkout-map-section">
                <div className="checkout-map-head">
                  <span className="dash-field__label" style={{ margin: 0 }}>Selected location on map</span>
                </div>
                <div className="checkout-map-frame">
                  <MapPicker
                    lat={lat}
                    lng={lng}
                    addressQuery={addressQuery}
                    onChange={handleMapPick}
                    onGeocode={handleMapGeocode}
                  />
                </div>
              </div>
              </MobileCheckoutSheet>

              {!addressEditorOpen && (lat == null || lng == null) && (
                <div hidden aria-hidden="true">
                  <MapPicker lat={lat} lng={lng} addressQuery={addressQuery} onChange={handleMapPick} onGeocode={handleMapGeocode} />
                </div>
              )}


            </section>
            <div className="dash-field pm-hourly-payment-desktop" style={{ marginTop: 'var(--space-3)', maxWidth: 280 }}>
              <label htmlFor="hb-pay-desktop" className="dash-field__label">Payment method</label>
              <Dropdown
                id="hb-pay-desktop"
                value={paymentMethod}
                onChange={(val) => setPaymentMethod(val)}
                options={[
                  { value: 'cash_on_delivery', label: 'Pay after service (Cash)' },
                  { value: 'online', label: 'Online payment' },
                ]}
              />
            </div>
          </div>

          <aside className="pm-profile-rail" aria-label="Booking summary">
            <h2 className="dash-section-title">Booking summary</h2>
            {hourlySnapshot && (
              <div className="pm-hourly-summary-mobile">
                <SelectedServicesSummaryCard snapshot={hourlySnapshot} onViewAll={() => setSummarySheetOpen(true)} />
              </div>
            )}
            <MobileCheckoutSheet
              open={summarySheetOpen && Boolean(hourlySnapshot)}
              title="Booking summary"
              subtitle={provider.name + ' - ' + hourlyDuration}
              onClose={() => setSummarySheetOpen(false)}
            >
              {hourlySnapshot && (
                <div className="pfind-services-sheet">
                  <SelectedServiceCard
                    readOnly
                    item={{
                      category: hourlyCategory,
                      leafName: selectedOffering.leafName || selectedOffering.title,
                      serviceTitle: selectedOffering.title,
                      ...buildItemImagePayload(selectedOffering),
                      unitPrice: selectedOffering.hourlyRate,
                      quantity: 1,
                      lineTotal: previewQuote.subtotal,
                      currency: hourlySnapshot.currency,
                      isAvailable: true,
                    }}
                    durationLabel={hourlyDuration}
                    pricingBasis="/hr"
                  />
                  <BillingBreakdown
                    subtotal={previewQuote.subtotal}
                    feeBreakdown={previewQuote.feeBreakdown}
                    emptyFeeLabel={previewQuote.tax === null ? 'Charges' : ''}
                    emptyFeeValue={quoteLoading ? 'Calculating.' : '-'}
                    total={previewQuote.total}
                    totalLabel={hourlySnapshot.totalLabel}
                    currency={hourlySnapshot.currency}
                    className="pfind-services-sheet__bill"
                  />
                </div>
              )}
            </MobileCheckoutSheet>
            {previewQuote && selectedOffering && (
              <dl className="pm-summary-dl pm-hourly-summary-desktop">
                <div>
                  <dt>Provider</dt>
                  <dd style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{provider.name}</dd>
                </div>
                <div>
                  <dt>Rate</dt>
                  <dd>{formatMoney(selectedOffering.hourlyRate, 'INR')}/hr</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{durationMinutes / 60} hr</dd>
                </div>
                <div>
                  <dt>Service subtotal</dt>
                  <dd>{formatMoney(previewQuote.subtotal, 'INR')}</dd>
                </div>
                {previewQuote.feeBreakdown.length > 0 ? (
                  previewQuote.feeBreakdown.map((f, idx) => (
                    <div key={f.ruleKey || idx}>
                      <dt>
                        {formatCustomerFeeLabel(f.label, { taxInclusion: f.taxInclusion })}
                      </dt>
                      <dd>{formatMoney(Number(f.amountPaise || 0) / 100, 'INR')}</dd>
                    </div>
                  ))
                ) : (
                  <div>
                    <dt>Platform Fee &amp; Tax</dt>
                    <dd>
                      {previewQuote.tax !== null
                        ? formatMoney(previewQuote.tax, 'INR')
                        : quoteLoading
                        ? 'Calculating…'
                        : '—'}
                    </dd>
                  </div>
                )}
                <div className="is-total">
                  <dt>Total payable</dt>
                  <dd>{formatMoney(previewQuote.total, 'INR')}</dd>
                </div>
              </dl>
            )}
            <div className="dash-field pm-hourly-payment-mobile" style={{ marginTop: 'var(--space-3)', maxWidth: 280 }}>
              <label htmlFor="hb-pay" className="dash-field__label">Payment method</label>
              <Dropdown
                id="hb-pay"
                value={paymentMethod}
                onChange={(val) => setPaymentMethod(val)}
                options={[
                  { value: 'cash_on_delivery', label: 'Pay after service (Cash)' },
                  { value: 'online', label: 'Online payment' },
                ]}
              />
            </div>
            {quoteError && (
              <div className="sn-cart-error" role="alert" style={{ marginTop: 8 }}>
                <span>{quoteError}</span>
              </div>
            )}
            <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
              Sent only to {provider.name}. Exact total is verified on the server before saving.
            </p>
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={submitting || quoteLoading}
              disabled={
                hasActiveBooking ||
                !selectedOffering ||
                !selectedSlot ||
                quoteLoading ||
                Boolean(quoteError) ||
                !serverQuote
              }
            >
              {hasActiveBooking ? 'Active booking in progress' : 'Send booking request'}
            </Button>
          </aside>
        </form>
      </div>
    </div>
  );
};

export default ProviderBookingPage;
