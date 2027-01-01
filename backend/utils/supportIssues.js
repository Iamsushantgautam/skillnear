export const SUPPORT_ISSUE_OPTIONS = Object.freeze([
    { code: 'PROVIDER_NOT_ARRIVED', label: 'Provider not arrived' },
    { code: 'SERVICE_QUALITY', label: 'Service quality issue' },
    { code: 'INVOICE_ISSUE', label: 'Invoice issue' },
    { code: 'PAYMENT_OR_REFUND', label: 'Payment or refund issue' },
    { code: 'CANCELLATION_ISSUE', label: 'Cancellation issue' },
    { code: 'INCORRECT_BOOKING_DETAILS', label: 'Incorrect booking details' },
    { code: 'OTHER', label: 'Other issue' },
]);

const ISSUE_BY_CODE = new Map(
    SUPPORT_ISSUE_OPTIONS.map((item) => [item.code, item])
);

export const resolveSupportIssue = (rawCode = '') => {
    const code = String(rawCode || '').trim().toUpperCase();
    return ISSUE_BY_CODE.get(code) || null;
};

export const SUPPORT_MESSAGE_MAX_LENGTH = 2000;
