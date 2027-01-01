/**
 * Shared client helpers for inline field validation and backend error mapping.
 * Separates field-specific validation messages from true form-level failures
 * (network outage, 5xx server error, auth/permission errors).
 */
export { focusFirstInvalidField } from './validationRules.js';

export const clearFieldError = (errors = {}, field) => {
  if (!field || !errors?.[field]) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
};

/**
 * Extracts backend `{ errors: { field: msg } }` into `{ fieldErrors, formError }`.
 * Falls back to `messageRules` only when the backend returns a single message string
 * without a structured `errors` map.
 */
export const extractApiFieldErrors = (
  err,
  {
    fallbackMessage = 'Something went wrong. Please try again.',
    aliasMap = {},
    messageMatchers = [],
  } = {}
) => {
  const status = err?.response?.status;
  const data = err?.response?.data;

  // True non-field failures always remain form-level feedback
  if (!err?.response || status >= 500 || status === 401 || status === 403) {
    return {
      fieldErrors: {},
      formError: data?.message || fallbackMessage,
    };
  }

  const rawErrors = data?.errors;
  if (rawErrors && typeof rawErrors === 'object' && !Array.isArray(rawErrors)) {
    const fieldErrors = {};
    for (const [rawKey, rawMsg] of Object.entries(rawErrors)) {
      const msg = String(rawMsg || '').trim();
      if (!msg) continue;
      const mappedKey = aliasMap[rawKey] || rawKey;
      fieldErrors[mappedKey] = msg;
    }
    if (Object.keys(fieldErrors).length > 0) {
      return { fieldErrors, formError: '' };
    }
  }

  const message = String(data?.message || '').trim();
  if (message && Array.isArray(messageMatchers)) {
    for (const matcher of messageMatchers) {
      if (matcher.pattern.test(message)) {
        return {
          fieldErrors: { [matcher.field]: message },
          formError: '',
        };
      }
    }
  }

  return {
    fieldErrors: {},
    formError: message || fallbackMessage,
  };
};
