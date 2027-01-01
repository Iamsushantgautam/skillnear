import React, { useState, useCallback, useRef } from 'react';
import StatusBadge from '../shared/StatusBadge';
import Button from '../../ui/Button';
import MobileCheckoutSheet from '../../booking/MobileCheckoutSheet';
import '../../../styles/MobileCheckout.css';

const ProfileProfessionalSection = ({
  isProvider = false,
  providerTitle,
  setProviderTitle,
  providerAbout,
  setProviderAbout,
  savingProfile = false,
  onSave = null,
}) => {
  const [open, setOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAbout, setDraftAbout] = useState('');
  const savingRef = useRef(false);

  const openEditor = () => {
    setDraftTitle(providerTitle || '');
    setDraftAbout(providerAbout || '');
    setOpen(true);
  };

  const closeEditor = useCallback(() => {
    if (savingRef.current) return;
    setOpen(false);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanTitle = String(draftTitle || '').trim();
    const cleanAbout = String(draftAbout || '').trim();
    if (onSave) {
      savingRef.current = true;
      try {
        const ok = await onSave({
          providerTitle: cleanTitle,
          providerAbout: cleanAbout,
        });
        if (ok) setOpen(false);
      } finally {
        savingRef.current = false;
      }
      return;
    }
    setProviderTitle?.(cleanTitle);
    setProviderAbout?.(cleanAbout);
    setOpen(false);
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Public profile details">
      <div className="dash-section-head" style={{ alignItems: 'center' }}>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <h3 className="dash-section-title">Public bio</h3>
        </div>
        {isProvider ? (
          <button type="button" className="mco-text-btn" onClick={openEditor}>
            Edit
          </button>
        ) : (
          <StatusBadge status="neutral" label="Unavailable" />
        )}
      </div>

      {isProvider && (
        <div className="dash-form-grid" style={{ gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span className="dash-section-desc" style={{ margin: 0 }}>Headline</span>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
              {providerTitle || 'Not added'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <span className="dash-section-desc" style={{ margin: 0 }}>About</span>
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
              {providerAbout || 'Not added'}
            </span>
          </div>
        </div>
      )}

      <MobileCheckoutSheet
        open={open}
        desktopDialog
        title="Edit public bio"
        onClose={closeEditor}
        footer={
          <>
            <Button variant="outline" size="sm" disabled={savingProfile} onClick={closeEditor}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="pf-bio-form"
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
          id="pf-bio-form"
          onSubmit={handleSubmit}
          className="dash-stack"
          style={{ gap: 14 }}
          noValidate
        >
          <div className="dash-field">
            <label htmlFor="pf-headline" className="dash-field__label">Headline</label>
            <input
              id="pf-headline"
              type="text"
              className="dash-input"
              maxLength={25}
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="e.g. Home Service Technician"
            />
            <div className="dash-field__meta">
              <span>Appears directly below your name</span>
              <span>{draftTitle?.length || 0} / 25</span>
            </div>
          </div>

          <div className="dash-field">
            <label htmlFor="pf-about" className="dash-field__label">About</label>
            <textarea
              id="pf-about"
              rows="3"
              className="dash-textarea"
              maxLength={50}
              value={draftAbout}
              onChange={(e) => setDraftAbout(e.target.value)}
              placeholder="Short introduction (up to 50 characters)"
            />
            <div className="dash-field__meta">
              <span>Brief summary shown to customers</span>
              <span>{draftAbout?.length || 0} / 50</span>
            </div>
          </div>
        </form>
      </MobileCheckoutSheet>
    </section>
  );
};

export default ProfileProfessionalSection;
