import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useAuthStore from '../store/useAuthStore';
import Button from '../components/Button';
import BrandLogo from '../components/BrandLogo';
import { ErrorBanner } from '../components/Feedback';
import { FieldError, clearFieldError, focusFirstInvalidField } from '../components/FormField';

const LOGIN_FIELD_IDS = { email: 'admin-email', password: 'admin-password' };

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const navigate = useNavigate();
  const { login, loading, error, user } = useAuthStore();

  useEffect(() => {
    if (user && user.role === 'admin') {
      navigate('/');
    }
  }, [user, navigate]);

  const submitHandler = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Email address is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (!password) nextErrors.password = 'Password is required.';
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      focusFirstInvalidField(nextErrors, LOGIN_FIELD_IDS);
      return;
    }
    setFieldErrors({});
    const success = await login(email.trim(), password);
    if (success) {
      navigate('/');
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="login-heading">
        <div className="auth-brand">
          <div className="auth-brand__row">
            <BrandLogo size={36} className="auth-brand__logo" />
            <h1 id="login-heading">SkillNear Admin</h1>
          </div>
          <p className="page-description">
            Sign in with an administrator account to manage the marketplace backend.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {/* TODO: Remove temporary admin credentials block before committing or deploying */}
        {['localhost', '127.0.0.1'].includes(window.location.hostname) && (
          <aside className="auth-temp-note" aria-label="Temporary login details">
            <p className="auth-temp-note__title">Temporary login details (remove before deploy)</p>
            <dl className="auth-temp-note__dl">
              <div>
                <dt>Email</dt>
                <dd className="mono">witcet@zohomail.in</dd>
              </div>
              <div>
                <dt>Password</dt>
                <dd className="mono">QAZWSXEDQ</dd>
              </div>
            </dl>
          </aside>
        )}

        <form onSubmit={submitHandler} className="auth-form" noValidate>
          <div className="form-field">
            <label htmlFor="admin-email" className="form-label">Email address</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'admin-email-err' : undefined}
              className={`input-field${fieldErrors.email ? ' is-invalid' : ''}`}
              placeholder="admin@skillnear.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldErrors((prev) => clearFieldError(prev, 'email'));
              }}
              required
            />
            <FieldError id="admin-email-err" error={fieldErrors.email} />
          </div>

          <div className="form-field">
            <label htmlFor="admin-password" className="form-label">Password</label>
            <input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'admin-password-err' : undefined}
              className={`input-field${fieldErrors.password ? ' is-invalid' : ''}`}
              placeholder="Enter password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErrors((prev) => clearFieldError(prev, 'password'));
              }}
              required
            />
            <FieldError id="admin-password-err" error={fieldErrors.password} />
          </div>

          <Button type="submit" variant="primary" fullWidth loading={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <div>
          <Link to="/forgot-password" className="auth-footer-link">
            Forgot password
          </Link>
        </div>
      </section>
    </main>
  );
};

export default Login;
