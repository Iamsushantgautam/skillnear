import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import api from '../../utils/api';
import { ErrorBanner } from '../Feedback';
import './finance.css';

const FinanceModeContext = createContext({ mode: 'LIVE', gatewayStatus: null });
export const useFinanceMode = () => useContext(FinanceModeContext);

// Active admin finance always operates strictly on genuine LIVE records.
// Historical test records remain untouched in the database for audit history only.
export const useConfiguredFinanceMode = () => {
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let mounted = true;
    setError('');
    api
      .get('/api/admin/billing/settings')
      .then((res) => {
        if (mounted) setGatewayStatus(res.data?.gatewayStatus || null);
      })
      .catch(() => {
        if (mounted) setError('Could not load the payment configuration.');
      });
    return () => {
      mounted = false;
    };
  }, [attempt]);

  return { mode: 'LIVE', gatewayStatus, error, retry };
};

export const FinanceLayout = () => {
  const { mode, gatewayStatus, error, retry } = useConfiguredFinanceMode();
  if (error) return <ErrorBanner message={error} onRetry={retry} />;

  return (
    <FinanceModeContext.Provider value={{ mode, gatewayStatus }}>
      <div className="page-stack">
        {gatewayStatus && !gatewayStatus.configured && (
          <div className="fin-env-bar" role="alert">
            <span className="fin-env-bar__meta">
              Direct UPI not configured: set <code>UPI_MERCHANT_VPA</code> in backend environment variables to enable UPI QR payments.
            </span>
          </div>
        )}
        <Outlet />
      </div>
    </FinanceModeContext.Provider>
  );
};

export default FinanceModeContext;
