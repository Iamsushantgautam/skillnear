import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { FileBarChart2 } from 'lucide-react';
import AdminLayout from './layouts/AdminLayout';
import Dashboard from './pages/Dashboard';
import Users from './pages/Users';
import AdminShops from './pages/AdminShops';
import AdminServices from './pages/AdminServices';
import { AdminShopPage } from './components/AdminShopModal';
import CatalogManager from './pages/CatalogManager';
import ProviderProfessions from './pages/ProviderProfessions';
import HomeCarousels from './pages/HomeCarousels';
import ProviderApplications from './pages/ProviderApplications';
import ProvidersModeration from './pages/ProvidersModeration';
import Bookings from './pages/Bookings';
import MatchingMonitor from './pages/MatchingMonitor';
import HelpCenter from './pages/HelpCenter';
import { FinanceLayout } from './components/finance/FinanceContext';
import FinanceOverviewPage from './pages/finance/FinanceOverviewPage';
import CustomerPaymentsPage from './pages/finance/CustomerPaymentsPage';
import ProviderSettlementsPage from './pages/finance/ProviderSettlementsPage';
import WithdrawalsPage from './pages/finance/WithdrawalsPage';
import BillingRulesSettingsPage from './pages/finance/BillingRulesSettingsPage';
import FinanceAuditPage from './pages/finance/FinanceAuditPage';
import UserDetails from './pages/UserDetails';
import UserGallery from './pages/UserGallery';
import MediaGallery from './pages/MediaGallery';
import UserTransactions from './pages/UserTransactions';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import useAuthStore from './store/useAuthStore';
import ErrorBoundary from './components/ErrorBoundary';
import DialogProvider, { showToast } from './components/DialogProvider';
import PageHeader from './components/PageHeader';
import { EmptyState } from './components/Feedback';

const ProtectedRoute = ({ children }) => {
  const { user } = useAuthStore();
  if (!user || user.role !== 'admin') {
    return <Navigate to="/login" replace />;
  }
  return children;
};

const ReportsPlaceholder = () => (
  <div className="page-stack">
    <PageHeader
      title="Reports"
      description="Platform dispute and moderation reports will appear here."
    />
    <EmptyState
      icon={<FileBarChart2 size={28} strokeWidth={1.5} />}
      title="Reports are not configured yet"
      description="When user report submissions are connected to the API, this view will list open flags for review."
    />
  </div>
);

const LegacyShopEditRedirect = () => {
  const { shopId } = useParams();
  return <Navigate to={`/shops/${encodeURIComponent(shopId || '')}/edit`} replace />;
};

const LegacyBillingRedirect = () => {
  const [searchParams] = useSearchParams();
  const tab = String(searchParams.get('tab') || '').toLowerCase();
  if (tab === 'rules' || tab === 'settings') return <Navigate to="/finance/rules" replace />;
  if (tab === 'settlements') return <Navigate to="/finance/settlements" replace />;
  if (tab === 'transactions') return <Navigate to="/finance/payments" replace />;
  if (tab === 'audit') return <Navigate to="/finance/audit" replace />;
  return <Navigate to="/finance" replace />;
};

function App() {
  useEffect(() => {
    const onSessionExpired = (event) => {
      const msg =
        event?.detail?.message || 'Your session expired. Please sign in again.';
      showToast({ message: msg, tone: 'error', duration: 5000 });
    };
    window.addEventListener('sn-admin-session-expired', onSessionExpired);
    return () => window.removeEventListener('sn-admin-session-expired', onSessionExpired);
  }, []);

  return (
    <DialogProvider>
      <Router>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="users" element={<Users />} />
          <Route
            path="users/:id"
            element={
              <ErrorBoundary>
                <UserDetails />
              </ErrorBoundary>
            }
          />
          <Route path="users/:id/gallery" element={<UserGallery />} />
          <Route path="gallery" element={<MediaGallery />} />
          <Route path="users/:id/transactions" element={<UserTransactions />} />
          <Route path="shops" element={<AdminShops />} />
          <Route path="shops/new" element={<AdminShopPage />} />
          <Route path="shops/:shopId/edit" element={<AdminShopPage />} />
          <Route path="services" element={<AdminServices />} />
          <Route path="services/shops/new" element={<Navigate to="/shops/new" replace />} />
          <Route path="services/shops/:shopId/edit" element={<LegacyShopEditRedirect />} />
          <Route path="categories" element={<CatalogManager />} />
          <Route path="provider-roles" element={<ProviderProfessions />} />
          <Route path="home-carousels" element={<HomeCarousels />} />
          <Route path="provider-applications" element={<ProviderApplications />} />
          <Route path="providers-moderation" element={<ProvidersModeration />} />
          <Route path="activity" element={<Bookings />} />
          <Route path="matching-monitor" element={<MatchingMonitor />} />
          <Route path="help-center" element={<HelpCenter />} />
          <Route path="finance" element={<FinanceLayout />}>
            <Route index element={<FinanceOverviewPage />} />
            <Route path="payments" element={<CustomerPaymentsPage />} />
            <Route path="settlements" element={<ProviderSettlementsPage />} />
            <Route path="withdrawals" element={<WithdrawalsPage />} />
            <Route path="rules" element={<BillingRulesSettingsPage />} />
            <Route path="audit" element={<FinanceAuditPage />} />
          </Route>
          <Route path="transactions" element={<Navigate to="/finance/payments" replace />} />
          <Route path="billing" element={<LegacyBillingRedirect />} />
          <Route path="reports" element={<ReportsPlaceholder />} />
        </Route>
      </Routes>
    </Router>
    </DialogProvider>
  );
}

export default App;
