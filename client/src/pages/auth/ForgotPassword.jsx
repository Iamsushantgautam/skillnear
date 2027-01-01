import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Mail,
  Lock,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  Smartphone,
  Eye,
  EyeOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import AuthModal from '../../components/auth/AuthModal';
import { FieldError } from '../../components/ui/FormField';
import { clearFieldError, extractApiFieldErrors } from '../../utils/formErrors';
import {
  FIELD_LIMITS,
  validateOtp,
  validatePassword,
  collectErrors,
  focusFirstInvalidField,
} from '../../utils/validationRules';

const FP_FIELD_ID_MAP = {
  identifier: 'fp-identifier',
  email: 'fp-identifier',
  otp: 'fp-otp',
  newPassword: 'fp-new-password',
  confirmPassword: 'fp-confirm-password',
};

const ForgotPassword = ({ onClose }) => {
  const [step, setStep] = useState(1);
  const [identifier, setIdentifier] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [displayEmail, setDisplayEmail] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [resendTimer, setResendTimer] = useState(0);

  const navigate = useNavigate();
  const location = useLocation();
  const backgroundLocation = location.state?.backgroundLocation;

  const maskEmail = (email) => {
    if (!email || !email.includes('@')) return email || '';
    const [local, domain] = email.split('@');
    if (local.length <= 3) return `${local.slice(0, 1)}***${local.slice(-1)}@${domain}`;
    return `${local.slice(0, 3)}***${local.slice(-2)}@${domain}`;
  };

  useEffect(() => {
    if (resendTimer <= 0) return undefined;
    const timer = setInterval(() => setResendTimer((prev) => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [resendTimer]);

  const handleClose = () => {
    if (onClose) onClose();
    else navigate(backgroundLocation || '/', { replace: true });
  };

  const handleSwitchToLogin = () => {
    navigate('/login', {
      replace: true,
      state: {
        backgroundLocation: backgroundLocation || { pathname: '/' },
        from: location.state?.from,
      },
    });
  };

  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    if (!identifier.trim()) {
      const next = { identifier: 'Email or username is required.' };
      setFieldErrors(next);
      setError('');
      focusFirstInvalidField(next, FP_FIELD_ID_MAP);
      return;
    }
    setLoading(true);
    setError('');
    setFieldErrors({});

    try {
      const { data } = await api.post('/api/auth/forgot-password', { email: identifier.trim() });
      setDisplayEmail(data.email || identifier.trim());
      setStep(2);
      setResendTimer(60);
      if (!e) toast.success('New code sent to your inbox.');
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Verification failed.',
        aliasMap: { email: 'identifier' },
        messageMatchers: [{ field: 'identifier', pattern: /email|username|account|user/i }],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, FP_FIELD_ID_MAP);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    const validationErrors = collectErrors({
      otp: validateOtp(otp, FIELD_LIMITS.OTP_DIGITS),
      newPassword: validatePassword(newPassword, { enforceStrongLength: true }),
      confirmPassword: newPassword !== confirmPassword ? 'Passwords do not match.' : null,
    });
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setError('');
      focusFirstInvalidField(validationErrors, FP_FIELD_ID_MAP);
      return;
    }

    setLoading(true);
    setError('');
    setFieldErrors({});

    try {
      const { data } = await api.post('/api/auth/reset-password', {
        email: identifier.trim(),
        otp,
        newPassword,
      });
      toast.success(data.message || 'Password updated successfully.');
      handleSwitchToLogin();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Reset failed.',
        messageMatchers: [
          { field: 'otp', pattern: /otp|code|expired/i },
          { field: 'newPassword', pattern: /password/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, FP_FIELD_ID_MAP);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthModal title="Reset your SkillNear password" onClose={handleClose}>
      <div className="am-header">
        <h2 className="am-title">
          {step === 1 ? 'Forgot password' : 'Verify & reset'}
        </h2>
        <p className="am-subtitle">
          {step === 1 ? (
            'Enter your email or username to receive a 6-digit verification code.'
          ) : (
            <>
              Code sent to <strong>{maskEmail(displayEmail)}</strong>
            </>
          )}
        </p>
      </div>

      {error && (
        <div className="am-error" role="alert">
          <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {step === 1 ? (
        <form onSubmit={handleSendOtp} className="am-form" noValidate>
          <div className="am-field">
            <label htmlFor="fp-identifier" className="am-label">Email or username</label>
            <div className="am-input-wrap">
              <Mail className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="fp-identifier"
                type="text"
                autoComplete="username"
                maxLength={FIELD_LIMITS.EMAIL_MAX}
                aria-invalid={Boolean(fieldErrors.identifier)}
                aria-describedby={fieldErrors.identifier ? 'fp-identifier-err' : undefined}
                className={`am-input${fieldErrors.identifier ? ' is-invalid' : ''}`}
                placeholder="Email or username"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'identifier'));
                  if (error) setError('');
                }}
                required
                autoFocus
              />
            </div>
            <FieldError id="fp-identifier-err" error={fieldErrors.identifier} />
          </div>

          <button type="submit" className="am-submit" disabled={loading}>
            {loading ? (
              <RefreshCw className="spin" size={18} aria-hidden="true" />
            ) : (
              <>
                <span>Send code</span>
                <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword} className="am-form" noValidate>
          <div className="am-field">
            <label htmlFor="fp-otp" className="am-label">Verification code</label>
            <div className="am-input-wrap">
              <Smartphone className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="fp-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={FIELD_LIMITS.OTP_DIGITS}
                aria-invalid={Boolean(fieldErrors.otp)}
                aria-describedby={fieldErrors.otp ? 'fp-otp-err' : undefined}
                className={`am-input${fieldErrors.otp ? ' is-invalid' : ''}`}
                placeholder="6-digit code"
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, '').slice(0, FIELD_LIMITS.OTP_DIGITS));
                  setFieldErrors((prev) => clearFieldError(prev, 'otp'));
                  if (error) setError('');
                }}
                required
                autoFocus
                style={{ letterSpacing: '0.3em', fontVariantNumeric: 'tabular-nums' }}
              />
            </div>
            <FieldError id="fp-otp-err" error={fieldErrors.otp} />
          </div>

          <div className="am-field">
            <label htmlFor="fp-new-password" className="am-label">New password</label>
            <div className="am-input-wrap">
              <Lock className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="fp-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={FIELD_LIMITS.PASSWORD_MIN}
                maxLength={FIELD_LIMITS.PASSWORD_MAX}
                aria-invalid={Boolean(fieldErrors.newPassword)}
                aria-describedby={fieldErrors.newPassword ? 'fp-new-password-err' : undefined}
                className={`am-input am-input--password${fieldErrors.newPassword ? ' is-invalid' : ''}`}
                placeholder="12+ character passphrase"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'newPassword'));
                  if (error) setError('');
                }}
                required
              />
              <button
                type="button"
                className="am-eye"
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowNewPassword((prev) => !prev)}
              >
                {showNewPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
              </button>
            </div>
            <FieldError id="fp-new-password-err" error={fieldErrors.newPassword} />
          </div>

          <div className="am-field">
            <label htmlFor="fp-confirm-password" className="am-label">Confirm password</label>
            <div className="am-input-wrap">
              <Lock className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="fp-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={FIELD_LIMITS.PASSWORD_MAX}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? 'fp-confirm-password-err' : undefined}
                className={`am-input am-input--password${fieldErrors.confirmPassword ? ' is-invalid' : ''}`}
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setFieldErrors((prev) => clearFieldError(prev, 'confirmPassword'));
                  if (error) setError('');
                }}
                required
              />
              <button
                type="button"
                className="am-eye"
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
              >
                {showConfirmPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
              </button>
            </div>
            <FieldError id="fp-confirm-password-err" error={fieldErrors.confirmPassword} />
          </div>

          <button type="submit" className="am-submit" disabled={loading}>
            {loading ? (
              <RefreshCw className="spin" size={18} aria-hidden="true" />
            ) : (
              <span>Reset password</span>
            )}
          </button>

          <div className="am-footer" style={{ marginTop: 12, paddingTop: 12 }}>
            <button
              type="button"
              className="am-switch-btn"
              onClick={() => handleSendOtp()}
              disabled={resendTimer > 0 || loading}
            >
              {resendTimer > 0 ? `Resend code in ${resendTimer}s` : 'Resend code'}
            </button>
            <button
              type="button"
              className="am-forgot"
              onClick={() => {
                setStep(1);
                setError('');
                setFieldErrors({});
              }}
            >
              Change email
            </button>
          </div>
        </form>
      )}

      <div className="am-footer">
        <button
          type="button"
          className="am-switch-btn"
          onClick={handleSwitchToLogin}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          Back to sign in
        </button>
      </div>
    </AuthModal>
  );
};

export default ForgotPassword;
