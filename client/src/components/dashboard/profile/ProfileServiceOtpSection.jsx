import React, { useEffect, useState, useCallback, useRef } from 'react';
import { KeyRound, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../utils/api';
import Button from '../../ui/Button';
import { FieldError } from '../../ui/FormField';
import MobileCheckoutSheet from '../../booking/MobileCheckoutSheet';
import { focusFirstInvalidField } from '../../../utils/formErrors';
import { LoadingBoundary, SkeletonButton, SkeletonIcon, SkeletonText } from '../../ui/Skeleton';
import '../../../styles/MobileCheckout.css';

const ProfileServiceOtpSection = ({ isProviderContext = false }) => {
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState('');

  const closeEditor = useCallback(() => {
    if (savingRef.current) return;
    setDraft(otp);
    setError('');
    setEditing(false);
  }, [otp]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .get('/api/users/service-otp', { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const code = String(res.data?.serviceStartOtp || '');
        setOtp(code);
        setDraft(code);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('Could not load your service start OTP.');
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const handleCopy = async () => {
    if (!otp) return;
    try {
      await navigator.clipboard.writeText(otp);
      toast.success('Service start OTP copied.');
    } catch {
      toast.error('Could not copy OTP.');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const clean = String(draft || '').trim();
    if (!/^\d{6}$/.test(clean)) {
      const msg = 'Enter exactly 6 numeric digits.';
      setError(msg);
      focusFirstInvalidField({ serviceStartOtp: msg }, { serviceStartOtp: 'pf-service-otp' });
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/api/users/service-otp', {
        serviceStartOtp: clean,
      });
      setOtp(data.serviceStartOtp || clean);
      setDraft(data.serviceStartOtp || clean);
      setEditing(false);
      toast.success('Service start OTP updated.');
    } catch (err) {
      setError(
        err?.response?.data?.errors?.serviceStartOtp ||
          err?.response?.data?.message ||
          'Could not update service start OTP.'
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Service start OTP">
      <div className="dash-section-head" style={{ alignItems: isProviderContext ? 'flex-start' : 'center' }}>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <h3 className="dash-section-title">Service start OTP</h3>
          {isProviderContext && (
            <p className="dash-section-desc">
              Use this PIN when you book a service as a customer. Share it with your assigned service provider only when the service is ready to begin.
            </p>
          )}
        </div>
        {!loading && (
          <button
            type="button"
            className="mco-text-btn"
            onClick={() => {
              setDraft(otp);
              setError('');
              setEditing(true);
            }}
          >
            Edit
          </button>
        )}
      </div>

      {loading ? (
        <LoadingBoundary
          loading
          label="Loading service OTP"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <SkeletonIcon loading size={16} />
            <SkeletonText loading width={92} height={20} />
          </div>
          <SkeletonButton loading width={52} height={24} />
        </LoadingBoundary>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
            <KeyRound size={16} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} aria-hidden="true" />
            <span
              style={{
                fontSize: '1.125rem',
                fontWeight: 700,
                letterSpacing: '0.2em',
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--text-primary)',
                whiteSpace: 'nowrap',
              }}
              aria-label={`Your service start OTP is ${otp}`}
            >
              {otp || '------'}
            </span>
          </div>
          {otp && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy service start OTP"
              style={{
                border: 'none',
                background: 'transparent',
                padding: '4px 2px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-primary)',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Copy size={14} aria-hidden="true" />
              <span>Copy</span>
            </button>
          )}
        </div>
      )}

      <MobileCheckoutSheet
        open={editing}
        desktopDialog
        title="Change service start OTP"
        onClose={closeEditor}
        footer={
          <>
            <Button variant="outline" size="sm" disabled={saving} onClick={closeEditor}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="pf-service-otp-form"
              variant="primary"
              size="sm"
              loading={saving}
            >
              Save OTP
            </Button>
          </>
        }
      >
        <form id="pf-service-otp-form" onSubmit={handleSave} className="dash-stack" style={{ gap: 'var(--space-3)' }} noValidate>
          <div className="dash-field">
            <label htmlFor="pf-service-otp" className="dash-field__label">
              New 6-digit OTP
            </label>
            <input
              id="pf-service-otp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'pf-service-otp-err' : undefined}
              className={`dash-input${error ? ' is-invalid' : ''}`}
              placeholder="123456"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (error) setError('');
              }}
              style={{ letterSpacing: '0.2em', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
              required
            />
            <FieldError id="pf-service-otp-err" error={error} />
          </div>
        </form>
      </MobileCheckoutSheet>
    </section>
  );
};

export default ProfileServiceOtpSection;
