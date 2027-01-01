import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { DEFAULT_LOCATION } from '../../config/launchCity';
import { extractUserCoords } from '../../utils/addressUtils';
import AddressFlowPicker from '../address/AddressFlowPicker';
import api from '../../utils/api';

const LocationModal = ({
  show,
  onClose,
  user,
  userLocation,
  setLocation,
  updateUserInfo,
}) => {
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!show) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, onClose]);

  if (!show) return null;

  const initialCoords =
    userLocation?.lat != null && userLocation?.lng != null
      ? { lat: userLocation.lat, lng: userLocation.lng }
      : extractUserCoords(user);

  const handleConfirmLocation = async (picked) => {
    const locData = {
      ...DEFAULT_LOCATION,
      locality: picked.locality || '',
      pincode: picked.pincode || '',
      ...(Number.isFinite(Number(picked.lat)) && Number.isFinite(Number(picked.lng))
        ? { lat: Number(picked.lat), lng: Number(picked.lng) }
        : {}),
    };

    setSaving(true);
    try {
      setLocation(locData);
      if (user?.token) {
        try {
          const { data: updateRes } = await api.put('/api/users/location', locData);
          updateUserInfo({
            ...user,
            address: updateRes.address || user.address,
            geoCoordinates: updateRes.geoCoordinates || user.geoCoordinates,
            locationHistory: updateRes.locationHistory || user.locationHistory,
          });
        } catch {
          /* keep selected location locally */
        }
      }
      toast.success(`Location set to ${locData.locality ? `${locData.locality}, ` : ''}Lucknow`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="sn-addr-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Pin your location on the map"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sn-addr-modal animate-fade-in">
        <AddressFlowPicker
          mode="location"
          user={user}
          initialCoords={initialCoords}
          initialLocation={userLocation}
          saving={saving}
          onConfirmLocation={handleConfirmLocation}
          onClose={onClose}
        />
      </div>
    </div>
  );
};

export default LocationModal;
