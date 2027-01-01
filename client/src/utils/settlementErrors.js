export const isSettlementRequiredError = (err) => {
  const data = err?.response?.data;
  const status = err?.response?.status;
  return data?.code === 'SETTLEMENT_REQUIRED' || status === 402;
};

export const extractSettlementErrorPayload = (err) => {
  const data = err?.response?.data || {};
  return {
    code: data.code || 'SETTLEMENT_REQUIRED',
    message:
      data.message ||
      'New bookings temporarily paused. Clear your required dues to start accepting new services again.',
    outstandingDue: Number(data.outstandingDue ?? (data.outstandingDuePaise || 0) / 100),
    limit: Number(data.limit ?? (data.maxOutstandingDuePaise || 0) / 100),
    redirectTo: data.redirectTo || '/payments?section=settlement',
  };
};
