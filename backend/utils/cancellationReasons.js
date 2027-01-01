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

    const cleanCustom = String(customReason || '').trim().slice(0, CUSTOM_REASON_MAX_LENGTH + 1);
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

const SYSTEM_CANCELLATION_REASON_LABELS = Object.freeze({
    NO_PROVIDER_FOUND: 'No provider found within the search window',
    SEARCH_TIMEOUT: 'Search timed out before a provider accepted',
    OFFER_EXPIRED: 'Offer expired before acceptance',
    PAYMENT_FAILED: 'Payment could not be completed',
    ADMIN_CANCELLED: 'Cancelled by admin',
    SYSTEM_CANCELLED: 'Cancelled automatically by the system',
});

/**
 * Resolves a customer/admin-safe display string for a cancelled booking's reason.
 * Returns '' when an older or pre-assignment booking has no saved reason.
 * Never call for provider-facing APIs, screens, or notifications.
 */
export const resolveCancellationReasonDisplay = ({
    cancellationDetails = null,
    cancellationReason = '',
} = {}) => {
    if (cancellationDetails && typeof cancellationDetails === 'object') {
        const code = String(cancellationDetails.reasonCode || '').trim().toUpperCase();
        const custom = String(cancellationDetails.customReason || '').trim();
        const label = String(cancellationDetails.reasonLabel || '').trim();
        if (code === 'OTHER' && custom) return custom;
        if (label) return label;
        const matched = REASON_BY_CODE.get(code);
        if (matched) return matched.label;
    }

    const rawCode = String(cancellationReason || '').trim().toUpperCase();
    if (!rawCode || rawCode === 'CUSTOMER_CANCELLED') {
        return '';
    }
    return SYSTEM_CANCELLATION_REASON_LABELS[rawCode] || '';
};
