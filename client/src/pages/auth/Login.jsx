import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Mail, Lock, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import AuthModal from '../../components/auth/AuthModal';
import { FIELD_LIMITS, validatePassword, collectErrors, focusFirstInvalidField } from '../../utils/validationRules';

const Login = ({ onClose }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localErrors, setLocalErrors] = useState({});

  const navigate = useNavigate();
  const location = useLocation();
  const { login, loading, error, fieldErrors, user, clearError } = useAuthStore();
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

  const handleSwitchToRegister = () => {
    clearError();
    navigate('/register', {
      replace: true,
      state: {
        backgroundLocation: backgroundLocation || { pathname: '/' },
        from: location.state?.from,
      },
    });
  };

  const handleInputChange = (setter, field) => (e) => {
    setter(e.target.value);
    if (localErrors[field]) setLocalErrors((prev) => ({ ...prev, [field]: '' }));
    if (error) clearError();
  };

  const submitHandler = async (e) => {
    e.preventDefault();
    if (loading) return;
    const validationErrors = collectErrors({
      email: !email.trim() ? 'Email or username is required.' : null,
      password: validatePassword(password, { enforceStrongLength: false }),
    });
    if (Object.keys(validationErrors).length > 0) {
      setLocalErrors(validationErrors);
      focusFirstInvalidField(validationErrors, {
        email: 'login-identifier',
        password: 'login-password',
      });
      return;
    }
    setLocalErrors({});
    const success = await login(email, password);
    if (success) {
      navigate(from, { replace: true });
    }
  };

  return (
    <AuthModal title="Sign in to SkillNear" onClose={handleClose}>
      <div className="am-header">
        <h2 className="am-title">Sign in</h2>
        <p className="am-subtitle">
          Enter your email or username to access your account.
        </p>
      </div>

      {error && !hasFieldErrors && (
        <div className="am-error" role="alert">
          <AlertCircle size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={submitHandler} className="am-form" noValidate>
        <div className="am-field">
          <label htmlFor="login-identifier" className="am-label">Email or username</label>
          <div className="am-input-wrap">
            <Mail className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
            <input
              id="login-identifier"
              name="email"
              type="text"
              autoComplete="username"
              maxLength={FIELD_LIMITS.EMAIL_MAX}
              aria-invalid={Boolean(mergedErrors.email)}
              aria-describedby={mergedErrors.email ? 'login-identifier-err' : undefined}
              className={`am-input${mergedErrors.email ? ' is-invalid' : ''}`}
              placeholder="Email or username"
              value={email}
              onChange={handleInputChange(setEmail, 'email')}
              required
              autoFocus
            />
          </div>
          {mergedErrors.email && <span id="login-identifier-err" role="alert" className="sn-field-error">{mergedErrors.email}</span>}
        </div>

        <div className="am-field">
          <div className="am-label-row">
            <label htmlFor="login-password" className="am-label">Password</label>
            <Link
              to="/forgot-password"
              state={{
                backgroundLocation: backgroundLocation || { pathname: '/' },
                from: location.state?.from,
              }}
              className="am-forgot"
            >
              Forgot password?
            </Link>
          </div>
          <div className="am-input-wrap">
            <Lock className="am-input-icon" size={18} strokeWidth={1.75} aria-hidden="true" />
            <input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              maxLength={FIELD_LIMITS.PASSWORD_MAX}
              aria-invalid={Boolean(mergedErrors.password)}
              aria-describedby={mergedErrors.password ? 'login-password-err' : undefined}
              className={`am-input am-input--password${mergedErrors.password ? ' is-invalid' : ''}`}
              placeholder="Enter password"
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
          {mergedErrors.password && <span id="login-password-err" role="alert" className="sn-field-error">{mergedErrors.password}</span>}
        </div>

        <button type="submit" className="am-submit" disabled={loading}>
          {loading ? (
            <RefreshCw className="spin" size={18} aria-hidden="true" />
          ) : (
            <>
              <span>Sign in</span>
              <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="am-footer">
        <span>New to SkillNear?</span>
        <button type="button" className="am-switch-btn" onClick={handleSwitchToRegister}>
          Create an account
        </button>
      </div>
    </AuthModal>
  );
};

export default Login;
