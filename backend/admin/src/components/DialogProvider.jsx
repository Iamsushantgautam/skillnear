/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useId,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { formatAdminApiError } from '../utils/adminErrors';
import './DialogProvider.css';

const DialogContext = createContext(null);

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let singletonApi = null;

export const confirmAction = (options = {}) => {
  if (!singletonApi) {
    return Promise.resolve(false);
  }
  return singletonApi.confirmAction(options);
};

export const showAlert = (options = {}) => {
  if (!singletonApi) {
    return Promise.resolve();
  }
  return singletonApi.showAlert(options);
};

export const showInputDialog = (options = {}) => {
  if (!singletonApi) {
    return Promise.resolve(null);
  }
  return singletonApi.showInputDialog(options);
};

export const showToast = (options = {}) => {
  if (!singletonApi) return null;
  return singletonApi.showToast(options);
};

const useFocusTrap = (containerRef, active) => {
  useEffect(() => {
    if (!active) return undefined;
    const prevFocused = document.activeElement;
    const el = containerRef.current;

    const focusTimer = window.setTimeout(() => {
      if (!el) return;
      const preferred = el.querySelector('[data-dialog-autofocus="true"]');
      const focusables = el.querySelectorAll(FOCUSABLE_SELECTOR);
      const target = preferred || focusables[0];
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    }, 10);

    const onKeyDown = (e) => {
      if (e.key !== 'Tab' || !el) return;
      const nodes = [...el.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
        (node) => node.offsetParent !== null
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, [containerRef, active]);
};

export const ConfirmationDialog = ({
  open,
  title = 'Confirm action',
  message = '',
  targetLabel = '',
  consequences = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  requireText = '',
  loading = false,
  error = '',
  onConfirm,
  onCancel,
}) => {
  const panelRef = useRef(null);
  const titleId = useId();
  const descId = useId();
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (open) setTyped('');
  }, [open]);

  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        e.preventDefault();
        onCancel?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const isDanger = tone === 'danger';
  const matchNeeded = String(requireText || '').trim();
  const canConfirm = !loading && (!matchNeeded || typed.trim() === matchNeeded);

  return createPortal(
    <div
      className="sn-dlg-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel?.();
      }}
    >
      <div
        ref={panelRef}
        className="sn-dlg-panel"
        role={isDanger ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="sn-dlg-header">
          <div className="sn-dlg-title-row">
            <span className={`sn-dlg-icon${isDanger ? ' sn-dlg-icon--danger' : ''}`} aria-hidden="true">
              {isDanger ? <AlertTriangle size={17} strokeWidth={1.75} /> : <Info size={17} strokeWidth={1.75} />}
            </span>
            <h2 id={titleId} className="sn-dlg-title">{title}</h2>
          </div>
          <button
            type="button"
            className="sn-dlg-close"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close dialog"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sn-dlg-body">
          {message && <p id={descId} className="sn-dlg-message">{message}</p>}
          {(targetLabel || consequences) && (
            <div className="sn-dlg-meta">
              {targetLabel && <div><strong>Record:</strong> {targetLabel}</div>}
              {consequences && <div style={{ marginTop: targetLabel ? 4 : 0 }}>{consequences}</div>}
            </div>
          )}
          {matchNeeded && (
            <div className="sn-dlg-field">
              <label htmlFor={`${titleId}-confirm`} className="sn-dlg-label">
                Type <strong>{matchNeeded}</strong> to confirm
              </label>
              <input
                id={`${titleId}-confirm`}
                data-dialog-autofocus="true"
                type="text"
                className="sn-dlg-input"
                value={typed}
                disabled={loading}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
          )}
          {error && <div className="sn-dlg-error" role="alert">{error}</div>}
        </div>

        <div className="sn-dlg-footer">
          <button
            type="button"
            className="sn-dlg-btn sn-dlg-btn--secondary"
            data-dialog-autofocus={!matchNeeded ? 'true' : undefined}
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`sn-dlg-btn ${isDanger ? 'sn-dlg-btn--danger' : 'sn-dlg-btn--primary'}`}
            onClick={onConfirm}
            disabled={!canConfirm}
          >
            {loading && <span className="sn-dlg-spinner" aria-hidden="true" />}
            <span>{loading ? 'Processing…' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const AlertDialog = ({
  open,
  title = 'Notice',
  message = '',
  tone = 'default',
  acknowledgeLabel = 'OK',
  onClose,
}) => {
  const panelRef = useRef(null);
  const titleId = useId();
  const descId = useId();

  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isDanger = tone === 'danger' || tone === 'error';
  const isSuccess = tone === 'success';

  return createPortal(
    <div
      className="sn-dlg-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        className="sn-dlg-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="sn-dlg-header">
          <div className="sn-dlg-title-row">
            <span
              className={`sn-dlg-icon${
                isDanger ? ' sn-dlg-icon--danger' : isSuccess ? ' sn-dlg-icon--success' : ''
              }`}
              aria-hidden="true"
            >
              {isDanger ? (
                <AlertTriangle size={17} strokeWidth={1.75} />
              ) : isSuccess ? (
                <CheckCircle2 size={17} strokeWidth={1.75} />
              ) : (
                <Info size={17} strokeWidth={1.75} />
              )}
            </span>
            <h2 id={titleId} className="sn-dlg-title">{title}</h2>
          </div>
          <button
            type="button"
            className="sn-dlg-close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sn-dlg-body">
          <p id={descId} className="sn-dlg-message">{message}</p>
        </div>

        <div className="sn-dlg-footer">
          <button
            type="button"
            data-dialog-autofocus="true"
            className="sn-dlg-btn sn-dlg-btn--primary"
            onClick={onClose}
          >
            {acknowledgeLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const InputDialog = ({
  open,
  title = 'Provide details',
  message = '',
  label = 'Reason',
  placeholder = '',
  defaultValue = '',
  required = true,
  minLength = 0,
  maxLength = 500,
  multiline = true,
  confirmLabel = 'Submit',
  cancelLabel = 'Cancel',
  tone = 'default',
  loading = false,
  error = '',
  validate,
  onSubmit,
  onCancel,
}) => {
  const panelRef = useRef(null);
  const titleId = useId();
  const inputId = useId();
  const errId = useId();
  const [value, setValue] = useState(defaultValue);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (open) {
      setValue(defaultValue || '');
      setLocalError('');
    }
  }, [open, defaultValue]);

  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        e.preventDefault();
        onCancel?.();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const isDanger = tone === 'danger';
  const combinedError = error || localError;

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (loading) return;
    const trimmed = String(value || '').trim();
    if (required && !trimmed) {
      setLocalError(`${label} is required.`);
      return;
    }
    if (minLength > 0 && trimmed.length < minLength) {
      setLocalError(`${label} must be at least ${minLength} characters.`);
      return;
    }
    if (maxLength > 0 && trimmed.length > maxLength) {
      setLocalError(`${label} cannot exceed ${maxLength} characters.`);
      return;
    }
    if (typeof validate === 'function') {
      const msg = validate(trimmed);
      if (msg) {
        setLocalError(msg);
        return;
      }
    }
    setLocalError('');
    onSubmit?.(trimmed);
  };

  return createPortal(
    <div
      className="sn-dlg-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel?.();
      }}
    >
      <div
        ref={panelRef}
        className="sn-dlg-panel sn-dlg-panel--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sn-dlg-header">
          <div className="sn-dlg-title-row">
            <span className={`sn-dlg-icon${isDanger ? ' sn-dlg-icon--danger' : ''}`} aria-hidden="true">
              {isDanger ? <AlertTriangle size={17} strokeWidth={1.75} /> : <Info size={17} strokeWidth={1.75} />}
            </span>
            <h2 id={titleId} className="sn-dlg-title">{title}</h2>
          </div>
          <button
            type="button"
            className="sn-dlg-close"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close dialog"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit}>
          <div className="sn-dlg-body">
            {message && <p className="sn-dlg-message">{message}</p>}
            <div className="sn-dlg-field">
              <label htmlFor={inputId} className="sn-dlg-label">
                {label}
                {required && ' *'}
              </label>
              {multiline ? (
                <textarea
                  id={inputId}
                  data-dialog-autofocus="true"
                  rows={3}
                  className={`sn-dlg-input${combinedError ? ' sn-dlg-input--invalid' : ''}`}
                  placeholder={placeholder}
                  value={value}
                  maxLength={maxLength}
                  disabled={loading}
                  aria-invalid={Boolean(combinedError)}
                  aria-describedby={combinedError ? errId : undefined}
                  onChange={(e) => {
                    setValue(e.target.value);
                    if (localError) setLocalError('');
                  }}
                />
              ) : (
                <input
                  id={inputId}
                  data-dialog-autofocus="true"
                  type="text"
                  className={`sn-dlg-input${combinedError ? ' sn-dlg-input--invalid' : ''}`}
                  placeholder={placeholder}
                  value={value}
                  maxLength={maxLength}
                  disabled={loading}
                  aria-invalid={Boolean(combinedError)}
                  aria-describedby={combinedError ? errId : undefined}
                  onChange={(e) => {
                    setValue(e.target.value);
                    if (localError) setLocalError('');
                  }}
                />
              )}
              {maxLength > 0 && (
                <span className="sn-dlg-counter">
                  {String(value || '').length}/{maxLength}
                </span>
              )}
            </div>
            {combinedError && (
              <div id={errId} className="sn-dlg-error" role="alert">
                {combinedError}
              </div>
            )}
          </div>

          <div className="sn-dlg-footer">
            <button
              type="button"
              className="sn-dlg-btn sn-dlg-btn--secondary"
              onClick={onCancel}
              disabled={loading}
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              className={`sn-dlg-btn ${isDanger ? 'sn-dlg-btn--danger' : 'sn-dlg-btn--primary'}`}
              disabled={loading}
            >
              {loading && <span className="sn-dlg-spinner" aria-hidden="true" />}
              <span>{loading ? 'Submitting…' : confirmLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export const ToastContainer = ({ toasts, onDismiss }) => {
  if (!toasts || toasts.length === 0) return null;
  return createPortal(
    <div className="sn-toast-stack" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`sn-toast sn-toast--${t.tone || 'success'}`}
        >
          {t.tone === 'error' ? (
            <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
          ) : (
            <CheckCircle2 size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
          )}
          <span className="sn-toast__text">{t.message}</span>
          <button
            type="button"
            className="sn-toast__close"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>,
    document.body
  );
};

export const DialogProvider = ({ children }) => {
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState([]);
  const submittingRef = useRef(false);
  const resolverRef = useRef(null);

  const closeActive = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    submittingRef.current = false;
    setLoading(false);
    setError('');
    setActive(null);
    resolve?.(result);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const apiShowToast = useCallback((options) => {
    const normalized =
      typeof options === 'string' ? { message: options, tone: 'success' } : options || {};
    const message = String(normalized.message || '').trim();
    if (!message) return null;
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duration = Number(normalized.duration) || (normalized.tone === 'error' ? 5000 : 3200);
    setToasts((prev) => [...prev.slice(-4), { id, message, tone: normalized.tone || 'success' }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
    return id;
  }, []);

  const apiConfirm = useCallback((options = {}) => {
    return new Promise((resolve) => {
      if (resolverRef.current) resolverRef.current(false);
      resolverRef.current = resolve;
      submittingRef.current = false;
      setLoading(false);
      setError('');
      setActive({ kind: 'confirm', options });
    });
  }, []);

  const apiAlert = useCallback((options = {}) => {
    const normalized = typeof options === 'string' ? { message: options } : options || {};
    return new Promise((resolve) => {
      if (resolverRef.current) resolverRef.current(undefined);
      resolverRef.current = resolve;
      setLoading(false);
      setError('');
      setActive({ kind: 'alert', options: normalized });
    });
  }, []);

  const apiInput = useCallback((options = {}) => {
    return new Promise((resolve) => {
      if (resolverRef.current) resolverRef.current(null);
      resolverRef.current = resolve;
      submittingRef.current = false;
      setLoading(false);
      setError('');
      setActive({ kind: 'input', options });
    });
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!active || submittingRef.current) return;
    const onConfirm = active.options?.onConfirm;
    if (typeof onConfirm !== 'function') {
      closeActive(true);
      return;
    }
    submittingRef.current = true;
    setLoading(true);
    setError('');
    try {
      await onConfirm();
      closeActive(true);
    } catch (err) {
      submittingRef.current = false;
      setLoading(false);
      setError(
        err?.response || err?.request || err?.code === 'ECONNABORTED'
          ? formatAdminApiError(err, 'Action failed. Please try again.')
          : err?.message || 'Action failed. Please try again.'
      );
    }
  }, [active, closeActive]);

  const handleInputSubmit = useCallback(
    async (value) => {
      if (!active || submittingRef.current) return;
      const onSubmit = active.options?.onSubmit;
      if (typeof onSubmit !== 'function') {
        closeActive(value);
        return;
      }
      submittingRef.current = true;
      setLoading(true);
      setError('');
      try {
        await onSubmit(value);
        closeActive(value);
      } catch (err) {
        submittingRef.current = false;
        setLoading(false);
        setError(
          err?.response || err?.request || err?.code === 'ECONNABORTED'
            ? formatAdminApiError(err, 'Action failed. Please try again.')
            : err?.message || 'Action failed. Please try again.'
        );
      }
    },
    [active, closeActive]
  );

  useEffect(() => {
    singletonApi = {
      confirmAction: apiConfirm,
      showAlert: apiAlert,
      showInputDialog: apiInput,
      showToast: apiShowToast,
    };
    return () => {
      singletonApi = null;
    };
  }, [apiConfirm, apiAlert, apiInput, apiShowToast]);

  const ctxValue = {
    confirmAction: apiConfirm,
    showAlert: apiAlert,
    showInputDialog: apiInput,
    showToast: apiShowToast,
  };

  return (
    <DialogContext.Provider value={ctxValue}>
      {children}
      <ConfirmationDialog
        open={active?.kind === 'confirm'}
        {...(active?.kind === 'confirm' ? active.options : {})}
        loading={loading}
        error={error}
        onConfirm={handleConfirm}
        onCancel={() => closeActive(false)}
      />
      <AlertDialog
        open={active?.kind === 'alert'}
        {...(active?.kind === 'alert' ? active.options : {})}
        onClose={() => closeActive(undefined)}
      />
      <InputDialog
        open={active?.kind === 'input'}
        {...(active?.kind === 'input' ? active.options : {})}
        loading={loading}
        error={error}
        onSubmit={handleInputSubmit}
        onCancel={() => closeActive(null)}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </DialogContext.Provider>
  );
};

export const useDialog = () => {
  const ctx = useContext(DialogContext);
  if (!ctx) {
    throw new Error('useDialog must be used inside <DialogProvider>');
  }
  return ctx;
};

export default DialogProvider;
