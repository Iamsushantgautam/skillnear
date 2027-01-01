import React, { useState } from 'react';
import { Bell, Download, Sliders, Trash2 } from 'lucide-react';
import { formatDateTime } from '../../utils/istTime';
import Button from '../Button';
import StatusBadge from '../StatusBadge';
import { LoadingState } from '../Feedback';
import FinanceDrawer from './FinanceDrawer';
import { formatInr, formatShortId, formatSourceLabel } from './financeFormat';

const ProviderStatementDrawer = ({
  statement,
  loading,
  mode,
  onClose,
  onAdjust,
  onRemind,
  onExportCsv,
  onDeleteSettlement,
  onDeleteWithdrawal,
}) => {
  const [tab, setTab] = useState('transactions');
  const provider = statement?.provider || null;
  const sum = statement?.summary || null;

  return (
    <FinanceDrawer
      wide
      title={provider ? provider.name : 'Provider statement'}
      subtitle={
        provider
          ? `${provider._id} · ${provider.email || provider.phone || ''} · ${mode} ledger`
          : `${mode} ledger`
      }
      onClose={onClose}
      actions={
        provider && (
          <>
            <Button
              size="sm"
              variant="outline"
              icon={<Sliders size={14} />}
              onClick={() => onAdjust?.(statement)}
            >
              Adjust
            </Button>
            {sum?.outstandingDuePaise > 0 && (
              <Button
                size="sm"
                variant="outline"
                icon={<Bell size={14} />}
                onClick={() => onRemind?.(provider._id)}
              >
                Remind
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              icon={<Download size={14} />}
              onClick={() => onExportCsv?.(provider._id)}
            >
              CSV
            </Button>
          </>
        )
      }
    >
      {loading || !statement ? (
        <LoadingState label="Loading provider statement…" />
      ) : (
        <div className="page-stack">
          {Array.isArray(statement.anomalies) && statement.anomalies.length > 0 && (
            <div className="fin-anomalies">
              {statement.anomalies.map((a, idx) => (
                <div
                  key={`${a.code}-${idx}`}
                  className={`fin-anomaly${a.severity === 'warning' ? ' is-warning' : ''}`}
                >
                  <strong>{a.code.replace(/_/g, ' ')}:</strong> {a.message}
                </div>
              ))}
            </div>
          )}

          {sum && (
            <div className="fin-stmt-kpis">
              <div>
                <span>Cash collected</span>
                <strong className="num">{formatInr(sum.cashCollectedPaise)}</strong>
              </div>
              <div>
                <span>Online collected</span>
                <strong className="num">{formatInr(sum.onlineCollectedPaise)}</strong>
              </div>
              <div>
                <span>Net earnings</span>
                <strong className="num">{formatInr(sum.netEarningsPaise)}</strong>
              </div>
              <div>
                <span>Company charges</span>
                <strong className="num">{formatInr(sum.companyChargesEarnedPaise)}</strong>
              </div>
              <div>
                <span>Paid to SkillNear</span>
                <strong className="num">{formatInr(sum.companyAmountReceivedPaise)}</strong>
              </div>
              <div>
                <span>Outstanding dues</span>
                <strong className="num">{formatInr(sum.outstandingDuePaise)}</strong>
              </div>
              <div>
                <span>Available payout</span>
                <strong className="num">{formatInr(sum.availableOnlineWithdrawalPaise)}</strong>
              </div>
              <div>
                <span>Withdrawals</span>
                <strong className="num">
                  {formatInr(sum.withdrawnReservedPaise)} pend · {formatInr(sum.withdrawnPaidPaise)} paid
                </strong>
              </div>
            </div>
          )}

          <div className="tab-row" role="tablist" aria-label="Statement sections">
            {[
              { key: 'transactions', label: `Ledger (${(statement.transactions || []).length})` },
              { key: 'bookings', label: `Bookings (${(statement.bookings || []).length})` },
              { key: 'settlements', label: `Settlements (${(statement.settlements || []).length})` },
              { key: 'withdrawals', label: `Withdrawals (${(statement.withdrawals || []).length})` },
            ].map((t) => (
              <Button
                key={t.key}
                size="sm"
                variant="tab"
                role="tab"
                aria-selected={tab === t.key}
                active={tab === t.key}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </div>

          {tab === 'transactions' && (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Event / Direction</th>
                    <th>Method / Source</th>
                    <th>Related ID / Ref</th>
                    <th className="is-right">Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(statement.transactions || []).map((t) => (
                    <tr key={t._id}>
                      <td className="num text-muted">{formatDateTime(t.timestamp)}</td>
                      <td>
                        <div className="entity-cell__title">{t.entryType.replace(/_/g, ' ')}</div>
                        <span className="entity-cell__sub">{t.bucket} · {t.direction}</span>
                        {t.notes && <div className="entity-cell__sub">{t.notes}</div>}
                      </td>
                      <td>
                        <div>{t.method}</div>
                        <span className="entity-cell__sub">{formatSourceLabel(t.source)}</span>
                      </td>
                      <td className="mono">
                        <div>{t.serviceId || t.settlementNumber || formatShortId(t.bookingId)}</div>
                        {t.transactionRef && (
                          <span className="entity-cell__sub">{formatShortId(t.transactionRef, 14)}</span>
                        )}
                      </td>
                      <td className="num is-right text-strong">{formatInr(t.amountPaise)}</td>
                      <td>
                        <StatusBadge
                          status={t.isReversal ? 'rejected' : t.status === 'RESERVED' || t.status === 'PENDING' ? 'pending' : 'paid'}
                          label={t.status}
                        />
                      </td>
                    </tr>
                  ))}
                  {(statement.transactions || []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="entity-cell__sub" style={{ textAlign: 'center', padding: 18 }}>
                        No ledger events recorded in this environment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'bookings' && (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Order / Date</th>
                    <th>Method / Source</th>
                    <th className="is-right">Gross</th>
                    <th className="is-right">Net</th>
                    <th className="is-right">Fees / Tax</th>
                    <th className="is-right">Dues / Offset</th>
                    <th className="is-right">Payout</th>
                  </tr>
                </thead>
                <tbody>
                  {(statement.bookings || []).map((b) => (
                    <tr key={b._id}>
                      <td>
                        <div className="mono">{b.serviceId || formatShortId(b._id)}</div>
                        <span className="entity-cell__sub">{formatDateTime(b.date)}</span>
                      </td>
                      <td>
                        <div>{b.paymentMethod}</div>
                        <span className="entity-cell__sub">{formatSourceLabel(b.source)}</span>
                      </td>
                      <td className="num is-right text-strong">{formatInr(b.collectedPaise)}</td>
                      <td className="num is-right">{formatInr(b.netEarningsPaise)}</td>
                      <td className="num is-right">
                        <div>{formatInr(b.companyCommissionAndFeesPaise || 0)} fee</div>
                        <span className="entity-cell__sub">{formatInr(b.taxesPaise || 0)} tax</span>
                      </td>
                      <td className="num is-right">
                        {b.paymentMethod === 'Cash'
                          ? `${formatInr(b.companyDuePaise || 0)} due`
                          : `${formatInr(b.priorDuesRecoveredPaise || 0)} offset`}
                      </td>
                      <td className="num is-right">{formatInr(b.onlinePayoutCreditedPaise || 0)}</td>
                    </tr>
                  ))}
                  {(statement.bookings || []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="entity-cell__sub" style={{ textAlign: 'center', padding: 18 }}>
                        No bookings recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'settlements' && (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Settlement #</th>
                    <th>Date</th>
                    <th>Method / Ref</th>
                    <th className="is-right">Before → After</th>
                    <th className="is-right">Amount</th>
                    <th>Status</th>
                    {onDeleteSettlement && <th className="is-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {(statement.settlements || []).map((s) => (
                    <tr key={s._id}>
                      <td className="mono">{s.settlementNumber}</td>
                      <td className="num text-muted">{formatDateTime(s.paidAt || s.createdAt)}</td>
                      <td className="mono">
                        <div>
                          {s.gateway === 'DIRECT_UPI'
                            ? 'Direct UPI'
                            : s.gateway === 'SANDBOX_SIGNED'
                            ? 'Legacy Sandbox'
                            : s.gateway === 'RAZORPAY'
                            ? 'Legacy Razorpay'
                            : s.gateway}
                        </div>
                        <span className="entity-cell__sub">{s.utrNumber || s.gatewayPaymentId || s.gatewayOrderId || '—'}</span>
                      </td>
                      <td className="num is-right">
                        {formatInr(s.outstandingBeforePaise)} →{' '}
                        {s.outstandingAfterPaise !== null && s.outstandingAfterPaise !== undefined
                          ? formatInr(s.outstandingAfterPaise)
                          : '—'}
                      </td>
                      <td className="num is-right text-strong">{formatInr(s.amountPaise)}</td>
                      <td>
                        <StatusBadge
                          status={s.status === 'PAID' ? 'paid' : s.status === 'FAILED' ? 'rejected' : 'pending'}
                          label={s.status}
                        />
                      </td>
                      {onDeleteSettlement && (
                        <td className="is-right">
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Remove / reverse settlement"
                            icon={<Trash2 size={14} />}
                            onClick={() => onDeleteSettlement(s._id)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                  {(statement.settlements || []).length === 0 && (
                    <tr>
                      <td colSpan={onDeleteSettlement ? 7 : 6} className="entity-cell__sub" style={{ textAlign: 'center', padding: 18 }}>
                        No settlement orders recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'withdrawals' && (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Method</th>
                    <th>Details / Ref</th>
                    <th className="is-right">Amount</th>
                    <th>Status</th>
                    {onDeleteWithdrawal && <th className="is-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {(statement.withdrawals || []).map((w) => (
                    <tr key={w._id}>
                      <td className="num text-muted">{formatDateTime(w.createdAt)}</td>
                      <td>{w.method}</td>
                      <td className="mono">{w.transactionReference || w.details || '—'}</td>
                      <td className="num is-right text-strong">
                        {formatInr(w.amountPaise || Number(w.amount || 0) * 100)}
                      </td>
                      <td><StatusBadge status={w.status} /></td>
                      {onDeleteWithdrawal && (
                        <td className="is-right">
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Remove / reverse withdrawal"
                            icon={<Trash2 size={14} />}
                            onClick={() => onDeleteWithdrawal(w._id)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                  {(statement.withdrawals || []).length === 0 && (
                    <tr>
                      <td colSpan={onDeleteWithdrawal ? 6 : 5} className="entity-cell__sub" style={{ textAlign: 'center', padding: 18 }}>
                        No withdrawal requests recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </FinanceDrawer>
  );
};

export default ProviderStatementDrawer;
