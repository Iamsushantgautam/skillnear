import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import api from '../../utils/api';
import { LoadingState, ErrorBanner } from '../Feedback';
import './finance.css';

const FinanceModeContext = createContext({ mode: null, gatewayStatus: null });
export const useFinanceMode = () => useContext(FinanceModeContext);

// The gateway configuration is authoritative. Never allow a UI toggle or stale
// URL/session value to mix test and live ledgers.
export const useConfiguredFinanceMode = () => {
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let mounted = true;
    setError('');
    setGatewayStatus(null);
    api.get('/api/admin/billing/settings')
      .then((res) => {
        const status = res.data?.gatewayStatus;
        if (!status) throw new Error('Payment configuration unavailable.');
        if (mounted) setGatewayStatus(status);
      })
      .catch(() => {
        if (mounted) setError('Could not load the payment configuration.');
      });
    return () => { mounted = false; };
  }, [attempt]);

  const mode = gatewayStatus
    ? (gatewayStatus.isTestMode || String(gatewayStatus.mode).toUpperCase() === 'TEST' ? 'TEST' : 'LIVE')
    : null;
  return { mode, gatewayStatus, error, retry };
};

export const FinanceLayout = () => {
  const { mode, gatewayStatus, error, retry } = useConfiguredFinanceMode();
  if (error) return <ErrorBanner message={error} onRetry={retry} />;
  if (!mode) return <LoadingState label="Loading finance configuration." />;

  return (
    <FinanceModeContext.Provider value={{ mode, gatewayStatus }}>
      <div className="page-stack">
        {gatewayStatus?.configured && (
          <div className="fin-env-bar" role="status">
            <span className="fin-env-bar__meta">Razorpay: {mode === 'TEST' ? 'Test credentials (no real payouts)' : 'Live'}</span>
          </div>
        )}
        <Outlet />
      </div>
    </FinanceModeContext.Provider>
  );
};

export default FinanceModeContext;
