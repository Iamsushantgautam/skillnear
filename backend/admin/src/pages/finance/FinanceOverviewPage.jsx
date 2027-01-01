import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../utils/api';
import { formatAdminApiError } from '../../utils/adminErrors';
import PageHeader from '../../components/PageHeader';
import { LoadingState, ErrorBanner } from '../../components/Feedback';
import { useFinanceMode } from '../../components/finance/FinanceContext';
import FinanceSummaryGrid from '../../components/finance/FinanceSummaryGrid';
import { formatInr } from '../../components/finance/financeFormat';

const FinanceOverviewPage = () => {
  const { mode } = useFinanceMode();
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [pendingUtrs, setPendingUtrs] = useState(null);
  const [anomalies, setAnomalies] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/billing/providers', {
        params: { mode, limit: 1 },
      });
      setOverview(data.overview || null);
      setPendingUtrs(data.pendingUtrVerifications || null);
      setAnomalies(data.anomaliesSummary || null);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load finance overview.'));
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  return (
    <div className="page-stack">
      <PageHeader
        title="Finance Overview"
        description="Reconciled summary of customer payments, company earnings, provider dues, and payouts. Gross customer volume is kept separate from company revenue."
      />

      {error && <ErrorBanner message={error} onRetry={loadOverview} />}

      {loading ? (
        <LoadingState label="Loading finance overview…" />
      ) : overview ? (
        <>
          {(pendingUtrs?.totalCount || 0) > 0 && (
            <section className="fin-anomalies" aria-label="Pending UPI UTR verifications">
              <div className="fin-anomaly is-warning" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div>
                  <strong>{pendingUtrs.totalCount} UPI UTR verification request{pendingUtrs.totalCount === 1 ? '' : 's'} awaiting manual review</strong>
                  {pendingUtrs.bookingsCount > 0 && (
                    <span> · {pendingUtrs.bookingsCount} booking{pendingUtrs.bookingsCount === 1 ? '' : 's'} ({formatInr(pendingUtrs.bookingsPaise)})</span>
                  )}
                  {pendingUtrs.settlementsCount > 0 && (
                    <span> · {pendingUtrs.settlementsCount} settlement{pendingUtrs.settlementsCount === 1 ? '' : 's'} ({formatInr(pendingUtrs.settlementsPaise)})</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  {pendingUtrs.bookingsCount > 0 && (
                    <button
                      type="button"
                      className="fin-inline-link"
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 700 }}
                      onClick={() => navigate('/finance/payments?status=pending_verification')}
                    >
                      Verify booking UTRs →
                    </button>
                  )}
                  {pendingUtrs.settlementsCount > 0 && (
                    <button
                      type="button"
                      className="fin-inline-link"
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 700 }}
                      onClick={() => navigate('/finance/settlements?tab=orders&status=PENDING_VERIFICATION')}
                    >
                      Verify settlement UTRs →
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
          <section className="section-block" aria-label="Gross customer payment volume">
            <h2 className="fin-group-label">Gross customer payment volume (not company revenue)</h2>
            <FinanceSummaryGrid
              columns={3}
              label="Customer payment volume"
              items={[
                {
                  key: 'cash',
                  label: 'Total Cash Collected',
                  value: formatInr(overview.totalCashCollectedPaise),
                  sub: 'Paid directly to providers by customers',
                  onClick: () => navigate('/finance/payments?method=CASH&status=paid'),
                },
                {
                  key: 'online',
                  label: 'Total Online Collected',
                  value: formatInr(overview.totalOnlineCollectedPaise),
                  sub: 'Paid online into SkillNear (excludes settlements)',
                  onClick: () => navigate('/finance/payments?method=ONLINE&status=paid'),
                },
                {
                  key: 'total',
                  label: 'Total Collection',
                  value: formatInr(overview.totalCollectionPaise),
                  sub: 'Combined cash + online without duplicates',
                  onClick: () => navigate('/finance/payments?status=paid'),
                },
              ]}
            />
          </section>

          <section className="section-block" aria-label="Company revenue and receivables">
            <h2 className="fin-group-label">Company earnings, receipts &amp; dues</h2>
            <FinanceSummaryGrid
              columns={3}
              label="Company earnings and dues"
              items={[
                {
                  key: 'company-earned',
                  label: 'Total Company Earnings',
                  value: formatInr(overview.totalCompanyEarningsPaise),
                  sub: `Fees ${formatInr(overview.totalCommissionAndFeesPaise)} · Taxes ${formatInr(overview.totalTaxesInCompanyChargesPaise)}`,
                  onClick: () => navigate('/finance/settlements'),
                },
                {
                  key: 'company-received',
                  label: 'Company Amount Received',
                  value: formatInr(overview.companyAmountReceivedPaise),
                  sub: `Online ${formatInr(overview.onlineChargesRetainedPaise)} · Settled ${formatInr(overview.directSettlementsPaidPaise)} · Offsets ${formatInr(overview.priorDuesRecoveredOnlinePaise)}`,
                  tone: 'success',
                  onClick: () => navigate('/finance/settlements?tab=orders'),
                },
                {
                  key: 'dues',
                  label: 'Outstanding Dues',
                  value: formatInr(overview.totalOutstandingDuesPaise),
                  sub: 'Unpaid company charges remaining on cash bookings',
                  tone: overview.totalOutstandingDuesPaise > 0 ? 'warning' : undefined,
                  onClick: () => navigate('/finance/settlements?status=OWING'),
                },
              ]}
            />
          </section>

          <section className="section-block" aria-label="Provider earnings and payouts">
            <h2 className="fin-group-label">Provider balances &amp; withdrawals</h2>
            <FinanceSummaryGrid
              columns={3}
              label="Provider balances"
              items={[
                {
                  key: 'net',
                  label: 'Provider Net Earnings',
                  value: formatInr(overview.totalProviderNetEarningsPaise),
                  sub: `Across ${overview.providerCount} provider${overview.providerCount === 1 ? '' : 's'} after deductions`,
                  onClick: () => navigate('/finance/settlements'),
                },
                {
                  key: 'payout',
                  label: 'Available Payout Balance',
                  value: formatInr(overview.availableProviderPayoutsPaise),
                  sub: `Withdrawn paid: ${formatInr(overview.totalWithdrawnPaidPaise)}`,
                  onClick: () => navigate('/finance/settlements?status=HAS_PAYOUT'),
                },
                {
                  key: 'pending-wd',
                  label: 'Pending Withdrawals',
                  value: formatInr(overview.totalWithdrawnReservedPaise),
                  sub: `${overview.pendingWithdrawalRequestsCount || 0} open request${(overview.pendingWithdrawalRequestsCount || 0) === 1 ? '' : 's'} reserved`,
                  tone: (overview.totalWithdrawnReservedPaise || 0) > 0 ? 'warning' : undefined,
                  onClick: () => navigate('/finance/withdrawals?status=pending'),
                },
              ]}
            />
          </section>

          {(overview.totalTaxesOutsideCompanyDuePaise > 0 ||
            overview.totalOtherChargesOutsideCompanyDuePaise > 0 ||
            overview.totalRoundingOrUnclassifiedPaise !== 0 ||
            overview.totalRefundAdjustmentsPaise > 0 ||
            (anomalies?.totalExcessSettlementCreditsPaise || 0) > 0 ||
            overview.totalRecoverableBalancePaise > 0) && (
            <section className="fin-anomalies" aria-label="Reconciliation notes">
              {overview.totalTaxesOutsideCompanyDuePaise > 0 && (
                <div className="fin-anomaly">
                  <strong>Taxes outside company dues:</strong>{' '}
                  {formatInr(overview.totalTaxesOutsideCompanyDuePaise)} (tracked separately from company profit).
                </div>
              )}
              {overview.totalOtherChargesOutsideCompanyDuePaise > 0 && (
                <div className="fin-anomaly">
                  <strong>Other customer charges:</strong>{' '}
                  {formatInr(overview.totalOtherChargesOutsideCompanyDuePaise)} (not included in provider settlement dues).
                </div>
              )}
              {overview.totalRoundingOrUnclassifiedPaise !== 0 && (
                <div className="fin-anomaly">
                  <strong>Rounding / unclassified delta:</strong>{' '}
                  {formatInr(overview.totalRoundingOrUnclassifiedPaise)}.
                </div>
              )}
              {overview.totalRefundAdjustmentsPaise > 0 && (
                <div className="fin-anomaly">
                  <strong>Refund adjustments:</strong>{' '}
                  {formatInr(overview.totalRefundAdjustmentsPaise)}.
                </div>
              )}
              {overview.totalRecoverableBalancePaise > 0 && (
                <div className="fin-anomaly is-warning">
                  <strong>Recoverable balance:</strong>{' '}
                  {formatInr(overview.totalRecoverableBalancePaise)} across {anomalies?.recoverableBalanceProviders || 0} provider(s) from refunded/deleted bookings after payout.
                </div>
              )}
              {(anomalies?.totalExcessSettlementCreditsPaise || 0) > 0 && (
                <div className="fin-anomaly is-warning">
                  <strong>Excess historical settlement credits:</strong>{' '}
                  {formatInr(anomalies.totalExcessSettlementCreditsPaise)} across{' '}
                  {anomalies.excessSettlementProviders} provider(s).{' '}
                  <button
                    type="button"
                    className="fin-inline-link"
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 600 }}
                    onClick={() => navigate('/finance/settlements?status=ANOMALY')}
                  >
                    Review in Provider Settlements
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
};

export default FinanceOverviewPage;
