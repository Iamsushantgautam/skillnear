import { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../utils/api';
import { prepareProfilePhoto } from '../utils/profilePhoto';
import useAuthStore from '../store/useAuthStore';
import { clampPhoneDigits } from '../utils/validationRules';

/**
 * Single authoritative profile editing hook shared across Customer Account
 * (`/account/profile`) and Provider Account (`/provider-app/account/profile`).
 */
export default function useProfileEditor(userProp = null) {
  const storeUser = useAuthStore((s) => s.user);
  const updateUserInfo = useAuthStore((s) => s.updateUserInfo);
  const user = userProp || storeUser;

  const [profileAvatar, setProfileAvatar] = useState(
    user?.avatar || user?.profileImage || ''
  );
  const [profileName, setProfileName] = useState(user?.fullName || user?.name || '');
  const [profilePhone, setProfilePhone] = useState(() => clampPhoneDigits(user?.phone || ''));
  const [profileUsername, setProfileUsername] = useState(user?.username || '');
  const [providerTitle, setProviderTitle] = useState(
    user?.providerDetails?.title || user?.title || ''
  );
  const [providerAbout, setProviderAbout] = useState(
    user?.providerDetails?.about || user?.about || ''
  );
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Sync draft inputs when authoritative user profile updates from backend
  useEffect(() => {
    if (!user) return;
    setProfileAvatar(user.avatar || user.profileImage || '');
    setProfileName(user.fullName || user.name || '');
    setProfilePhone(clampPhoneDigits(user.phone || ''));
    setProfileUsername(user.username || '');
    setProviderTitle(user.providerDetails?.title || user.title || '');
    setProviderAbout(user.providerDetails?.about || user.about || '');
  }, [
    user?._id,
    user?.avatar,
    user?.profileImage,
    user?.fullName,
    user?.name,
    user?.phone,
    user?.username,
    user?.providerDetails?.title,
    user?.providerDetails?.about,
  ]);

  const handleAvatarUpload = useCallback(
    async (e) => {
      const file = e?.target?.files?.[0];
      if (!file || !user?.token) return;
      const previousAvatar = profileAvatar;
      setUploadingAvatar(true);
      try {
        const formData = new FormData();
        formData.append('file', await prepareProfilePhoto(file));
        const { data } = await api.post('/api/upload?purpose=profile', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        if (!data?.url) {
          throw new Error('Upload response did not include an image URL.');
        }
        setProfileAvatar(data.url);
        const { data: saved } = await api.put('/api/users/profile', {
          avatar: data.url,
        });
        updateUserInfo({
          ...user,
          ...saved,
          avatar: saved?.avatar || data.url,
          token: user.token,
        });
        toast.success('Profile photo updated.');
      } catch (err) {
        setProfileAvatar(previousAvatar);
        toast.error(err?.response?.data?.message || err?.message || 'Could not update profile photo.');
      } finally {
        setUploadingAvatar(false);
        if (e?.target) e.target.value = '';
      }
    },
    [user, profileAvatar, updateUserInfo]
  );

  const handleSaveProfile = useCallback(async (overrides = null) => {
    if (!user?.token) return false;
    const patch =
      overrides && typeof overrides === 'object' && !('nativeEvent' in overrides)
        ? overrides
        : {};
    const nextName = patch.name !== undefined ? patch.name : profileName;
    const nextPhone = patch.phone !== undefined ? patch.phone : profilePhone;
    const nextUsername = patch.username !== undefined ? patch.username : profileUsername;
    const nextTitle = patch.providerTitle !== undefined ? patch.providerTitle : providerTitle;
    const nextAbout = patch.providerAbout !== undefined ? patch.providerAbout : providerAbout;

    const cleanPhone = clampPhoneDigits(nextPhone);
    if (cleanPhone && cleanPhone.length !== 10) {
      toast.error('Please enter a valid 10-digit phone number');
      return false;
    }

    setSavingProfile(true);
    try {
      const cleanUsername = String(nextUsername || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_');
      const payload = {
        name: String(nextName || '').trim(),
        phone: cleanPhone,
        avatar: profileAvatar,
        username: cleanUsername,
      };
      if (user.role === 'provider' && user.providerDetails?.isApproved) {
        payload.providerDetails = {
          title: String(nextTitle || '').trim(),
          about: String(nextAbout || '').trim(),
        };
      }

      const { data } = await api.put('/api/users/profile', payload);
      if (patch.name !== undefined) setProfileName(data?.name ?? payload.name);
      if (patch.phone !== undefined) setProfilePhone(clampPhoneDigits(data?.phone ?? cleanPhone));
      if (patch.username !== undefined) setProfileUsername(data?.username ?? cleanUsername);
      if (data?.providerDetails) {
        setProviderTitle(data.providerDetails.title ?? nextTitle);
        setProviderAbout(data.providerDetails.about ?? nextAbout);
      }
      updateUserInfo({
        ...user,
        ...data,
        token: user.token,
      });
      toast.success('Profile updated successfully!');
      return true;
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to save profile');
      return false;
    } finally {
      setSavingProfile(false);
    }
  }, [
    user,
    profileName,
    profilePhone,
    profileAvatar,
    profileUsername,
    providerTitle,
    providerAbout,
    updateUserInfo,
  ]);

  return {
    user,
    profileAvatar,
    profileName,
    setProfileName,
    profilePhone,
    setProfilePhone,
    profileUsername,
    setProfileUsername,
    providerTitle,
    setProviderTitle,
    providerAbout,
    setProviderAbout,
    uploadingAvatar,
    savingProfile,
    handleAvatarUpload,
    handleSaveProfile,
  };
}
