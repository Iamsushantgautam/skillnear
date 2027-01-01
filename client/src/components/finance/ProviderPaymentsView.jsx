import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Download, AlertTriangle, ArrowUpRight, Wallet, Receipt, CheckCircle2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { acquireSocket, releaseSocket } from '../../utils/socket';
import { formatDateTime } from '../../utils/bookingTime';
import { formatCustomerFeeLabel } from '../../utils/billingLabels';
import { loadRazorpayCheckoutScript } from '../../utils/razorpayCheckout';
import Button from '../ui/Button';
import StatusBadge from '../dashboard/shared/StatusBadge';
import { LoadingBoundary, SkeletonButton, SkeletonText } from '../ui/Skeleton';
import '../../styles/ProviderPaymentsView.css';

const formatRs = (paise) =>
  `₹${(Number(paise || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const buildStableSettlementKey = (providerId, amountPaise, outstandingPaise) =>
  `stl:${providerId || 'me'}:${amountPaise}:${outstandingPaise}`;

const FinanceStatementSkeletonRows = ({ count = 3 }) => (
  <div className="pf-rows">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className="pf-row">
        <div className="pf-row__main" style={{ flex: 1, minWidth: 0 }}>
          <SkeletonText loading width="58%" height={14} />
          <SkeletonText loading width="78%" height={12} />
        </div>
        <div className="pf-row__right"><SkeletonText loading width={72} height={16} /></div>
      </div>
    ))}
  </div>
);

const ProviderPaymentsView = ({
  networkOnline = true,
  withdrawals = [],
  withdrawalsLoading = false,
  onRefreshWithdrawals,
  onOpenWithdraw,
  onCancelWithdrawal,
  onReturnToRequests,
  highlightSettlement = false,
  refreshSignal = 0,
}) => {
  const user = useAuthStore((s) => s.user);
  const [summary, setSummary] = useState(null);
  const [serverMode, setServerMode] = useState('LIVE');
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const [history, setHistory] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subTab, setSubTab] = useState(highlightSettlement ? 'dues' : 'history');

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payMode, setPayMode] = useState('FULL');
  const [partialAmountInr, setPartialAmountInr] = useState('');
  const [paying, setPaying] = useState(false);
  const [activeOrder, setActiveOrder] = useState(null); // { settlement, order }
  const [cancellingOrderId, setCancellingOrderId] = useState('');
  const [restoredBanner, setRestoredBanner] = useState(false);
  const wasBlockedRef = useRef(false);

  const loadFinance = useCallback(async () => {
    setError('');
    try {
      const [sumRes, histRes, stlRes] = await Promise.all([
        api.get('/api/billing/provider/summary'),
        api.get('/api/billing/provider/history', { params: { limit: 30 } }),
        api.get('/api/billing/provider/settlements', { params: { limit: 20 } }),
      ]);
      const nextSum = sumRes.data?.summary || null;
      const nextMode = sumRes.data?.ledgerMode === 'TEST' ? 'TEST' : 'LIVE';
      if (nextMode === 'LIVE' && wasBlockedRef.current && nextSum && !nextSum.restriction?.isBlocked) {
        setRestoredBanner(true);
      }
      if (nextMode === 'LIVE') {
        wasBlockedRef.current = Boolean(nextSum?.restriction?.isBlocked);
      }
      setServerMode(nextMode);
      setSummary(nextSum);
      setGatewayStatus(sumRes.data?.gatewayStatus || null);
      setHistory(Array.isArray(histRes.data?.items) ? histRes.data.items : []);
      setSettlements(Array.isArray(stlRes.data?.settlements) ? stlRes.data.settlements : []);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load payment details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    loadFinance();
  }, [loadFinance]);

  useEffect(() => {
    if (refreshSignal > 0) loadFinance();
  }, [refreshSignal, loadFinance]);

  useEffect(() => {
    if (!user?._id) return undefined;
    const socket = acquireSocket(user._id);
    if (!socket) return undefined;
    const refresh = () => { loadFinance(); onRefreshWithdrawals?.(); };
    window.addEventListener('focus', refresh);
    socket.on('connect', refresh);
    socket.on('settlementUpdated', refresh);
    socket.on('billingSettingsUpdated', refresh);
    socket.on('bookingDeleted', refresh);
    socket.on('bookingArchived', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      socket.off('connect', refresh);
      socket.off('settlementUpdated', refresh);
      socket.off('billingSettingsUpdated', refresh);
      socket.off('bookingDeleted', refresh);
      socket.off('bookingArchived', refresh);
      releaseSocket();
    };
  }, [user?._id, loadFinance, onRefreshWithdrawals]);

  useEffect(() => {
    if (highlightSettlement) setSubTab('dues');
  }, [highlightSettlement]);

  const openActiveSettlement = useMemo(() => {
    const now = Date.now();
    return (
      settlements.find(
        (s) =>
          ['CREATED', 'PENDING'].includes(s.status) &&
          (!s.expiresAt || new Date(s.expiresAt).getTime() > now)
      ) || null
    );
  }, [settlements]);

  const handleOpenPayNow = (resumeSettlement = null) => {
    if (!summary || summary.outstandingDuePaise <= 0) return;
    if (resumeSettlement) {
      setActiveOrder({ settlement: resumeSettlement, order: null });
      setPayMode(resumeSettlement.settlementType === 'PARTIAL' ? 'PARTIAL' : 'FULL');
      setPartialAmountInr((resumeSettlement.amountPaise / 100).toFixed(2));
      setPayModalOpen(true);
      return;
    }
    if (openActiveSettlement) {
      setActiveOrder({ settlement: openActiveSettlement, order: null });
      setPayMode(openActiveSettlement.settlementType === 'PARTIAL' ? 'PARTIAL' : 'FULL');
      setPartialAmountInr((openActiveSettlement.amountPaise / 100).toFixed(2));
      setPayModalOpen(true);
      return;
    }
    setActiveOrder(null);
    setPayMode('FULL');
    setPartialAmountInr((summary.outstandingDuePaise / 100).toFixed(2));
    setPayModalOpen(true);
  };

  const openRazorpayCheckout = (order, settlement) =>
    loadRazorpayCheckoutScript().then((loaded) => {
      if (!loaded || !window.Razorpay) {
        toast.error('Could not load Razorpay Checkout. Check your internet connection.');
        return;
      }
      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency || 'INR',
        name: 'SkillNear',
        description: `Settlement ${settlement?.settlementNumber || ''}`,
        order_id: order.gatewayOrderId,
        prefill: {
          name: user?.fullName || user?.name || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        theme: { color: '#0f0f0f' },
        handler: async (resp) => {
          try {
            const verifyRes = await api.post('/api/billing/provider/settlements/verify', {
              gatewayOrderId: resp.razorpay_order_id,
              gatewayPaymentId: resp.razorpay_payment_id,
              gatewaySignature: resp.razorpay_signature,
            });
            toast.success(
              verifyRes.data?.summary?.restriction?.isBlocked
                ? 'Payment verified. Remaining dues updated.'
                : 'Payment verified! New bookings are restored.'
            );
            setActiveOrder(null);
            setPayModalOpen(false);
            await loadFinance();
          } catch (verErr) {
            toast.error(verErr?.response?.data?.message || 'Payment verification failed.');
          }
        },
      });
      rzp.on('payment.failed', (fail) => {
        toast.error(fail?.error?.description || 'Payment failed. Dues were not updated.');
      });
      rzp.open();
    });

  const handleSubmitSettlement = async (e) => {
    e.preventDefault();
    if (!summary || paying || !networkOnline) return;
    const outstanding = summary.outstandingDuePaise;
    const amountPaise =
      payMode === 'PARTIAL'
        ? Math.round(Number(partialAmountInr) * 100)
        : outstanding;

    if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > outstanding) {
      toast.error(`Enter a valid amount up to ${formatRs(outstanding)}.`);
      return;
    }

    setPaying(true);
    try {
      const idempotencyKey = buildStableSettlementKey(
        user?._id,
        amountPaise,
        outstanding
      );

      const { data } = await api.post('/api/billing/provider/settlements/create-order', {
        amountPaise,
        idempotencyKey,
      });

      const order = data.order;
      const settlement = data.settlement;
      if (!settlement) {
        toast.error('Order could not be initialized. Check payment gateway configuration.');
        return;
      }

      if (data.reused && settlement.status === 'PAID') {
        toast.success('This settlement order is already paid.');
        setActiveOrder(null);
        setPayModalOpen(false);
        await loadFinance();
        return;
      }

      if (order?.gateway === 'RAZORPAY') {
        await openRazorpayCheckout(order, settlement);
        await loadFinance();
      } else {
        toast.error('Razorpay credentials are not configured on this server for this mode.');
        setActiveOrder({ settlement, order });
        await loadFinance();
      }
    } catch (err) {
      const existingActive = err?.response?.data?.activeSettlement;
      if (existingActive) {
        setActiveOrder({ settlement: existingActive, order: null });
      }
      toast.error(err?.response?.data?.message || 'Could not start settlement payment.');
    } finally {
      setPaying(false);
    }
  };

  const handleCancelOrder = async (settlementId) => {
    if (!settlementId || cancellingOrderId) return;
    setCancellingOrderId(settlementId);
    try {
      await api.post(`/api/billing/provider/settlements/${settlementId}/cancel`);
      toast.success('Pending settlement order cancelled.');
      if (activeOrder?.settlement?._id === settlementId) {
        setActiveOrder(null);
      }
      await loadFinance();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not cancel order.');
    } finally {
      setCancellingOrderId('');
    }
  };

  const handleDownloadReceipt = async (settlementId, receiptNo) => {
    try {
      const res = await api.get(`/api/billing/settlements/${settlementId}/receipt/pdf`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `receipt-${receiptNo || settlementId}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not download settlement receipt.');
    }
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading payments and settlements" className="pf-wrap">
        <section className="pf-kpi-grid" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <div className="pf-kpi" key={index}>
              <SkeletonText loading width="80%" height={12} />
              <SkeletonText loading width="68%" height={26} />
              <SkeletonText loading width="94%" height={12} />
            </div>
          ))}
        </section>
        <section className="pf-section" aria-hidden="true">
          <div className="pf-section__head">
            <div style={{ flex: 1, minWidth: 0 }}>
              <SkeletonText loading width="70%" height={16} />
              <SkeletonText loading width="94%" height={12} />
            </div>
            <SkeletonButton loading width={98} height={34} />
          </div>
        </section>
        <div className="pf-tabs" aria-hidden="true">
          {[120, 120, 145, 100].map((width, index) => (
            <SkeletonButton key={index} loading width={width} height={36} />
          ))}
        </div>
        <section className="pf-section" aria-hidden="true">
          <SkeletonText loading width="45%" height={16} />
          <FinanceStatementSkeletonRows />
        </section>
      </LoadingBoundary>
    );
  }

  const outstanding = summary?.outstandingDuePaise || 0;
  const maxLimit = summary?.restriction?.maxLimitPaise || 0;
  const isTestEnv = serverMode === 'TEST';
  const isBlocked = !isTestEnv && Boolean(summary?.restriction?.isBlocked);
  const isWarning = !isTestEnv && Boolean(summary?.restriction?.isWarning);
  const dueBreakdown = Array.isArray(summary?.dueBreakdown) ? summary.dueBreakdown : [];
  const onlineBalance = summary?.availableOnlineWithdrawalPaise || 0;
  const reservedWd = summary?.withdrawnReservedPaise || 0;
  const paidWd = summary?.withdrawnPaidPaise || 0;
  const canPayInCurrentMode = Boolean(
    gatewayStatus?.configured && gatewayStatus?.mode === serverMode
  );

  return (
    <div className="pf-wrap">
      {error && (
        <div className="pf-alert">
          <p className="pf-alert__desc" style={{ color: '#991b1b' }}>{error}</p>
          <div>
            <Button size="sm" variant="outline" onClick={() => { setLoading(true); loadFinance(); }}>Retry</Button>
          </div>
        </div>
      )}

      {restoredBanner && !isBlocked && !isTestEnv && (
        <div className="pf-alert" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <h3 className="pf-alert__title">New bookings restored</h3>
          </div>
          <p className="pf-alert__desc">
            Your settlement is verified and your balance is below the limit. Return to available requests to accept jobs.
          </p>
          {onReturnToRequests && (
            <div>
              <Button size="sm" variant="primary" onClick={onReturnToRequests}>
                View Requests
              </Button>
            </div>
          )}
        </div>
      )}

      {isBlocked && (
        <section className="pf-alert" role="alert" aria-label="Settlement required">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} aria-hidden="true" />
            <h3 className="pf-alert__title">New bookings temporarily paused</h3>
          </div>
          <div className="pf-alert__meta">
            <span>Your outstanding dues: <strong>{formatRs(outstanding)}</strong></span>
            <span>Your allowed limit: <strong>{formatRs(maxLimit)}</strong></span>
          </div>
          <p className="pf-alert__desc">
            Clear your required dues to start accepting new services again.
          </p>
          <div>
            <Button size="sm" variant="primary" disabled={!networkOnline} onClick={() => handleOpenPayNow()}>
              {openActiveSettlement ? 'Resume Payment' : 'Pay Now'}
            </Button>
          </div>
        </section>
      )}

      {isWarning && !isBlocked && (
        <section className="pf-alert pf-alert--warn" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <strong style={{ fontSize: 14 }}>Approaching settlement limit</strong>
          </div>
          <p className="pf-alert__desc">
            Outstanding dues: {formatRs(outstanding)} of {formatRs(maxLimit)} allowed limit. Settle soon to avoid paused acceptance.
          </p>
          <div>
            <Button size="sm" variant="outline" onClick={() => handleOpenPayNow()}>
              {openActiveSettlement ? 'Resume Payment' : 'Pay Now'}
            </Button>
          </div>
        </section>
      )}

      {/* Primary Financial Summaries (ledger-sourced) */}
      <section className="pf-kpi-grid" aria-label="Primary financial summary">
        <div className="pf-kpi">
          <span className="pf-kpi__label">Cash Collected</span>
          <span className="pf-kpi__value">{formatRs(summary?.cashCollectedPaise || 0)}</span>
          <span className="pf-kpi__sub">Received directly from customers</span>
        </div>

        <div className="pf-kpi">
          <span className="pf-kpi__label">Online Collected</span>
          <span className="pf-kpi__value">{formatRs(summary?.onlineCollectedPaise || 0)}</span>
          <span className="pf-kpi__sub">Paid by customers into SkillNear</span>
        </div>

        <div className="pf-kpi">
          <span className="pf-kpi__label">Total Net Earnings</span>
          <span className="pf-kpi__value">{formatRs(summary?.netEarningsPaise || 0)}</span>
          <span className="pf-kpi__sub">Cash + online after deductions</span>
        </div>

        <div className="pf-kpi">
          <span className="pf-kpi__label">Paid to SkillNear</span>
          <span className="pf-kpi__value">{formatRs(summary?.companyAmountReceivedPaise ?? summary?.settlementsPaidPaise ?? 0)}</span>
          <span className="pf-kpi__sub">
            {(summary?.priorDuesRecoveredOnlinePaise || 0) > 0
              ? `Includes ${formatRs(summary.priorDuesRecoveredOnlinePaise)} old dues recovered`
              : 'Retained online + settlements'}
          </span>
        </div>

        <div className={`pf-kpi${outstanding > 0 ? ' pf-kpi--dark' : ''}`}>
          <span className="pf-kpi__label">Outstanding Dues</span>
          <span className="pf-kpi__value">{formatRs(outstanding)}</span>
          {outstanding > 0 ? (
            <button
              type="button"
              className="sn-btn sn-btn--sm"
              style={{
                background: '#ffffff',
                color: '#0f0f0f',
                marginTop: 6,
                alignSelf: 'flex-start',
              }}
              disabled={!networkOnline}
              onClick={() => handleOpenPayNow()}
            >
              {openActiveSettlement ? 'Resume Payment' : 'Pay Now'}
            </button>
          ) : (
            <span className="pf-kpi__sub">All dues settled</span>
          )}
        </div>
      </section>

      {/* Separate Available Online Payout Balance */}
      <section className="pf-section" aria-label="Available online payout balance">
        <div className="pf-section__head">
          <div>
            <h3 className="pf-section__title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Wallet size={15} aria-hidden="true" /> Available Online Payout Balance
            </h3>
            <span className="pf-row__sub">
              Withdrawable online balance after retained charges and prior due offsets. Cash collected is never withdrawable.
            </span>
            {(reservedWd > 0 || paidWd > 0) && (
              <span className="pf-row__sub" style={{ display: 'block', marginTop: 4 }}>
                {reservedWd > 0 ? `Reserved pending withdrawals: ${formatRs(reservedWd)}` : ''}
                {reservedWd > 0 && paidWd > 0 ? ' · ' : ''}
                {paidWd > 0 ? `Total withdrawn: ${formatRs(paidWd)}` : ''}
              </span>
            )}
            {(summary?.recoverableBalancePaise || 0) > 0 && (
              <span className="pf-row__sub" style={{ display: 'block', marginTop: 4, color: '#92400e', fontWeight: 600 }}>
                Recoverable balance: {formatRs(summary.recoverableBalancePaise)} (from deleted/refunded booking; completed payouts are preserved)
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>
              {formatRs(onlineBalance)}
            </strong>
            {onOpenWithdraw && (
              <Button
                size="sm"
                variant="outline"
                disabled={!networkOnline || onlineBalance <= 0}
                icon={<ArrowUpRight size={14} aria-hidden="true" />}
                onClick={() => onOpenWithdraw(onlineBalance / 100, serverMode)}
              >
                Withdraw
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Active Reserved Settlement Banner */}
      {openActiveSettlement && (
        <section className="pf-section" aria-label="Pending settlement order">
          <div className="pf-section__head">
            <div>
              <strong style={{ fontSize: 13.5 }}>
                Pending order {openActiveSettlement.settlementNumber} · {formatRs(openActiveSettlement.amountPaise)}
              </strong>
              <span className="pf-row__sub" style={{ display: 'block' }}>
                Dues are not reduced until payment is verified.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                size="sm"
                variant="primary"
                disabled={!networkOnline}
                onClick={() => handleOpenPayNow(openActiveSettlement)}
              >
                Resume
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={cancellingOrderId === openActiveSettlement._id}
                onClick={() => handleCancelOrder(openActiveSettlement._id)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Navigation Tabs */}
      <div className="pf-tabs" role="tablist" aria-label="Payment details">
        {[
          { key: 'dues', label: 'Settlement Dues' },
          { key: 'history', label: 'Booking History' },
          { key: 'settlements', label: 'Settlement Payments' },
          { key: 'withdrawals', label: 'Withdrawals' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={subTab === t.key}
            className={`pf-tab${subTab === t.key ? ' is-active' : ''}`}
            onClick={() => setSubTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'dues' && (
        <section className="pf-section" aria-label="Company settlement breakdown">
          <div className="pf-section__head">
            <h3 className="pf-section__title">Amounts owed to SkillNear</h3>
            {outstanding > 0 && (
              <Button size="sm" variant="primary" disabled={!networkOnline} onClick={() => handleOpenPayNow()}>
                {openActiveSettlement ? 'Resume Payment' : `Pay Now (${formatRs(outstanding)})`}
              </Button>
            )}
          </div>
          {dueBreakdown.length === 0 && (summary?.companyDuesAccruedPaise || 0) === 0 ? (
            <p className="pf-row__sub">No company settlement charges accrued yet.</p>
          ) : (
            <div className="pf-rows">
              {dueBreakdown.map((item) => (
                <div key={item.ruleKey} className="pf-row">
                  <div className="pf-row__main">
                    <span className="pf-row__title">{formatCustomerFeeLabel(item.ruleName)}</span>
                    <span className="pf-row__sub">
                      {item.type.replace(/_/g, ' ')}
                      {item.remittedBy === 'COMPANY' ? ' · Company remittance' : ''}
                    </span>
                  </div>
                  <div className="pf-row__right">
                    <strong>{formatRs(item.amountPaise)}</strong>
                  </div>
                </div>
              ))}
              <div className="pf-row">
                <span className="pf-row__sub">Settlements paid &amp; online dues recovered</span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                  − {formatRs(summary?.companyDuesSettledPaise || 0)}
                </strong>
              </div>
              <div className="pf-row">
                <strong>Remaining due</strong>
                <strong style={{ fontSize: 16, fontVariantNumeric: 'tabular-nums' }}>
                  {formatRs(outstanding)}
                </strong>
              </div>
            </div>
          )}
        </section>
      )}

      {subTab === 'history' && (
        <section className="pf-section" aria-label="Booking-wise payment history">
          <h3 className="pf-section__title">Booking-wise Payment History</h3>
          {history.length === 0 ? (
            <p className="pf-row__sub">Completed verified bookings recorded in your ledger will appear here.</p>
          ) : (
            <div className="pf-rows">
              {history.map((row) => (
                <div key={row._id} className="pf-row">
                  <div className="pf-row__main">
                    <span className="pf-row__title">
                      ID: {row.serviceId || String(row._id).slice(-8).toUpperCase()}
                    </span>
                    <span className="pf-row__sub">
                      {row.date ? formatDateTime(row.date) : 'Unavailable'} · {row.paymentMethod}
                      {' · '}Collected {formatRs(row.collectedPaise)}
                    </span>
                    <span className="pf-row__sub">
                      {row.paymentMethod === 'Online' ? (
                        <>
                          Charges retained: {formatRs(row.companyChargesRetainedPaise || 0)}
                          {(row.otherChargesPaise || 0) > 0
                            ? ` · Other charges: ${formatRs(row.otherChargesPaise)}`
                            : ''}
                          {(row.priorDuesRecoveredPaise || 0) > 0
                            ? ` · Old dues recovered: ${formatRs(row.priorDuesRecoveredPaise)}`
                            : ''}
                          {` · Payout credited: ${formatRs(row.onlinePayoutCreditedPaise || 0)}`}
                        </>
                      ) : row.companyDuePaise > 0 ? (
                        `Due accrued: ${formatRs(row.companyDuePaise)}`
                      ) : (
                        'Settled'
                      )}
                    </span>
                  </div>
                  <div className="pf-row__right">
                    <strong>{formatRs(row.netEarningsPaise)}</strong>
                    <div style={{ fontSize: 11, color: '#6b7280' }}>Net earnings</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'settlements' && (
        <section className="pf-section" aria-label="Settlement payment history">
          <h3 className="pf-section__title">Settlement Payments &amp; Receipts</h3>
          {settlements.length === 0 ? (
            <p className="pf-row__sub">
              <Receipt size={14} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} aria-hidden="true" />
              No settlement payments submitted yet.
            </p>
          ) : (
            <div className="pf-rows">
              {settlements.map((s) => (
                <div key={s._id} className="pf-row">
                  <div className="pf-row__main">
                    <span className="pf-row__title">{s.settlementNumber}</span>
                    <span className="pf-row__sub">
                      {formatDateTime(s.paidAt || s.createdAt)} · {s.settlementType}
                      {s.receiptNumber ? ` · ${s.receiptNumber}` : ''}
                      {s.failureReason && s.status !== 'PAID' ? ` · ${s.failureReason}` : ''}
                    </span>
                  </div>
                  <div className="pf-row__right" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <strong>{formatRs(s.amountPaise)}</strong>
                    <StatusBadge
                      status={s.status === 'PAID' ? 'paid' : ['FAILED', 'EXPIRED', 'CANCELLED'].includes(s.status) ? 'rejected' : 'pending'}
                      label={s.status}
                    />
                    {s.status === 'PAID' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Download size={13} aria-hidden="true" />}
                        onClick={() => handleDownloadReceipt(s._id, s.receiptNumber)}
                      >
                        Receipt
                      </Button>
                    )}
                    {['CREATED', 'PENDING'].includes(s.status) && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button size="sm" variant="outline" onClick={() => handleOpenPayNow(s)}>
                          Pay
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={cancellingOrderId === s._id}
                          onClick={() => handleCancelOrder(s._id)}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'withdrawals' && (
        <section className="pf-section" aria-label="Online payout withdrawal history">
          <h3 className="pf-section__title">Withdrawal History</h3>
          {withdrawalsLoading ? (
            <LoadingBoundary loading label="Loading withdrawals"><FinanceStatementSkeletonRows /></LoadingBoundary>
          ) : withdrawals.length === 0 ? (
            <p className="pf-row__sub">No withdrawal requests submitted yet.</p>
          ) : (
            <div className="pf-rows">
              {withdrawals.map((w) => (
                <div key={w._id} className="pf-row">
                  <div className="pf-row__main">
                    <span className="pf-row__title">{w.method || 'Bank Transfer'}</span>
                    <span className="pf-row__sub">
                      {w.createdAt ? formatDateTime(w.createdAt) : 'Unavailable'}
                      {w.rejectionReason ? ` · ${w.rejectionReason}` : ''}
                    </span>
                    {w.referenceId && <span className="pf-row__sub" style={{ overflowWrap: 'anywhere' }}>Reference: {w.referenceId}</span>}
                    {w.transactionReference && <span className="pf-row__sub" style={{ overflowWrap: 'anywhere' }}>UTR: {w.transactionReference}</span>}
                  </div>
                  <div className="pf-row__right" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <strong>{formatRs(w.amountPaise || Number(w.amount || 0) * 100)}</strong>
                    <StatusBadge status={w.status} label={['paid', 'successful'].includes(String(w.status).toLowerCase()) ? 'Completed' : String(w.status).toLowerCase() === 'processing' ? 'Processing' : ''} />
                    {w.status === 'pending' && onCancelWithdrawal && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onCancelWithdrawal(w._id)}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Pay Now Modal */}
      {payModalOpen && (
        <div className="pf-modal-backdrop" role="dialog" aria-modal="true" aria-label="Pay settlement dues">
          <div className="pf-modal">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                Pay to SkillNear
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPayModalOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#52525b' }}>
              Outstanding dues: <strong>{formatRs(outstanding)}</strong>
            </p>

            <form onSubmit={handleSubmitSettlement} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {summary?.restriction?.allowPartialSettlement && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className={`pf-tab${payMode === 'FULL' ? ' is-active' : ''}`}
                      onClick={() => setPayMode('FULL')}
                    >
                      Full ({formatRs(outstanding)})
                    </button>
                    <button
                      type="button"
                      className={`pf-tab${payMode === 'PARTIAL' ? ' is-active' : ''}`}
                      onClick={() => setPayMode('PARTIAL')}
                    >
                      Partial amount
                    </button>
                  </div>
                )}

                {payMode === 'PARTIAL' && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                    Amount to pay (₹)
                    <input
                      type="number"
                      step="0.01"
                      min={summary?.restriction?.minPartialSettlementPaise ? summary.restriction.minPartialSettlementPaise / 100 : 1}
                      max={outstanding / 100}
                      className="pf-input"
                      value={partialAmountInr}
                      onChange={(e) => setPartialAmountInr(e.target.value)}
                      required
                    />
                  </label>
                )}

                {activeOrder?.settlement?.gateway === 'RAZORPAY' && (
                  <div style={{ padding: 10, background: '#fafafa', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 12.5 }}>
                    Pending order: <strong>{activeOrder.settlement.settlementNumber}</strong> ({formatRs(activeOrder.settlement.amountPaise)})
                  </div>
                )}

                {!canPayInCurrentMode && (
                  <p className="pf-alert__desc" style={{ color: '#991b1b' }}>
                    Online settlement payments are not configured for this server environment yet.
                  </p>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <Button variant="outline" onClick={() => setPayModalOpen(false)}>Cancel</Button>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={paying}
                    disabled={paying || !canPayInCurrentMode}
                  >
                    {activeOrder?.settlement?.gateway === 'RAZORPAY'
                      ? `Resume ${formatRs(activeOrder.settlement.amountPaise)}`
                      : payMode === 'PARTIAL'
                      ? `Pay ₹${Number(partialAmountInr || 0).toFixed(2)}`
                      : `Pay ${formatRs(outstanding)}`}
                  </Button>
                </div>
              </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProviderPaymentsView;
