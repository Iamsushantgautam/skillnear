import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import api from '../utils/api';
import Button from '../components/Button';
import BrandLogo from '../components/BrandLogo';
import { ErrorBanner, NoticeBanner } from '../components/Feedback';
import {
  FieldError,
  clearFieldError,
  extractApiFieldErrors,
  focusFirstInvalidField,
} from '../components/FormField';

const FP_ADMIN_IDS = { email: 'reset-email', otp: 'reset-otp', newPassword: 'reset-password' };

const ForgotPassword = () => {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [message, setMessage] = useState(null);

  const navigate = useNavigate();

  const handleSendOtp = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      const next = { email: 'Email address is required.' };
      setFieldErrors(next);
      setError(null);
      focusFirstInvalidField(next, FP_ADMIN_IDS);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      const next = { email: 'Enter a valid email address.' };
      setFieldErrors(next);
      setError(null);
      focusFirstInvalidField(next, FP_ADMIN_IDS);
      return;
    }
    setLoading(true);
    setError(null);
    setFieldErrors({});
    setMessage(null);
    try {
      const { data } = await api.post('/api/auth/forgot-password', { email: cleanEmail });
      setMessage(data.message || 'Verification code sent.');
      setStep(2);
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not send verification code.',
        messageMatchers: [{ field: 'email', pattern: /email|account|user/i }],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError || null);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, FP_ADMIN_IDS);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    const next = {};
    if (!/^\d{6}$/.test(otp.trim())) next.otp = 'Enter the 6-digit verification code.';
    if (newPassword.length < 12) next.newPassword = 'Password must be at least 12 characters.';
    if (Object.keys(next).length > 0) {
      setFieldErrors(next);
      setError(null);
      focusFirstInvalidField(next, FP_ADMIN_IDS);
      return;
    }
    setLoading(true);
    setError(null);
    setFieldErrors({});
    setMessage(null);
    try {
      const { data } = await api.post('/api/auth/reset-password', {
        email: email.trim(),
        otp: otp.trim(),
        newPassword,
      });
      setMessage(data.message || 'Password updated. Redirecting to sign in…');
      setTimeout(() => {
        navigate('/login');
      }, 2500);
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not reset password.',
        messageMatchers: [
          { field: 'otp', pattern: /otp|code|expired/i },
          { field: 'newPassword', pattern: /password/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError || null);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, FP_ADMIN_IDS);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="reset-heading">
        <div className="auth-brand">
          <div className="auth-brand__row">
            <BrandLogo size={36} className="auth-brand__logo" />
            <h1 id="reset-heading">Reset password</h1>
          </div>
          <p className="page-description">
            {step === 1
              ? 'Enter your administrator email to receive a 6-digit code.'
              : 'Enter the code sent to your email and choose a new password.'}
          </p>
        </div>

        {error && <ErrorBanner message={error} />}
        {message && <NoticeBanner message={message} tone="success" />}

        {step === 1 ? (
          <form onSubmit={handleSendOtp} className="auth-form" noValidate>
            <div className="form-field">
              <label htmlFor="reset-email" className="form-label">Email address</label>
              <input
                id="reset-email"
                name="email"
                type="email"
                autoComplete="email"
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'reset-email-err' : undefined}
                className={`input-field${fieldErrors.email ? ' is-invalid' : ''}`}
                placeholder="admin@skillnear.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'email'));
                }}
                required
              />
              <FieldError id="reset-email-err" error={fieldErrors.email} />
            </div>

            <Button type="submit" variant="primary" fullWidth loading={loading}>
              {loading ? 'Sending code…' : 'Send code'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="auth-form" noValidate>
            <div className="form-field">
              <label htmlFor="reset-otp" className="form-label">6-digit code</label>
              <input
                id="reset-otp"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                aria-invalid={Boolean(fieldErrors.otp)}
                aria-describedby={fieldErrors.otp ? 'reset-otp-err' : undefined}
                className={`input-field mono${fieldErrors.otp ? ' is-invalid' : ''}`}
                placeholder="000000"
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setFieldErrors((prev) => clearFieldError(prev, 'otp'));
                }}
                required
              />
              <FieldError id="reset-otp-err" error={fieldErrors.otp} />
            </div>

            <div className="form-field">
              <label htmlFor="reset-password" className="form-label">New password</label>
              <input
                id="reset-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                aria-invalid={Boolean(fieldErrors.newPassword)}
                aria-describedby={fieldErrors.newPassword ? 'reset-password-err' : undefined}
                className={`input-field${fieldErrors.newPassword ? ' is-invalid' : ''}`}
                placeholder="Enter new password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'newPassword'));
                }}
                required
              />
              <FieldError id="reset-password-err" error={fieldErrors.newPassword} />
            </div>

            <Button type="submit" variant="primary" fullWidth loading={loading}>
              {loading ? 'Updating…' : 'Update password'}
            </Button>
          </form>
        )}

        <div>
          <Link to="/login" className="auth-footer-link">
            Back to sign in
          </Link>
        </div>
      </section>
    </main>
  );
};

export default ForgotPassword;
