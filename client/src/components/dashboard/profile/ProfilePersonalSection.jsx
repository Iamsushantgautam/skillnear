import React, { useState, useCallback, useRef } from 'react';
import StatusBadge from '../shared/StatusBadge';
import Button from '../../ui/Button';
import { FieldError } from '../../ui/FormField';
import MobileCheckoutSheet from '../../booking/MobileCheckoutSheet';
import { clampPhoneDigits } from '../../../utils/validationRules';
import '../../../styles/MobileCheckout.css';

const ProfilePersonalSection = ({
  user,
  profileNameState,
  setProfileNameState,
  profileUsername,
  setProfileUsername,
  profilePhone,
  setProfilePhone,
  savingProfile = false,
  onSave = null,
}) => {
  const isVerified = Boolean(user?.isEmailVerified || user?.isVerified);
  const isApprovedProvider =
    user?.role === 'provider' && Boolean(user?.providerDetails?.isApproved);

  const [open, setOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftUsername, setDraftUsername] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [errors, setErrors] = useState({});
  const savingRef = useRef(false);

  const openEditor = () => {
    setDraftName(profileNameState || '');
    setDraftUsername(profileUsername || '');
    setDraftPhone(clampPhoneDigits(profilePhone || ''));
    setErrors({});
    setOpen(true);
  };

  const closeEditor = useCallback(() => {
    if (savingRef.current) return;
    setOpen(false);
    setErrors({});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanName = String(draftName || '').trim();
    const cleanUsername = String(draftUsername || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
    const cleanPhone = clampPhoneDigits(draftPhone);
    const nextErrors = {};

    if (!cleanName || cleanName.length < 2) {
      nextErrors.name = 'Enter your full name.';
    }
    if (cleanPhone && cleanPhone.length !== 10) {
      nextErrors.phone = 'Enter a valid 10-digit mobile number.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    if (onSave) {
      savingRef.current = true;
      try {
        const ok = await onSave({
          name: cleanName,
          username: cleanUsername,
          phone: cleanPhone,
        });
        if (ok) setOpen(false);
      } finally {
        savingRef.current = false;
      }
      return;
    }

    setProfileNameState?.(cleanName);
    setProfileUsername?.(cleanUsername);
    setProfilePhone?.(cleanPhone);
    setOpen(false);
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Personal information">
      <div className="dash-section-head" style={{ alignItems: 'center' }}>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <h3 className="dash-section-title">Personal information</h3>
        </div>
        <button type="button" className="mco-text-btn" onClick={openEditor}>
          Edit
        </button>
      </div>

      <div className="dash-form-grid" style={{ gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className="dash-section-desc" style={{ margin: 0 }}>Full name</span>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
            {profileNameState || 'Not added'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className="dash-section-desc" style={{ margin: 0 }}>Username</span>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
            {profileUsername ? `@${profileUsername}` : 'Not added'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="dash-section-desc" style={{ margin: 0 }}>Email address</span>
            <StatusBadge
              status={isVerified ? 'success' : 'neutral'}
              label={isVerified ? 'Verified' : 'Unverified'}
            />
          </div>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
            {user?.email || 'Not added'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span className="dash-section-desc" style={{ margin: 0 }}>Phone number</span>
          <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
            {profilePhone || 'Not added'}
          </span>
        </div>
      </div>

      <MobileCheckoutSheet
        open={open}
        desktopDialog
        title="Edit personal information"
        onClose={closeEditor}
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingProfile} onClick={closeEditor}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="pf-personal-form"
              variant="primary"
              size="sm"
              loading={savingProfile}
            >
              Save
            </Button>
          </>
        }
      >
        <form
          id="pf-personal-form"
          onSubmit={handleSubmit}
          className="dash-stack"
          style={{ gap: 14 }}
          noValidate
        >
          <div className="dash-field">
            <label htmlFor="pf-name" className="dash-field__label">Full name</label>
            <input
              id="pf-name"
              type="text"
              className={`dash-input${errors.name ? ' is-invalid' : ''}`}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'pf-name-err' : undefined}
              value={draftName}
              onChange={(e) => {
                setDraftName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: '' }));
              }}
              placeholder="Enter your full name"
            />
            <FieldError id="pf-name-err" error={errors.name} />
            <span className="dash-field__meta">Displayed on your profile and bookings</span>
          </div>

          <div className="dash-field">
            <label htmlFor="pf-username" className="dash-field__label">Username</label>
            <input
              id="pf-username"
              type="text"
              className="dash-input"
              value={draftUsername}
              onChange={(e) =>
                setDraftUsername(e.target.value.toLowerCase().replace(/\s+/g, '_'))
              }
              placeholder="your_username"
            />
            <span className="dash-field__meta">
              {isApprovedProvider
                ? `Used for your public URL (/u/${draftUsername || 'username'})`
                : 'Your unique account handle'}
            </span>
          </div>

          <div className="dash-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <label htmlFor="pf-email" className="dash-field__label">Email address</label>
              <StatusBadge
                status={isVerified ? 'success' : 'neutral'}
                label={isVerified ? 'Verified' : 'Unverified'}
              />
            </div>
            <input
              id="pf-email"
              type="email"
              className="dash-input"
              value={user?.email || ''}
              readOnly
            />
            <span className="dash-field__meta">Contact support to change your email</span>
          </div>

          <div className="dash-field">
            <label htmlFor="pf-phone" className="dash-field__label">Phone number</label>
            <input
              id="pf-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              pattern="[0-9]{10}"
              className={`dash-input${errors.phone ? ' is-invalid' : ''}`}
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? 'pf-phone-err' : undefined}
              value={draftPhone}
              onChange={(e) => {
                setDraftPhone(clampPhoneDigits(e.target.value));
                if (errors.phone) setErrors((prev) => ({ ...prev, phone: '' }));
              }}
              onPaste={(e) => {
                e.preventDefault();
                setDraftPhone(clampPhoneDigits(e.clipboardData.getData('text')));
                if (errors.phone) setErrors((prev) => ({ ...prev, phone: '' }));
              }}
              placeholder="10-digit mobile number"
            />
            <FieldError id="pf-phone-err" error={errors.phone} />
            <span className="dash-field__meta">Shared only for active booking coordination</span>
          </div>
        </form>
      </MobileCheckoutSheet>
    </section>
  );
};

export default ProfilePersonalSection;
