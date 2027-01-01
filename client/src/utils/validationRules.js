/**
 * SkillNear Client Input Validation Rules & Field Limits
 * Synchronized with backend/utils/validationRules.js (single rule contract).
 */

export const FIELD_LIMITS = Object.freeze({
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 80,
  USERNAME_MIN: 3,
  USERNAME_MAX: 40,
  EMAIL_MAX: 254,
  PHONE_DIGITS: 10,
  PASSWORD_MIN: 12,
  PASSWORD_MAX: 128,
  PINCODE_DIGITS: 6,
  LOCATION_NAME_MAX: 100,
  ADDRESS_LINE_MAX: 200,
  LANDMARK_MAX: 150,
  PROFESSIONAL_TITLE_MIN: 2,
  PROFESSIONAL_TITLE_MAX: 100,
  BUSINESS_NAME_MAX: 120,
  PROFESSIONAL_DESC_MIN: 10,
  PROFESSIONAL_DESC_MAX: 1000,
  EXPERIENCE_MIN: 0,
  EXPERIENCE_MAX: 60,
  CATALOG_TITLE_MIN: 2,
  CATALOG_TITLE_MAX: 100,
  SLUG_MIN: 2,
  SLUG_MAX: 100,
  SERVICE_DESC_MAX: 2000,
  SEARCH_QUERY_MAX: 100,
  CUSTOMER_NOTES_MAX: 500,
  REVIEW_TEXT_MIN: 2,
  REVIEW_TEXT_MAX: 1000,
  REVIEW_RATING_MIN: 1,
  REVIEW_RATING_MAX: 5,
  CHAT_MESSAGE_MAX: 2000,
  QUANTITY_MIN: 1,
  QUANTITY_MAX: 20,
  PRICE_MIN_INR: 1,
  PRICE_MAX_INR: 500000,
  HOURLY_RATE_MIN_INR: 50,
  HOURLY_RATE_MAX_INR: 50000,
  WITHDRAWAL_MIN_INR: 1,
  WITHDRAWAL_MAX_INR: 500000,
  OTP_DIGITS: 6,
  PAGE_LIMIT_MAX: 50,
  PROFILE_IMAGE_MAX_BYTES: 5 * 1024 * 1024,
  VERIFICATION_DOC_MAX_BYTES: 10 * 1024 * 1024,
});

const UNICODE_NAME_RE = /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]+$/;
const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
const PINCODE_RE = /^\d{6}$/;
const INR_DECIMAL_RE = /^\d+(?:\.\d{1,2})?$/;

export const normalizeEmail = (value = '') => String(value ?? '').trim().toLowerCase();

export const normalizeIndianPhone = (value = '') => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

/**
 * Clamps user-entered or stored phone numbers to digits only, max 10 digits.
 * Strips Indian country code (+91...) or trunk prefix (0...) when pasting/loading a full number.
 */
export const clampPhoneDigits = (value = '') => {
  const raw = String(value ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (
    digits.length > FIELD_LIMITS.PHONE_DIGITS &&
    digits.startsWith('91') &&
    (raw.startsWith('+') || digits.length === 12)
  ) {
    return digits.slice(2, 2 + FIELD_LIMITS.PHONE_DIGITS);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1, 1 + FIELD_LIMITS.PHONE_DIGITS);
  }
  return digits.slice(0, FIELD_LIMITS.PHONE_DIGITS);
};

export const formatIndianPhoneE164 = (value = '') => {
  const ten = normalizeIndianPhone(value);
  return INDIAN_MOBILE_RE.test(ten) ? `+91${ten}` : '';
};

export const validateFullName = (value, { required = true, label = 'Full name' } = {}) => {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return required ? `${label} is required.` : null;
  if (clean.length < FIELD_LIMITS.FULL_NAME_MIN) {
    return `${label} must be at least ${FIELD_LIMITS.FULL_NAME_MIN} characters.`;
  }
  if (clean.length > FIELD_LIMITS.FULL_NAME_MAX) {
    return `${label} must be at most ${FIELD_LIMITS.FULL_NAME_MAX} characters.`;
  }
  if (!UNICODE_NAME_RE.test(clean)) {
    return `${label} may only contain letters, spaces, apostrophes, and hyphens.`;
  }
  return null;
};

export const validateEmail = (value, { required = true } = {}) => {
  const clean = normalizeEmail(value);
  if (!clean) return required ? 'Email address is required.' : null;
  if (clean.length > FIELD_LIMITS.EMAIL_MAX) {
    return `Email address must be at most ${FIELD_LIMITS.EMAIL_MAX} characters.`;
  }
  if (!EMAIL_RE.test(clean)) return 'Enter a valid email address.';
  return null;
};

