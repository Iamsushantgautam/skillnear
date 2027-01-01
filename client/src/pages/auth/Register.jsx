import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff, User, Mail, Phone, Lock, UserPlus, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import AuthModal from '../../components/auth/AuthModal';
import {
  FIELD_LIMITS,
  clampPhoneDigits,
  validateFullName,
  validateUsername,
  validateEmail,
  validateIndianPhone,
  validatePassword,
  collectErrors,
  focusFirstInvalidField,
} from '../../utils/validationRules';

const Register = ({ onClose }) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [localErrors, setLocalErrors] = useState({});

  const navigate = useNavigate();
  const location = useLocation();
  const { register, loading, error, fieldErrors, user, clearError } = useAuthStore();
  const backgroundLocation = location.state?.backgroundLocation;
  const from = location.state?.from?.pathname
    ? `${location.state.from.pathname}${location.state.from.search || ''}`
    : backgroundLocation?.pathname || '/';
  const mergedErrors = { ...fieldErrors, ...localErrors };
  const hasFieldErrors = Object.keys(fieldErrors || {}).length > 0;

  useEffect(() => {
    if (user) {
      navigate(from, { replace: true });
    }
    return () => clearError();
  }, [user, navigate, clearError, from]);

  const handleClose = () => {
    if (onClose) onClose();
    else navigate(backgroundLocation || '/', { replace: true });
  };

  const handleSwitchToLogin = () => {
    clearError();
    navigate('/login', {
      replace: true,
      state: {
        backgroundLocation: backgroundLocation || { pathname: '/' },
        from: location.state?.from,
      },
    });
  };

  const handleInputChange = (setter, field) => (e) => {
    setter(e.target.value);
    if (localErrors[field]) {
      setLocalErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (error || Object.keys(fieldErrors || {}).length > 0) clearError();
  };

  const submitHandler = async (e) => {
    e.preventDefault();
    if (loading) return;
    const validationErrors = collectErrors({
      name: validateFullName(name),
      username: validateUsername(username, { required: true }),
      email: validateEmail(email),
      phone: validateIndianPhone(phone, { required: true }),
      password: validatePassword(password, { enforceStrongLength: true }),
      confirmPassword: password !== confirmPassword ? 'Passwords do not match.' : null,
    });
    if (Object.keys(validationErrors).length > 0) {
      setLocalErrors(validationErrors);
      focusFirstInvalidField(validationErrors, {
        name: 'register-name',
        username: 'register-username',
        email: 'register-email',
        phone: 'register-phone',
        password: 'register-password',
        confirmPassword: 'register-confirm',
      });
      return;
    }
    setLocalErrors({});
    const success = await register(name, email, username, password, phone);
    if (success) {
      navigate(from, { replace: true });
    }
  };

  return (
    <AuthModal title="Create a SkillNear account" wide onClose={handleClose}>
      <div className="am-header">
        <h2 className="am-title">Create account</h2>
        <p className="am-subtitle">
          Join SkillNear to book trusted local services or offer your skills.
        </p>
      </div>

      {error && !hasFieldErrors && (
        <div className="am-error" role="alert">
          <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submitHandler} className="am-form" noValidate>
        <div className="am-row-2">
          <div className="am-field">
            <label htmlFor="register-name" className="am-label">Full name</label>
            <div className="am-input-wrap">
              <User className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-name"
                name="name"
                type="text"
                autoComplete="name"
                minLength={FIELD_LIMITS.FULL_NAME_MIN}
                maxLength={FIELD_LIMITS.FULL_NAME_MAX}
                aria-invalid={Boolean(mergedErrors.name)}
                aria-describedby={mergedErrors.name ? 'register-name-err' : undefined}
                className={`am-input${mergedErrors.name ? ' is-invalid' : ''}`}
                placeholder="Your full name"
                value={name}
                onChange={handleInputChange(setName, 'name')}
                required
                autoFocus
              />
            </div>
            {mergedErrors.name && <span id="register-name-err" role="alert" className="sn-field-error">{mergedErrors.name}</span>}
          </div>

          <div className="am-field">
            <label htmlFor="register-username" className="am-label">Username</label>
            <div className="am-input-wrap">
              <UserPlus className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                minLength={FIELD_LIMITS.USERNAME_MIN}
                maxLength={FIELD_LIMITS.USERNAME_MAX}
                aria-invalid={Boolean(mergedErrors.username)}
                aria-describedby={mergedErrors.username ? 'register-username-err' : undefined}
                className={`am-input${mergedErrors.username ? ' is-invalid' : ''}`}
                placeholder="username"
                value={username}
                onChange={handleInputChange(setUsername, 'username')}
                required
              />
            </div>
            {mergedErrors.username && <span id="register-username-err" role="alert" className="sn-field-error">{mergedErrors.username}</span>}
          </div>
        </div>

        <div className="am-row-2">
          <div className="am-field">
            <label htmlFor="register-email" className="am-label">Email address</label>
            <div className="am-input-wrap">
              <Mail className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={FIELD_LIMITS.EMAIL_MAX}
                aria-invalid={Boolean(mergedErrors.email)}
                aria-describedby={mergedErrors.email ? 'register-email-err' : undefined}
                className={`am-input${mergedErrors.email ? ' is-invalid' : ''}`}
                placeholder="you@example.com"
                value={email}
                onChange={handleInputChange(setEmail, 'email')}
                required
              />
            </div>
            {mergedErrors.email && <span id="register-email-err" role="alert" className="sn-field-error">{mergedErrors.email}</span>}
          </div>

          <div className="am-field">
            <label htmlFor="register-phone" className="am-label">Mobile number</label>
            <div className="am-input-wrap">
              <Phone className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-phone"
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                maxLength={FIELD_LIMITS.PHONE_DIGITS}
                pattern="[0-9]{10}"
                aria-invalid={Boolean(mergedErrors.phone)}
                aria-describedby={mergedErrors.phone ? 'register-phone-err' : undefined}
                className={`am-input${mergedErrors.phone ? ' is-invalid' : ''}`}
                placeholder="10-digit mobile"
                value={phone}
                onChange={(e) => {
                  setPhone(clampPhoneDigits(e.target.value));
                  if (localErrors.phone) {
                    setLocalErrors((prev) => ({ ...prev, phone: '' }));
                  }
                  if (error || Object.keys(fieldErrors || {}).length > 0) clearError();
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  setPhone(clampPhoneDigits(e.clipboardData.getData('text')));
                  if (localErrors.phone) {
                    setLocalErrors((prev) => ({ ...prev, phone: '' }));
                  }
                  if (error || Object.keys(fieldErrors || {}).length > 0) clearError();
                }}
                required
              />
            </div>
            {mergedErrors.phone && <span id="register-phone-err" role="alert" className="sn-field-error">{mergedErrors.phone}</span>}
          </div>
        </div>

        <div className="am-row-2">
          <div className="am-field">
            <label htmlFor="register-password" className="am-label">Password (min 12 chars)</label>
            <div className="am-input-wrap">
              <Lock className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={FIELD_LIMITS.PASSWORD_MIN}
                maxLength={FIELD_LIMITS.PASSWORD_MAX}
                aria-invalid={Boolean(mergedErrors.password)}
                aria-describedby={mergedErrors.password ? 'register-password-err' : undefined}
                className={`am-input am-input--password${mergedErrors.password ? ' is-invalid' : ''}`}
                placeholder="12+ character passphrase"
                value={password}
                onChange={handleInputChange(setPassword, 'password')}
                required
              />
              <button
                type="button"
                className="am-eye"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
              </button>
            </div>
            {mergedErrors.password && <span id="register-password-err" role="alert" className="sn-field-error">{mergedErrors.password}</span>}
          </div>

          <div className="am-field">
            <label htmlFor="register-confirm" className="am-label">Confirm</label>
            <div className="am-input-wrap">
              <Lock className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                id="register-confirm"
                name="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={FIELD_LIMITS.PASSWORD_MIN}
                maxLength={FIELD_LIMITS.PASSWORD_MAX}
                aria-invalid={Boolean(mergedErrors.confirmPassword)}
                aria-describedby={mergedErrors.confirmPassword ? 'register-confirm-err' : undefined}
                className={`am-input am-input--password${mergedErrors.confirmPassword ? ' is-invalid' : ''}`}
                placeholder="Repeat password"
                value={confirmPassword}
                onChange={handleInputChange(setConfirmPassword, 'confirmPassword')}
                required
              />
              <button
                type="button"
                className="am-eye"
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
              >
                {showConfirmPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
              </button>
            </div>
            {mergedErrors.confirmPassword && <span id="register-confirm-err" role="alert" className="sn-field-error">{mergedErrors.confirmPassword}</span>}
          </div>
        </div>

        <button type="submit" className="am-submit" disabled={loading}>
          {loading ? (
            <RefreshCw className="spin" size={18} aria-hidden="true" />
          ) : (
            <>
              <span>Create account</span>
              <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="am-footer">
        <span>Already have an account?</span>
        <button type="button" className="am-switch-btn" onClick={handleSwitchToLogin}>
          Sign in
        </button>
      </div>
    </AuthModal>
  );
};

export default Register;
