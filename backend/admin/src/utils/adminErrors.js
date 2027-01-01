const SAFE_TEXT_MAX = 260;

const sanitizeSafeMessage = (raw = '') => {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  // Never surface raw stack traces, connection URIs, or token-like strings to UI
  if (
    /mongodb(\+srv)?:\/\//i.test(text) ||
    /\bat\s+\S+\s+\([^)]+:\d+:\d+\)/.test(text) ||
    /ECONNREFUSED|ENOTFOUND|MongoServerError|CastError/i.test(text) ||
    /Bearer\s+[A-Za-z0-9._-]+/i.test(text)
  ) {
    return '';
  }
  return text.slice(0, SAFE_TEXT_MAX);
};

export const normalizeNestedFieldKey = (rawKey = '') => {
  const cleaned = String(rawKey || '')
    .trim()
    .replace(/\[(\d+)\]/g, '.$1');
  if (cleaned === 'images.0') return 'image';
  if (cleaned === 'images.1') return 'secondaryImage';
  return cleaned;
};

const humanizeFieldKey = (key = '', fieldLabels = {}) => {
  if (fieldLabels[key]) return fieldLabels[key];
  const subVarMatch = /^subServices\.(\d+)\.variants\.(\d+)\.(.+)$/.exec(key);
  if (subVarMatch) {
    const sNum = Number(subVarMatch[1]) + 1;
    const vNum = Number(subVarMatch[2]) + 1;
    const prop = subVarMatch[3].replace(/([A-Z])/g, ' $1').toLowerCase();
    return `Sub-service #${sNum} variant #${vNum} ${prop}`;
  }
  const subMatch = /^subServices\.(\d+)\.(.+)$/.exec(key);
  if (subMatch) {
    const sNum = Number(subMatch[1]) + 1;
    const prop = subMatch[2].replace(/([A-Z])/g, ' $1').toLowerCase();
    return `Sub-service #${sNum} ${prop}`;
  }
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[._]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (ch) => ch.toUpperCase());
};

/**
 * Formats any Axios / network / HTTP error into a safe, actionable message
 * for Admin Panel banners, toasts, and dialogs without leaking secrets or stacks.
 */
export const formatAdminApiError = (
  err,
  fallbackMessage = 'Could not complete this request. Please try again.'
) => {
  if (!err) return fallbackMessage;

  const status = Number(err?.response?.status || 0);
  const data = err?.response?.data;
  const serverMsg = sanitizeSafeMessage(
    data?.message || data?.error || (typeof data === 'string' ? data : '')
  );
  const code = String(data?.code || '').trim().toUpperCase();

  if (!err?.response) {
    if (err?.code === 'ECONNABORTED' || /timeout/i.test(String(err?.message || ''))) {
      return 'The request timed out. Please check your connection and try again.';
    }
    return 'Unable to reach the server. Check your network connection and try again.';
  }

  if (status === 401) {
    if (
      code === 'AUTH_SESSION_EXPIRED' ||
      code === 'AUTH_SESSION_REVOKED' ||
      code === 'AUTH_SESSION_REQUIRED'
    ) {
      return serverMsg || 'Your session expired. Please sign in again.';
    }
    return serverMsg || 'Authentication required. Please sign in again.';
  }

  if (status === 403) {
    return serverMsg || 'You do not have permission to perform this action.';
  }

  if (status === 404) {
    return serverMsg || 'The requested record could not be found.';
  }

  if (status === 409) {
    return serverMsg || 'This action conflicts with an existing record or current status.';
  }

  if (status === 413) {
    return serverMsg || 'The uploaded file is too large.';
  }

  if (status === 429) {
    const retryAfter = Number(
      err?.response?.headers?.['retry-after'] ||
      err?.response?.headers?.['Retry-After'] ||
      0
    );
    if (retryAfter > 0 && Number.isFinite(retryAfter)) {
      return `Too many requests. Please wait ${Math.ceil(retryAfter)}s and try again.`;
    }
    return serverMsg || 'Too many requests. Please wait a moment and try again.';
  }

  if (status >= 500) {
    // Log non-secret diagnostic context only
    console.error('[AdminAPI]', {
      status,
      code: code || 'SERVER_ERROR',
      method: String(err?.config?.method || '').toUpperCase(),
      url: String(err?.config?.url || '').split('?')[0],
    });
    return (
      serverMsg ||
      'A server error occurred while processing this request. Please try again in a moment.'
    );
  }

  if (status === 400 || status === 422) {
    return serverMsg || fallbackMessage;
  }

  return serverMsg || fallbackMessage;
};

export const buildErrorSummary = (
  fieldErrors = {},
  formError = '',
  fieldLabels = {}
) => {
  const keys = Object.keys(fieldErrors || {}).filter((k) => Boolean(fieldErrors[k]));
  if (keys.length === 0) return formError || '';
  if (keys.length === 1) {
    return String(fieldErrors[keys[0]]);
  }
  const labels = keys.slice(0, 4).map((k) => humanizeFieldKey(k, fieldLabels));
  const extra = keys.length > 4 ? ` (+${keys.length - 4} more)` : '';
  return `Please fix ${keys.length} fields before saving: ${labels.join(', ')}${extra}.`;
};

/**
 * Extracts structured inline field errors (including nested dot/bracket keys)
 * plus a safe form-level error message and concise summary string.
 */
export const extractAdminFieldErrors = (
  err,
  {
    fallbackMessage = 'Something went wrong. Please try again.',
    aliasMap = {},
    messageMatchers = [],
    fieldLabels = {},
  } = {}
) => {
  const status = Number(err?.response?.status || 0);
  const data = err?.response?.data;
  const code = String(data?.code || '').trim().toUpperCase();
  const formatted = formatAdminApiError(err, fallbackMessage);

  if (!err?.response || status >= 500 || status === 401 || status === 403) {
    return {
      status,
      code,
      fieldErrors: {},
      formError: formatted,
      summary: formatted,
    };
  }

  const fieldErrors = {};
  const rawErrors = data?.errors;
  if (rawErrors && typeof rawErrors === 'object' && !Array.isArray(rawErrors)) {
    for (const [rawKey, rawMsg] of Object.entries(rawErrors)) {
      const msg = sanitizeSafeMessage(rawMsg);
      if (!msg) continue;
      const normKey = normalizeNestedFieldKey(rawKey);
      const targetKey = aliasMap[rawKey] || aliasMap[normKey] || normKey;
      fieldErrors[targetKey] = msg;
    }
  } else if (Array.isArray(rawErrors || data?.details)) {
    const arr = rawErrors || data.details;
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const rawKey = item.field || item.path || item.param || '';
      const msg = sanitizeSafeMessage(item.message || item.msg || '');
      if (!rawKey || !msg) continue;
      const normKey = normalizeNestedFieldKey(rawKey);
      const targetKey = aliasMap[rawKey] || aliasMap[normKey] || normKey;
      fieldErrors[targetKey] = msg;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status,
      code,
      fieldErrors,
      formError: '',
      summary: buildErrorSummary(fieldErrors, '', fieldLabels),
    };
  }

  const safeMessage = sanitizeSafeMessage(data?.message || '');
  if (safeMessage && Array.isArray(messageMatchers)) {
    for (const matcher of messageMatchers) {
      if (matcher.pattern.test(safeMessage)) {
        const matchedErrors = { [matcher.field]: safeMessage };
        return {
          status,
          code,
          fieldErrors: matchedErrors,
          formError: '',
          summary: safeMessage,
        };
      }
    }
  }

  return {
    status,
    code,
    fieldErrors: {},
    formError: formatted,
    summary: formatted,
  };
};
