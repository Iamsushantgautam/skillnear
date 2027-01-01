export const PHONE_DIGITS = 10;

/**
 * Clamps user-entered or stored phone numbers to digits only, max 10 digits.
 * Strips Indian country code (+91...) or trunk prefix (0...) when pasting/loading a full number.
 */
export const clampPhoneDigits = (value = '') => {
  const raw = String(value ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (
    digits.length > PHONE_DIGITS &&
    digits.startsWith('91') &&
    (raw.startsWith('+') || digits.length === 12)
  ) {
    return digits.slice(2, 2 + PHONE_DIGITS);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1, 1 + PHONE_DIGITS);
  }
  return digits.slice(0, PHONE_DIGITS);
};