export const validateIndianPhone = (value, { required = true } = {}) => {
  const raw = String(value ?? '').trim();
  if (!raw) return required ? 'Mobile number is required.' : null;
  if (!INDIAN_MOBILE_RE.test(normalizeIndianPhone(raw))) {
    return 'Enter a valid 10-digit Indian mobile number.';
  }
  return null;
};

export const validatePassword = (value, { required = true, enforceStrongLength = true } = {}) => {
  const raw = typeof value === 'string' ? value : '';
  if (!raw) return required ? 'Password is required.' : null;
  if (raw.length > FIELD_LIMITS.PASSWORD_MAX) {
    return `Password must be at most ${FIELD_LIMITS.PASSWORD_MAX} characters.`;
  }
  if (enforceStrongLength && raw.length < FIELD_LIMITS.PASSWORD_MIN) {
    return `Password must be at least ${FIELD_LIMITS.PASSWORD_MIN} characters (spaces and passphrases allowed).`;
  }
  return null;
};

export const validateUsername = (value, { required = false } = {}) => {
  const clean = String(value ?? '').trim();
  if (!clean) return required ? 'Username is required.' : null;
  if (clean.length < FIELD_LIMITS.USERNAME_MIN || clean.length > FIELD_LIMITS.USERNAME_MAX) {
    return `Username must be ${FIELD_LIMITS.USERNAME_MIN}–${FIELD_LIMITS.USERNAME_MAX} characters.`;
  }
  if (!USERNAME_RE.test(clean)) {
    return 'Username may only contain letters, numbers, dots, underscores, and hyphens.';
  }
  return null;
};

export const validatePincode = (value, { required = true, lucknowOnly = false } = {}) => {
  const clean = String(value ?? '').trim();
  if (!clean) return required ? 'PIN code is required.' : null;
  if (!PINCODE_RE.test(clean)) return 'Enter a valid 6-digit PIN code.';
  if (lucknowOnly && !clean.startsWith('226')) {
    return 'Currently accepting Lucknow PIN codes only (226xxx).';
  }
  return null;
};

export const validateTextLength = (
  value,
  { label = 'Field', required = false, min = 0, max = 500 } = {}
) => {
  const clean = String(value ?? '').trim();
  if (!clean) return required ? `${label} is required.` : null;
  if (clean.length < min) return `${label} must be at least ${min} characters.`;
  if (clean.length > max) return `${label} must be at most ${max} characters.`;
  return null;
};

export const validateNumberRange = (
  value,
  { label = 'Value', required = true, min = 0, max = 1000000, integer = false } = {}
) => {
  if (value === undefined || value === null || value === '') {
    return required ? `${label} is required.` : null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return `${label} must be a valid number.`;
  if (integer && !Number.isInteger(num)) return `${label} must be a whole number.`;
  if (num < min) return `${label} must be at least ${min}.`;
  if (num > max) return `${label} must be at most ${max}.`;
  return null;
};

export const validateInrAmount = (
  value,
  { label = 'Amount', required = true, min = FIELD_LIMITS.PRICE_MIN_INR, max = FIELD_LIMITS.PRICE_MAX_INR } = {}
) => {
  if (value === undefined || value === null || value === '') {
    return required ? `${label} is required.` : null;
  }
  const str = String(value).trim();
  if (!INR_DECIMAL_RE.test(str)) {
    return `${label} must be a positive INR amount with up to 2 decimal places.`;
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < min || num > max) {
    return `${label} must be between ₹${min} and ₹${max}.`;
  }
  return null;
};

export const validateOtp = (value, digits = FIELD_LIMITS.OTP_DIGITS) => {
  const clean = String(value ?? '').trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(clean)) {
    return `Enter the exact ${digits}-digit code.`;
  }
  return null;
};

