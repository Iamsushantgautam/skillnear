/**
 * Shared display formatter for customer-facing cart, checkout, and booking billing labels.
 * Removes percentage annotations while preserving the exact fee/tax/rule name
 * and optional inclusive marker. Leaves invoices (when preserveLabels is true),
 * admin settings, and backend billing calculations untouched.
 */
export const formatCustomerFeeLabel = (rawLabel, { taxInclusion = '' } = {}) => {
  const cleaned = String(rawLabel || '')
    .replace(/\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)/g, '')
    .replace(/\s*[-–—·]\s*\d+(?:\.\d+)?\s*%/g, '')
    .replace(/\s+\d+(?:\.\d+)?\s*%(?=\s|$)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const base = cleaned || 'Fee';
  return String(taxInclusion || '').toUpperCase() === 'INCLUSIVE'
    ? `${base} (incl.)`
    : base;
};

export const formatCustomerFeeLines = (
  feeBreakdown = [],
  { preserveLabels = false } = {}
) => {
  if (!Array.isArray(feeBreakdown) || feeBreakdown.length === 0) return [];
  return feeBreakdown
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => {
      const rawName = String(entry?.label || entry?.name || 'Fee').trim() || 'Fee';
      const isInclusive = String(entry?.taxInclusion || '').toUpperCase() === 'INCLUSIVE';
      const label = preserveLabels
        ? `${rawName}${isInclusive && !rawName.toLowerCase().includes('(incl.') ? ' (incl.)' : ''}`
        : formatCustomerFeeLabel(rawName, { taxInclusion: entry?.taxInclusion });
      return {
        key: entry?.ruleKey || `fee-${idx}`,
        label,
        amount: Math.round(Number(entry?.amountPaise || 0)) / 100,
      };
    });
};

/**
 * Legacy fallback strictly for historical records without a saved feeBreakdown array.
 * Avoids double-counting platformFeePaise when taxPaise already includes it
 * (matching backend bookingPricing.js: tax = exclusiveTax + customerFees) and never
 * merges distinct charges into a combined "Fee / Tax" row.
 */
export const resolveLegacyBookingFeeLines = ({
  subtotalPaise = 0,
  discountPaise = 0,
  platformFeePaise = 0,
  taxPaise = 0,
  totalPaise = 0,
} = {}) => {
  const sub = Math.max(0, Math.round(Number(subtotalPaise || 0)));
  const disc = Math.max(0, Math.round(Number(discountPaise || 0)));
  const pf = Math.max(0, Math.round(Number(platformFeePaise || 0)));
  const tx = Math.max(0, Math.round(Number(taxPaise || 0)));
  const tot = Math.max(0, Math.round(Number(totalPaise || 0)));

  const lines = [];
  const taxIncludesFee = pf > 0 && tx > 0 && Math.abs(sub - disc + tx - tot) <= 2;

  if (pf > 0) {
    lines.push({
      key: 'legacy-platform-fee',
      label: 'Platform fee',
      amount: pf / 100,
    });
  }

  const taxOnlyPaise = taxIncludesFee ? Math.max(0, tx - pf) : tx;
  if (taxOnlyPaise > 0) {
    lines.push({
      key: 'legacy-tax',
      label: 'Tax',
      amount: taxOnlyPaise / 100,
    });
  }

  return lines;
};
