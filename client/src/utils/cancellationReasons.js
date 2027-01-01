export const CUSTOM_REASON_MIN_LENGTH = 3;
export const CUSTOM_REASON_MAX_LENGTH = 250;

export const POST_ASSIGNMENT_CANCELLATION_REASONS = Object.freeze([
  { code: 'PLANS_CHANGED', label: 'Plans have changed' },
  { code: 'PROVIDER_TAKING_TOO_LONG', label: 'Provider is taking too long' },
  { code: 'BOOKED_BY_MISTAKE', label: 'Booked by mistake' },
  { code: 'SERVICE_NO_LONGER_REQUIRED', label: 'Service no longer required' },
  { code: 'OTHER', label: 'Other' },
]);

const REASON_BY_CODE = new Map(
  POST_ASSIGNMENT_CANCELLATION_REASONS.map((entry) => [entry.code, entry])
);

export const validatePostAssignmentCancellationReason = ({
  reasonCode = '',
  customReason = '',
} = {}) => {
  const cleanCode = String(reasonCode || '').trim().toUpperCase();
  const matched = REASON_BY_CODE.get(cleanCode);
  if (!matched) {
    return {
      valid: false,
      code: 'CANCELLATION_REASON_REQUIRED',
      message: 'Please select a reason for cancelling this booking.',
    };
  }

  const cleanCustom = String(customReason || '').trim();
  if (cleanCode === 'OTHER') {
    if (cleanCustom.length < CUSTOM_REASON_MIN_LENGTH) {
      return {
        valid: false,
        code: 'CUSTOM_REASON_REQUIRED',
        message: `Please enter your cancellation reason (at least ${CUSTOM_REASON_MIN_LENGTH} characters).`,
      };
    }
    if (cleanCustom.length > CUSTOM_REASON_MAX_LENGTH) {
      return {
        valid: false,
        code: 'CUSTOM_REASON_TOO_LONG',
        message: `Cancellation reason must be ${CUSTOM_REASON_MAX_LENGTH} characters or fewer.`,
      };
    }
  }

  return {
    valid: true,
    reasonCode: matched.code,
    reasonLabel: matched.label,
    customReason: cleanCode === 'OTHER' ? cleanCustom : '',
  };
};