export const DOCUMENT_ID_SPECS = Object.freeze({
  aadhaar: {
    maxLength: 12,
    inputMode: 'numeric',
    placeholder: '12-digit Aadhaar (e.g. 123456789012)',
    hint: '12 digits only (stored masked)',
  },
  pan: {
    maxLength: 10,
    inputMode: 'text',
    placeholder: 'e.g. ABCDE1234F',
    hint: '5 letters + 4 digits + 1 letter',
  },
  voter_id: {
    maxLength: 10,
    inputMode: 'text',
    placeholder: 'e.g. ABC1234567',
    hint: '3 letters + 7 digits',
  },
  driving_licence: {
    maxLength: 20,
    inputMode: 'text',
    placeholder: 'e.g. UP3220190012345',
    hint: '8–20 letters/digits only',
  },
  skill_certificate: {
    maxLength: 30,
    inputMode: 'text',
    placeholder: 'e.g. ITI-2024-12345',
    hint: '4–30 letters/digits (- or / allowed)',
  },
  supporting_document: {
    maxLength: 30,
    inputMode: 'text',
    placeholder: 'e.g. DOC-2024-12345',
    hint: '4–30 letters/digits (- or / allowed)',
  },
});

export const sanitizeDocumentIdInput = (docType, rawValue = '') => {
  const str = String(rawValue ?? '').toUpperCase();
  const spec = DOCUMENT_ID_SPECS[docType] || DOCUMENT_ID_SPECS.supporting_document;
  if (docType === 'aadhaar') {
    return str.replace(/\D/g, '').slice(0, spec.maxLength);
  }
  if (docType === 'pan' || docType === 'voter_id' || docType === 'driving_licence') {
    return str.replace(/[^A-Z0-9]/g, '').slice(0, spec.maxLength);
  }
  return str.replace(/[^A-Z0-9/-]/g, '').slice(0, spec.maxLength);
};

export const validateDocumentIdFormat = (docType, rawValue = '') => {
  const trimmed = String(rawValue ?? '').trim().toUpperCase();
  if (!trimmed) return null;
  if (docType === 'aadhaar') {
    const clean = trimmed.replace(/[\s-]/g, '');
    if (/[^\d\s-]/.test(trimmed) || !/^\d{12}$/.test(clean)) {
      return 'Aadhaar number must be exactly 12 digits (stored masked only).';
    }
    return null;
  }
  if (docType === 'pan') {
    const clean = trimmed.replace(/[\s-]/g, '');
    if (/[^A-Z0-9\s-]/.test(trimmed) || !/^[A-Z]{5}\d{4}[A-Z]$/.test(clean)) {
      return 'Enter a valid 10-character PAN format (e.g. ABCDE1234F).';
    }
    return null;
  }
  if (docType === 'voter_id') {
    const clean = trimmed.replace(/[\s-]/g, '');
    if (/[^A-Z0-9\s-]/.test(trimmed) || !/^[A-Z]{3}\d{7}$/.test(clean)) {
      return 'Enter a valid Voter ID format (3 letters + 7 digits, e.g. ABC1234567).';
    }
    return null;
  }
  if (docType === 'driving_licence') {
    const clean = trimmed.replace(/[\s-]/g, '');
    if (/[^A-Z0-9\s-]/.test(trimmed) || !/^[A-Z0-9]{8,20}$/.test(clean)) {
      return 'Enter a valid Driving Licence number (8–20 letters/digits only).';
    }
    return null;
  }
  if (!/^[A-Z0-9][A-Z0-9/-]{2,28}[A-Z0-9]$/.test(trimmed)) {
    return 'Document ID must be 4–30 characters using only letters, digits, hyphens (-), or slashes (/).';
  }
  return null;
};

export const validateUploadFile = (
  file,
  {
    allowedTypes = ['image/jpeg', 'image/png', 'image/webp'],
    maxBytes = FIELD_LIMITS.PROFILE_IMAGE_MAX_BYTES,
  } = {}
) => {
  if (!file) return 'Please choose a file.';
  if (!allowedTypes.includes(file.type)) {
    return allowedTypes.includes('application/pdf')
      ? 'Only PDF, JPG, PNG, and WebP files are allowed.'
      : 'Only JPG, PNG, and WebP images are allowed.';
  }
  if (file.size === 0) return 'Selected file is empty.';
  if (file.size > maxBytes) {
    return `File exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`;
  }
  return null;
};

export const collectErrors = (checks = {}) => {
  const errors = {};
  for (const [field, message] of Object.entries(checks)) {
    if (message) errors[field] = message;
  }
  return errors;
};

export const focusFirstInvalidField = (errors = {}, fieldIdMap = {}) => {
  const firstKey = Object.keys(errors || {}).find((k) => Boolean(errors[k]));
  if (!firstKey) return;
  const targetId = fieldIdMap[firstKey] || firstKey;
  const el = document.getElementById(targetId) || document.querySelector(`[name="${firstKey}"]`);
  if (!el) return;
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  window.requestAnimationFrame(() => el.focus?.({ preventScroll: true }));
};
