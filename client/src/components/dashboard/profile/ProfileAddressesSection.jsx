import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MapPin, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../utils/api';
import useAuthStore from '../../../store/useAuthStore';
import { extractUserCoords } from '../../../utils/addressUtils';
import AddressFlowPicker from '../../address/AddressFlowPicker';
import StatusBadge from '../shared/StatusBadge';
import '../../../styles/MobileCheckout.css';

const normalizePart = (value = '') => String(value || '').trim().toLowerCase();

const findCurrentSavedIndex = (savedAddresses = [], primaryAddress = null) => {
  if (!Array.isArray(savedAddresses) || savedAddresses.length === 0) return -1;
  const defaultIdx = savedAddresses.findIndex((addr) => Boolean(addr?.isDefault));
  if (defaultIdx >= 0) return defaultIdx;

  const pStreet = normalizePart(primaryAddress?.street);
  const pPin = String(primaryAddress?.pincode || '').trim();
  if (pStreet || pPin) {
    const matchIdx = savedAddresses.findIndex((addr) => {
      const sStreet = normalizePart(addr?.street);
      const sPin = String(addr?.pincode || '').trim();
      return pStreet && sStreet === pStreet && (!pPin || !sPin || sPin === pPin);
    });
    if (matchIdx >= 0) return matchIdx;
  }
  return -1;
};

