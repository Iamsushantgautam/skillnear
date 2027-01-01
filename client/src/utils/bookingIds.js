/**
 * Canonical display helpers for unique SkillNear booking service IDs and invoice IDs.
 * Prefers server-allocated unique IDs (SN-YYYY-XXXXXXXX / INV-SN-YYYY-XXXXXXXX).
 */

export const getServiceOrderId = (booking) => {
  const clean = String(booking?.serviceOrderId || '').trim().toUpperCase();
  if (clean) return clean;
  const rawId = String(booking?._id || '').trim();
  return rawId ? rawId.slice(-8).toUpperCase() : '';
};

export const getInvoiceId = (booking) => {
  const clean = String(booking?.invoiceNumber || '').trim().toUpperCase();
  if (clean) return clean;
  const orderId = getServiceOrderId(booking);
  return orderId ? `INV-${orderId}` : '';
};

export const getItemServiceId = (item, booking, idx = 0) => {
  const clean = String(item?.serviceItemId || '').trim().toUpperCase();
  if (clean) return clean;
  const orderId = String(booking?.serviceOrderId || '').trim().toUpperCase();
  if (orderId) {
    return `${orderId}-${String(idx + 1).padStart(2, '0')}`;
  }
  return '';
};
