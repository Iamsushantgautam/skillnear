import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { clampPhoneDigits } from '../utils/phone';
import { confirmAction, showToast } from '../components/DialogProvider';
import { formatDateTime, formatBookingDate, formatDateOnly } from '../utils/istTime';
import { resolveItemLeafName } from '../../../utils/itemName';
import {
  ArrowLeft,
  Mail,
  Phone,
  Star,
  Map,
  Calendar,
  ExternalLink,
  CheckCircle,
  XCircle,
  Edit,
  Trash2,
  Images,
  CreditCard,
} from 'lucide-react';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Avatar from '../components/Avatar';
import StatusBadge, { getBookingStatusBadge } from '../components/StatusBadge';
import Modal from '../components/Modal';
import ProviderServicesEditor from '../components/ProviderServicesEditor';
import ProviderProfessionsEditor from '../components/ProviderProfessionsEditor';
import { LoadingState, EmptyState, ErrorBanner } from '../components/Feedback';

const UserDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', email: '', phone: '', role: 'customer' });

  const fetchDetails = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data: resData } = await api.get(`/api/admin/users/${id}/full-details`);
      setData(resData);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load user details.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) fetchDetails();
  }, [id, fetchDetails]);

  const handleApproveProvider = async () => {
    setActionLoading('approve');
    setActionError(null);
    try {
      await api.put(`/api/users/${id}/provider-status`, { isApproved: true });
      await fetchDetails();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not approve provider.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectProvider = async () => {
    await confirmAction({
      title: 'Reject provider application',
      message: 'This applicant will remain a customer and will not have access to provider tools.',
      targetLabel: data?.user?.name || id,
      tone: 'danger',
      confirmLabel: 'Reject provider',
      onConfirm: async () => {
        setActionLoading('reject');
        setActionError(null);
        try {
          await api.put(`/api/users/${id}/provider-status`, { isApproved: false });
          await fetchDetails();
          showToast({ message: 'Provider application rejected.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleDeleteUser = async () => {
    await confirmAction({
      title: 'Delete user permanently',
      message: 'Remove this user account from SkillNear?',
      targetLabel: data?.user?.name || id,
      consequences: 'This action cannot be undone. Verify no active bookings or payout obligations remain.',
      tone: 'danger',
      confirmLabel: 'Delete user',
      onConfirm: async () => {
        setActionError(null);
        await api.delete(`/api/users/${id}`);
        showToast({ message: 'User account deleted.', tone: 'success' });
        navigate('/users');
      },
    });
  };

  const openEditModal = () => {
    const u = data?.user;
    if (!u) return;
    setEditForm({
      name: u.name || '',
      email: u.email || '',
      phone: clampPhoneDigits(u.phone || ''),
      role: u.role || 'customer',
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setActionError(null);
    const cleanPhone = clampPhoneDigits(editForm.phone);
    if (editForm.phone && cleanPhone.length !== 10) {
      setActionError('Phone number must be exactly 10 digits.');
      setSaving(false);
      return;
    }
    try {
      await api.put(`/api/users/${id}`, { ...editForm, phone: cleanPhone });
      setEditOpen(false);
      await fetchDetails();
    } catch (err) {
      setActionError(formatAdminApiError(err, 'Could not update profile.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingState label="Loading user record…" />;
  if (error) {
    return (
      <div className="page-stack">
        <ErrorBanner message={error} onRetry={fetchDetails} />
        <div>
          <Button variant="secondary" onClick={() => navigate('/users')} icon={<ArrowLeft size={16} strokeWidth={1.5} />}>
            Back to users
          </Button>
        </div>
      </div>
    );
  }
  if (!data) return null;

  const {
    user,
    gigs = [],
    selectedCatalogServices = [],
    selectedOfferings = [],
    categoryConsultations = [],
    professionInfo = null,
    serviceLocations: apiServiceLocations = [],
    applicationSummary = null,
    bookings = [],
    reviews = [],
  } = data;
  const listedServices =
    gigs.length > 0
      ? gigs
      : selectedOfferings.length > 0
        ? selectedOfferings.map((off, idx) => ({
            _id: off._id || `sel-${idx}`,
            source: 'application',
            title:
              [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
              off.serviceGroupTitle ||
              'Service',
            serviceGroupTitle: off.serviceGroupTitle || '',
            category: off.categoryName || '',
            price:
              Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0) / 100 ||
              Number(off.hourlyRateInPaise || 0) / 100,
            isHourly: off.bookingMode === 'HOURLY_PROVIDER',
            isApproved: Boolean(user.providerDetails?.isApproved) || off.qualificationStatus === 'verified',
            isActive: true,
            supportedLocations: [],
          }))
        : selectedCatalogServices;
  const selectedOptions = Array.isArray(user.providerDetails?.selectedOptions)
    ? user.providerDetails.selectedOptions
    : [];
  const showSelectedSection =
    user.role === 'provider' ||
    selectedOfferings.length > 0 ||
    categoryConsultations.length > 0 ||
    selectedOptions.length > 0;
  const formatBookingServiceTitle = (b) => {
    const items = Array.isArray(b?.items) ? b.items : [];
    if (items.length > 0) {
      const primary = resolveItemLeafName(items[0], b?.service?.title || 'Service');
      return items.length > 1 ? `${primary} +${items.length - 1} more` : primary;
    }
    return b?.variantTitleSnapshot || b?.serviceTitleSnapshot || b?.service?.title || 'Service';
  };
  const isValidCoord = (la, ln) =>
    la !== null &&
    la !== undefined &&
    ln !== null &&
    ln !== undefined &&
    Number.isFinite(Number(la)) &&
    Number.isFinite(Number(ln)) &&
    (Math.abs(Number(la)) > 0.0001 || Math.abs(Number(ln)) > 0.0001);

  const savedAddresses = Array.isArray(user.addresses) ? user.addresses : [];
  const addressHistory = Array.isArray(user.addressHistory) ? user.addressHistory : [];
  const locationHistory = Array.isArray(user.locationHistory) ? user.locationHistory : [];
  const serviceLocations =
    Array.isArray(apiServiceLocations) && apiServiceLocations.length > 0
      ? apiServiceLocations
      : Array.isArray(user.providerDetails?.serviceLocations)
        ? user.providerDetails.serviceLocations
        : [];

  let resolvedLat = null;
  let resolvedLon = null;
  const geo = user.geoCoordinates?.coordinates;
  if (Array.isArray(geo) && geo.length === 2 && isValidCoord(geo[1], geo[0])) {
    resolvedLat = Number(geo[1]);
    resolvedLon = Number(geo[0]);
  }
  if (resolvedLat === null) {
    for (let i = savedAddresses.length - 1; i >= 0; i -= 1) {
      if (isValidCoord(savedAddresses[i]?.lat, savedAddresses[i]?.lng)) {
        resolvedLat = Number(savedAddresses[i].lat);
        resolvedLon = Number(savedAddresses[i].lng);
        break;
      }
    }
  }
  if (resolvedLat === null) {
    for (let i = locationHistory.length - 1; i >= 0; i -= 1) {
      if (isValidCoord(locationHistory[i]?.latitude, locationHistory[i]?.longitude)) {
        resolvedLat = Number(locationHistory[i].latitude);
        resolvedLon = Number(locationHistory[i].longitude);
        break;
      }
    }
  }
  if (resolvedLat === null) {
    const loc = serviceLocations.find((sl) =>
      isValidCoord(sl?.coordinates?.coordinates?.[1], sl?.coordinates?.coordinates?.[0])
    );
    if (loc) {
      resolvedLat = Number(loc.coordinates.coordinates[1]);
      resolvedLon = Number(loc.coordinates.coordinates[0]);
    }
  }

  const hasCoords = resolvedLat !== null && resolvedLon !== null;
  const lat = hasCoords ? resolvedLat : 0;
  const lon = hasCoords ? resolvedLon : 0;
  const primaryAddress = user.address
    ? [
        user.address.street,
        user.address.locality,
        user.address.city,
        user.address.state,
        user.address.zipCode || user.address.pincode,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const displayAddresses = savedAddresses.length > 0 ? savedAddresses : addressHistory;
  const recentLocationHistory = [...locationHistory].reverse();
  const buildGoogleMapsUrl = (la, ln, fallbackText = '') => {
    if (isValidCoord(la, ln)) {
      return `https://www.google.com/maps/search/?api=1&query=${Number(la)},${Number(ln)}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackText)}`;
  };
  const totalVolume = bookings.reduce((acc, b) => acc + (b.totalPrice || 0), 0);

  return (
    <div className="page-stack">
      <div className="toolbar">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/users')}
          icon={<ArrowLeft size={16} strokeWidth={1.5} />}
        >
          Back to users
        </Button>
        <div className="row-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/users/${id}/gallery`)}
            icon={<Images size={15} strokeWidth={1.5} />}
          >
            Gallery
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/users/${id}/transactions`)}
            icon={<CreditCard size={15} strokeWidth={1.5} />}
          >
            Payments
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={openEditModal}
            icon={<Edit size={15} strokeWidth={1.5} />}
          >
            Edit profile
          </Button>
          <Button
            variant="danger-soft"
            size="sm"
            onClick={handleDeleteUser}
            icon={<Trash2 size={15} strokeWidth={1.5} />}
          >
            Delete
          </Button>
        </div>
      </div>

      {actionError && <ErrorBanner message={actionError} />}

      <div className="details-layout">
        <div className="details-main">
          <section className="identity-band">
            <Avatar src={user.avatar} name={user.name} size={88} />
            <div className="identity-band__body">
              <div className="identity-band__title-row">
                <h1>{user.name}</h1>
                <StatusBadge status={user.role} />
                {user.isBanned && <StatusBadge status="restricted" label="Restricted" />}
              </div>
              <div className="identity-band__meta">
                <span className="identity-band__meta-item">
                  <Mail size={15} strokeWidth={1.5} aria-hidden="true" />
                  {user.email}
                </span>
                {user.phone && (
                  <span className="identity-band__meta-item">
                    <Phone size={15} strokeWidth={1.5} aria-hidden="true" />
                    {user.phone}
                  </span>
                )}
                <span className="identity-band__meta-item">
                  <Calendar size={15} strokeWidth={1.5} aria-hidden="true" />
                  Joined{' '}
                  {formatDateOnly(user.createdAt)}
                </span>
              </div>
              {user.role === 'provider' && user.providerDetails?.about && (
                <p className="bio-band">{user.providerDetails.about}</p>
              )}
            </div>
          </section>

          <section className="section-block" aria-labelledby="location-heading">
            <div className="section-heading">
              <h2 id="location-heading" className="section-heading__title">Location</h2>
              {hasCoords && (
                <a
                  href={buildGoogleMapsUrl(lat, lon, primaryAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="map-link"
                >
                  Open in Google Maps
                  <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                </a>
              )}
            </div>
            {hasCoords ? (
              <>
                <iframe
                  title="User GPS location"
                  className="map-frame"
                  loading="lazy"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${lon - 0.01}%2C${lat - 0.01}%2C${lon + 0.01}%2C${lat + 0.01}&layer=mapnik&marker=${lat}%2C${lon}`}
                />
                <div className="map-caption">
                  <span className="mono">
                    {lat.toFixed(6)}, {lon.toFixed(6)}
                  </span>
                </div>
              </>
            ) : (
              <EmptyState
                title="No coordinates recorded"
                description="This account has not shared GPS coordinates yet."
              />
            )}
          </section>

          <section className="section-block" aria-labelledby="addresses-heading">
            <div className="section-heading">
              <h2 id="addresses-heading" className="section-heading__title">Saved addresses</h2>
            </div>
            {primaryAddress && (
              <dl className="detail-dl" style={{ marginBottom: displayAddresses.length > 0 ? 12 : 0 }}>
                <div>
                  <dt>Primary address</dt>
                  <dd>{primaryAddress}</dd>
                </div>
                {hasCoords && (
                  <div>
                    <dt>Coordinates</dt>
                    <dd className="mono">
                      {lat.toFixed(6)}, {lon.toFixed(6)}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {displayAddresses.length === 0 ? (
              !primaryAddress && (
                <dl className="detail-dl">
                  <div>
                    <dt>Primary residence</dt>
                    <dd>No address on file</dd>
                  </div>
                </dl>
              )
            ) : (
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Label</th>
                      <th>Address</th>
                      <th>Coordinates</th>
                      <th className="is-right">Map</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayAddresses.map((addr, idx) => {
                      const text = [
                        addr?.street,
                        addr?.landmark,
                        addr?.locality,
                        addr?.city,
                        addr?.state,
                        addr?.pincode,
                      ]
                        .filter(Boolean)
                        .join(', ');
                      const addrHasCoords = isValidCoord(addr?.lat, addr?.lng);
                      const mapHref = buildGoogleMapsUrl(addr?.lat, addr?.lng, text);
                      return (
                        <tr key={addr?._id || idx}>
                          <td className="cell-primary text-strong">
                            {addr?.label || 'Saved'}
                            {addr?.isDefault && (
                              <span style={{ marginLeft: 6 }}>
                                <StatusBadge status="active" label="Default" />
                              </span>
                            )}
                          </td>
                          <td data-label="Address">
                            <div>{text || '—'}</div>
                            {addr?.receiverName && (
                              <div className="text-muted" style={{ fontSize: 12 }}>
                                {[addr.receiverName, addr.receiverPhone].filter(Boolean).join(' · ')}
                              </div>
                            )}
                            {addr?.instructions && (
                              <div className="text-muted" style={{ fontSize: 12 }}>
                                {addr.instructions}
                              </div>
                            )}
                          </td>
                          <td data-label="Coordinates" className="mono text-muted">
                            {addrHasCoords
                              ? `${Number(addr.lat).toFixed(6)}, ${Number(addr.lng).toFixed(6)}`
                              : '—'}
                          </td>
                          <td data-label="Map" className="is-right">
                            <a
                              href={mapHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="map-link"
                              aria-label={`Open ${addr?.label || 'address'} in Google Maps`}
                            >
                              <Map size={14} strokeWidth={1.5} aria-hidden="true" />
                              Map
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="section-block" aria-labelledby="gps-history-heading">
            <div className="section-heading">
              <h2 id="gps-history-heading" className="section-heading__title">GPS history</h2>
            </div>
            {locationHistory.length === 0 ? (
              <EmptyState
                title="No GPS pings recorded"
                description="Historical location updates will appear here."
              />
            ) : (
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Coordinates</th>
                      <th>Estimated address</th>
                      <th className="is-right">Map</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentLocationHistory.map((loc, idx) => {
                      const validPing = isValidCoord(loc?.latitude, loc?.longitude);
                      return (
                        <tr key={loc?._id || idx}>
                          <td className="cell-primary num">
                            {loc?.timestamp ? formatDateTime(loc.timestamp) : '—'}
                          </td>
                          <td data-label="Coordinates" className="mono text-muted">
                            {validPing
                              ? `${Number(loc.latitude).toFixed(6)}, ${Number(loc.longitude).toFixed(6)}`
                              : '—'}
                          </td>
                          <td data-label="Estimated address">{loc?.address || '—'}</td>
                          <td data-label="Map" className="is-right">
                            {validPing ? (
                              <a
                                href={buildGoogleMapsUrl(loc.latitude, loc.longitude, loc?.address || '')}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="map-link"
                                aria-label="Open coordinate in Google Maps"
                              >
                                <Map size={14} strokeWidth={1.5} aria-hidden="true" />
                                Map
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {user.role === 'provider' && (
            <ProviderProfessionsEditor
              userId={id}
              initialInfo={professionInfo}
              onSaved={fetchDetails}
            />
          )}

          {showSelectedSection && (
            <ProviderServicesEditor
              userId={id}
              initialOfferings={selectedOfferings}
              initialConsultations={categoryConsultations}
              serviceLocations={serviceLocations}
              applicationStatus={applicationSummary?.status || ''}
              onSaved={fetchDetails}
            />
          )}

          {user.role === 'provider' && (
            <section className="section-block" aria-labelledby="gigs-heading">
              <div className="section-heading">
                <h2 id="gigs-heading" className="section-heading__title">Listed services</h2>
                <span className="section-heading__meta">{listedServices.length} total</span>
              </div>
              {listedServices.length === 0 ? (
                <EmptyState
                  title="No services listed"
                  description="This provider has not created any services yet."
                />
              ) : (
                <div className="gig-list">
                  {listedServices.map((gig) => {
                    const priceValue = Number(gig.price ?? gig.plans?.[0]?.price ?? 0);
                    const priceLabel =
                      priceValue > 0
                        ? `₹${priceValue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${gig.isHourly ? '/hr' : ''}`
                        : gig.source === 'offering'
                          ? 'Rate not set'
                          : 'Catalog service';
                    const locations = Array.isArray(gig.supportedLocations)
                      ? gig.supportedLocations.filter(Boolean)
                      : [];
                    return (
                      <article key={gig._id} className="gig-row">
                        <div className="gig-row__top">
                          {gig.images?.[0] ? (
                            <img src={gig.images[0]} alt={gig.title} width="108" height="84" className="thumb thumb--gig" />
                          ) : (
                            <Avatar name={gig.title} size={64} />
                          )}
                          <div className="gig-row__body">
                            <div className="gig-row__head">
                              <h3>{gig.title}</h3>
                              <div className="row-actions">
                                <StatusBadge status={gig.isApproved ? 'approved' : 'pending'} />
                                <StatusBadge status={gig.isActive ? 'active' : 'hidden'} label={gig.isActive ? 'Active' : 'Hidden'} />
                              </div>
                            </div>
                            <div className="review-row__meta">
                              <span>
                                {[gig.category, gig.serviceGroupTitle && gig.serviceGroupTitle !== gig.title ? gig.serviceGroupTitle : '']
                                  .filter(Boolean)
                                  .join(' · ') || 'Uncategorized'}
                              </span>
                              <span className="num">{priceLabel}</span>
                            </div>
                            {gig.description && (
                              <p className="text-muted">
                                {gig.description.slice(0, 160)}
                                {gig.description.length > 160 ? '…' : ''}
                              </p>
                            )}
                            {locations.length > 0 && (
                              <p className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                                Areas: {locations.join(', ')}
                              </p>
                            )}
                          </div>
                        </div>
                        {gig.images && gig.images.length > 1 && (
                          <div className="portfolio-strip">
                            {gig.images.map((img, idx) => (
                              <img
                                key={idx}
                                src={img}
                                alt={`${gig.title} ${idx + 1}`}
                                width="88"
                                height="68"
                                onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
                              />
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <section className="section-block" aria-labelledby="bookings-heading">
            <div className="section-heading">
              <h2 id="bookings-heading" className="section-heading__title">Booking history</h2>
              <span className="section-heading__meta">{bookings.length} total</span>
            </div>
            {bookings.length === 0 ? (
              <EmptyState
                title="No booking history"
                description="Bookings connected to this account will appear here."
              />
            ) : (
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>{user.role === 'provider' ? 'Customer' : 'Provider'}</th>
                      <th>Date</th>
                      <th>Amount</th>
                      <th className="is-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b._id}>
                        <td className="cell-primary text-strong">
                          <div>{formatBookingServiceTitle(b)}</div>
                          {b.serviceOrderId && (
                            <div className="text-muted mono" style={{ fontSize: 12, fontWeight: 400 }}>
                              #{b.serviceOrderId}
                            </div>
                          )}
                        </td>
                        <td data-label={user.role === 'provider' ? 'Customer' : 'Provider'}>
                          {user.role === 'provider'
                            ? b.user?.name || b.customerName || '—'
                            : b.provider?.name || '—'}
                        </td>
                        <td data-label="Date" className="num text-muted">
                          {b.date || b.createdAt ? formatBookingDate(b.date || b.createdAt) : '—'}
                        </td>
                        <td data-label="Amount" className="num text-strong">
                          <div>
                            ₹{(b.totalPrice || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </div>
                          {b.paymentStatus && (
                            <div className="text-muted" style={{ fontSize: 11.5, fontWeight: 400, textTransform: 'capitalize' }}>
                              {b.paymentStatus}
                            </div>
                          )}
                        </td>
                        <td data-label="Status" className="is-right">
                          <StatusBadge {...getBookingStatusBadge(b)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="details-rail" aria-label="Account summary">
          {user.role === 'provider' && !user.providerDetails?.isApproved && (
            <section className="rail-section rail-section--warning">
              <h3>Pending approval</h3>
              <p className="text-muted">
                Review profile details and services before approving provider access.
              </p>
              <Button
                variant="success"
                fullWidth
                loading={actionLoading === 'approve'}
                disabled={actionLoading === 'reject'}
                onClick={handleApproveProvider}
                icon={<CheckCircle size={16} strokeWidth={1.5} />}
              >
                Approve application
              </Button>
              <Button
                variant="danger-soft"
                fullWidth
                loading={actionLoading === 'reject'}
                disabled={actionLoading === 'approve'}
                onClick={handleRejectProvider}
                icon={<XCircle size={16} strokeWidth={1.5} />}
              >
                Reject application
              </Button>
            </section>
          )}

          <section className="rail-section">
            <h3>Summary</h3>
            <dl className="rail-stats">
              <div className="rail-stats__row">
                <dt>Services listed</dt>
                <dd>{listedServices.length}</dd>
              </div>
              <div className="rail-stats__row">
                <dt>Total bookings</dt>
                <dd>{bookings.length}</dd>
              </div>
              <div className="rail-stats__row">
                <dt>Reviews received</dt>
                <dd>
                  {reviews.filter((r) => {
                    const pid = r.provider?._id || r.provider || r.providerId?._id || r.providerId;
                    return String(pid) === String(id);
                  }).length}
                </dd>
              </div>
              <div className="rail-stats__row">
                <dt>Total value</dt>
                <dd>₹{totalVolume.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</dd>
              </div>
            </dl>
          </section>

          <section className="rail-section">
            <h3>Latest feedback</h3>
            {reviews.length === 0 ? (
              <p className="text-muted">No reviews recorded yet.</p>
            ) : (
              <div>
                {reviews.slice(0, 3).map((rev) => (
                  <div key={rev._id} className="review-note">
                    <div className="review-note__head">
                      <span>{rev.user?.name || 'User'}</span>
                      <span className="review-note__stars" aria-label={`${rev.rating} out of 5 stars`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            size={11}
                            strokeWidth={1.5}
                            fill={i < rev.rating ? 'currentColor' : 'none'}
                            aria-hidden="true"
                          />
                        ))}
                      </span>
                    </div>
                    <p className="review-note__comment">{rev.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      {editOpen && (
        <Modal title="Edit profile" onClose={() => setEditOpen(false)}>
          <form onSubmit={handleSaveEdit} className="auth-form">
            <div className="form-field">
              <label htmlFor="detail-name" className="form-label">Name</label>
              <input
                id="detail-name"
                type="text"
                className="input-field"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="detail-email" className="form-label">Email</label>
              <input
                id="detail-email"
                type="email"
                className="input-field"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="detail-phone" className="form-label">Phone</label>
              <input
                id="detail-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                placeholder="10-digit mobile number"
                className="input-field"
                value={editForm.phone}
                onChange={(e) =>
                  setEditForm({ ...editForm, phone: clampPhoneDigits(e.target.value) })
                }
                onPaste={(e) => {
                  e.preventDefault();
                  setEditForm({
                    ...editForm,
                    phone: clampPhoneDigits(e.clipboardData.getData('text')),
                  });
                }}
              />
            </div>
            <div className="form-field">
              <label htmlFor="detail-role" className="form-label">Role</label>
              <Dropdown
                id="detail-role"
                value={editForm.role}
                onChange={(val) => setEditForm({ ...editForm, role: val })}
                options={[
                  { value: 'customer', label: 'Customer' },
                  { value: 'provider', label: 'Provider' },
                  { value: 'admin', label: 'Administrator' },
                ]}
              />
            </div>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                Save changes
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default UserDetails;