const ProfileAddressesSection = ({ user }) => {
  const { updateUserInfo, userLocation } = useAuthStore();
  const [showPicker, setShowPicker] = useState(false);
  const [editingAddress, setEditingAddress] = useState(null);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState('');
  const [openMenuId, setOpenMenuId] = useState('');
  const menuContainerRef = useRef(null);

  useEffect(() => {
    if (!showPicker) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowPicker(false);
        setEditingAddress(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPicker]);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onPointerDown = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setOpenMenuId('');
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpenMenuId('');
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  const savedAddresses = useMemo(
    () => (Array.isArray(user?.addresses) ? user.addresses : []),
    [user?.addresses]
  );
  const currentSavedIdx = useMemo(
    () => findCurrentSavedIndex(savedAddresses, user?.address),
    [savedAddresses, user?.address]
  );

  const profileAddressLine = user?.address
    ? [user.address.street, user.address.locality, user.address.city, user.address.state, user.address.pincode]
        .filter(Boolean)
        .join(', ')
    : '';
  const liveLocationLine = [
    userLocation?.locality,
    userLocation?.city,
    userLocation?.state,
    userLocation?.pincode,
  ]
    .filter(Boolean)
    .join(', ');
  const currentAddressLine = profileAddressLine || liveLocationLine || 'Lucknow, Uttar Pradesh';
  const currentAddressTitle = profileAddressLine
    ? user?.address?.label || 'Current address'
    : userLocation?.city || 'Current location';

  const initialCoords =
    userLocation?.lat != null && userLocation?.lng != null
      ? { lat: userLocation.lat, lng: userLocation.lng }
      : extractUserCoords(user);

  const closePicker = () => {
    setShowPicker(false);
    setEditingAddress(null);
  };

  const openAddPicker = () => {
    setOpenMenuId('');
    setEditingAddress(null);
    setShowPicker(true);
  };

  const openEditPicker = (addr) => {
    setOpenMenuId('');
    setEditingAddress(addr);
    setShowPicker(true);
  };

  const handleSaveAddress = async (payload) => {
    setSaving(true);
    try {
      const isEditing = Boolean(editingAddress?._id);
      const { data } = isEditing
        ? await api.put(`/api/users/addresses/${editingAddress._id}`, payload)
        : await api.post('/api/users/addresses', payload);
      updateUserInfo({
        ...user,
        addresses: data.addresses || [],
        address: data.address || user.address,
        addressHistory: data.addressHistory || user.addressHistory,
        geoCoordinates: data.geoCoordinates || user.geoCoordinates,
        locationHistory: data.locationHistory || user.locationHistory,
      });
      closePicker();
      toast.success(isEditing ? 'Address updated.' : 'Address saved.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save address.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (addressId) => {
    if (!addressId || removingId) return;
    setOpenMenuId('');
    setRemovingId(addressId);
    try {
      const { data } = await api.delete(`/api/users/addresses/${addressId}`);
      updateUserInfo({
        ...user,
        addresses: data.addresses || [],
        address: data.address || user.address,
        geoCoordinates: data.geoCoordinates || user.geoCoordinates,
      });
      toast.success('Address removed.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not remove address.');
    } finally {
      setRemovingId('');
    }
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Addresses">
      <div className="dash-section-head" style={{ alignItems: 'center' }}>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <h3 className="dash-section-title">Address</h3>
        </div>
        {savedAddresses.length < 10 && (
          <button type="button" className="mco-text-btn" onClick={openAddPicker}>
            Add address
          </button>
        )}
      </div>

      {/* Current address */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="dash-field__label">Current address</span>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 'var(--space-3)',
            padding: 'var(--space-3) var(--space-4)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-control)',
            backgroundColor: 'var(--surface-subtle)',
          }}
        >
          <MapPin
            size={16}
            style={{ color: 'var(--color-accent)', flexShrink: 0, marginTop: 3 }}
            aria-hidden="true"
          />
          <div style={{ minWidth: 0 }}>
            <div className="sn-saved-addr-title-row">
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                {currentAddressTitle}
              </span>
              <StatusBadge status="active" label="Current" />
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {currentAddressLine}
            </div>
          </div>
        </div>
      </div>

      {/* Saved addresses */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <span className="dash-field__label">Saved addresses</span>

        {savedAddresses.length > 0 && (
          <div className="sn-saved-addr-list" ref={menuContainerRef}>
            {savedAddresses.map((addr, idx) => {
              const rowKey = String(addr._id || `${addr.street}-${idx}`);
              const isCurrent = idx === currentSavedIdx;
              const menuOpen = openMenuId === rowKey;
              const line = [
                addr.street,
                addr.landmark,
                addr.locality,
                addr.city,
                addr.state,
                addr.pincode,
              ]
                .filter(Boolean)
                .join(', ');

              return (
                <div key={rowKey} className="sn-saved-addr-row">
                  <div style={{ display: 'flex', gap: 'var(--space-3)', minWidth: 0, flex: 1 }}>
                    <MapPin
                      size={16}
                      style={{
                        color: isCurrent ? 'var(--color-accent)' : 'var(--text-muted)',
                        flexShrink: 0,
                        marginTop: 3,
                      }}
                      aria-hidden="true"
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="sn-saved-addr-title-row">
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {addr.label || 'Home'}
                        </span>
                        {isCurrent && <StatusBadge status="active" label="Current" />}
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                        {line}
                      </div>
                      {addr.instructions && (
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          {addr.instructions}
                        </div>
                      )}
                    </div>
                  </div>

                  {addr._id && (
                    <div className="sn-saved-addr-menu-wrap">
                      <button
                        type="button"
                        className="sn-saved-addr-dots-btn"
                        aria-label={`Actions for ${addr.label || 'address'}`}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={() => setOpenMenuId((prev) => (prev === rowKey ? '' : rowKey))}
                      >
                        <MoreVertical size={16} aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div className="sn-saved-addr-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="sn-saved-addr-menu-item"
                            onClick={() => openEditPicker(addr)}
                          >
                            <Pencil size={14} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="sn-saved-addr-menu-item sn-saved-addr-menu-item--danger"
                            disabled={removingId === addr._id}
                            onClick={() => handleRemove(addr._id)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>{removingId === addr._id ? 'Removing…' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {savedAddresses.length === 0 && (
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
            No saved addresses yet. Add one to speed up checkout.
          </p>
        )}
      </div>

      {showPicker && (
        <div
          className="sn-addr-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={editingAddress ? 'Edit saved address' : 'Add a new address'}
          onClick={(e) => {
            if (e.target === e.currentTarget) closePicker();
          }}
        >
          <div className="sn-addr-modal animate-fade-in">
            <AddressFlowPicker
              key={editingAddress?._id || 'new'}
              mode="address"
              user={user}
              editingAddress={editingAddress}
              initialCoords={initialCoords}
              initialLocation={userLocation}
              saving={saving}
              onSaveAddress={handleSaveAddress}
              onClose={closePicker}
            />
          </div>
        </div>
      )}
    </section>
  );
};

export default ProfileAddressesSection;
