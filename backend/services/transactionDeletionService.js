import mongoose from 'mongoose';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Withdrawal from '../models/Withdrawal.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import {
    getProviderFinancialSummary,
    normalizeLedgerMode,
    runInFinanceTransaction,
} from './settlementLedgerService.js';
import { recordBillingAudit } from './billingEngineService.js';
import {
    fetchGatewayPaymentRefunds,
    refundGatewayPayment,
} from './paymentGatewayService.js';

export const ALLOWED_SOURCE_TYPES = new Set([
    'SETTLEMENT',
    'WITHDRAWAL',
    'LEDGER_ADJUSTMENT',
]);

const makeError = (message, statusCode = 400, code = 'TRANSACTION_DELETE_FAILED', extra = {}) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    err.code = code;
    Object.assign(err, extra);
    return err;
};

const applySession = (query, session) =>
    session && query && typeof query.session === 'function' ? query.session(session) : query;

const createEntryIdempotent = async (payload, session = null) => {
    try {
        if (session) {
            const [doc] = await ProviderLedgerEntry.create([payload], { session });
            return doc;
        }
        return await ProviderLedgerEntry.create(payload);
    } catch (err) {
        if (err?.code === 11000) {
            return applySession(ProviderLedgerEntry.findOne({ eventId: payload.eventId }), session);
        }
        throw err;
    }
};

const toPaiseSafe = (doc) => {
    if (Number.isFinite(Number(doc?.amountPaise)) && Number(doc.amountPaise) > 0) {
        return Math.round(Number(doc.amountPaise));
    }
    return Math.max(0, Math.round(Number(doc?.amount || 0) * 100));
};

const isReversalEntry = (e) =>
    Boolean(
        e?.metadata?.bookingDeleteReversalOf ||
            e?.metadata?.archiveReversalOf ||
            e?.metadata?.txDeleteReversalOf
    );

export const normalizeSourceType = (raw) => {
    const clean = String(raw || '').trim().toUpperCase().replace(/-/g, '_');
    if (clean === 'PROVIDER_SETTLEMENT') return 'SETTLEMENT';
    if (clean === 'ADJUSTMENT' || clean === 'LEDGER') return 'LEDGER_ADJUSTMENT';
    return clean;
};

const resolveSettlementImpact = async (doc) => {
    const ledgerEntries = await ProviderLedgerEntry.find({ settlementId: doc._id })
        .select('_id eventId ledgerMode providerId entryType bucket direction amountPaise hiddenFromActive metadata transactionRef breakdown')
        .lean();
    const activeImpactEntries = ledgerEntries.filter((e) => !isReversalEntry(e));
    const isPaid = String(doc.status || '').toUpperCase() === 'PAID';
    const hasBalanceImpact = isPaid || activeImpactEntries.length > 0;
    const isRazorpayCaptured =
        doc.gateway === 'RAZORPAY' &&
        Boolean(String(doc.gatewayPaymentId || '').trim()) &&
        isPaid;

    const duesImpactPaise = activeImpactEntries
        .filter((e) => e.bucket === 'COMPANY_DUES')
        .reduce((acc, e) => acc + (e.direction === 'CREDIT' ? e.amountPaise : -e.amountPaise), 0);
    const paidImpactPaise = activeImpactEntries
        .filter((e) => e.bucket === 'SETTLEMENT_PAID')
        .reduce((acc, e) => acc + (e.direction === 'CREDIT' ? e.amountPaise : -e.amountPaise), 0);

    return {
        sourceType: 'SETTLEMENT',
        id: String(doc._id),
        reference: doc.settlementNumber || String(doc._id),
        providerId: String(doc.providerId),
        ledgerMode: normalizeLedgerMode(doc.ledgerMode),
        status: String(doc.status || ''),
        amountPaise: toPaiseSafe(doc),
        gateway: String(doc.gateway || ''),
        gatewayPaymentId: String(doc.gatewayPaymentId || ''),
        alreadyDeleted: Boolean(doc.isDeleted),
        hasBalanceImpact,
        requiresConfirmation: hasBalanceImpact,
        allowedConfirmationModes: hasBalanceImpact
            ? isRazorpayCaptured
                ? ['VERIFIED_REFUND', 'AUTHORIZED_CORRECTION']
                : ['AUTHORIZED_CORRECTION', 'VERIFIED_REFUND']
            : [],
        canInitiateGatewayRefund: isRazorpayCaptured,
        linkedLedgerCount: ledgerEntries.length,
        impact: {
            duesRestorePaise: Math.max(0, duesImpactPaise),
            companyReceivedReducePaise: Math.max(0, paidImpactPaise),
            reservedPayoutReleasePaise: 0,
            withdrawnPaidReducePaise: 0,
            netEarningsDeltaPaise: 0,
            payoutBalanceDeltaPaise: 0,
        },
        summaryMessage: hasBalanceImpact
            ? `Removing this ${doc.status} settlement will reverse ${activeImpactEntries.length} ledger entry(ies), reduce Paid to SkillNear by ₹${(Math.max(0, paidImpactPaise) / 100).toFixed(2)}, and restore ₹${(Math.max(0, duesImpactPaise) / 100).toFixed(2)} to provider outstanding dues. Original evidence stays in admin audit history.`
            : `This ${doc.status} settlement order has no ledger balance impact and will be removed cleanly from active lists.`,
        ledgerEntries,
    };
};

const resolveWithdrawalImpact = async (doc) => {
    const ledgerEntries = await ProviderLedgerEntry.find({ withdrawalId: doc._id })
        .select('_id eventId ledgerMode providerId entryType bucket direction amountPaise hiddenFromActive metadata transactionRef breakdown')
        .lean();
    const status = String(doc.status || 'pending').toLowerCase();
    const amountPaise = toPaiseSafe(doc);
    const providerId = String(doc.providerId || doc.user || '');
    const isPaid = status === 'paid' || status === 'successful';
    const isOpenReserved = ['pending', 'approved', 'processing'].includes(status);
    const hasReservedEntry = ledgerEntries.some((e) => e.entryType === 'WITHDRAWAL_RESERVED' && !isReversalEntry(e));
    const hasReversedEntry = ledgerEntries.some((e) => e.entryType === 'WITHDRAWAL_REVERSED' || isReversalEntry(e));
    const reservedImpactPaise = isOpenReserved && (hasReservedEntry || !hasReversedEntry) ? amountPaise : 0;

    return {
        sourceType: 'WITHDRAWAL',
        id: String(doc._id),
        reference: doc.transactionReference || `WD-${String(doc._id).slice(-8).toUpperCase()}`,
        providerId,
        ledgerMode: normalizeLedgerMode(doc.ledgerMode),
        status: status.toUpperCase(),
        amountPaise,
        alreadyDeleted: Boolean(doc.isDeleted),
        hasBalanceImpact: isPaid || reservedImpactPaise > 0,
        requiresConfirmation: isPaid,
        allowedConfirmationModes: isPaid ? ['VERIFIED_RECOVERY', 'AUTHORIZED_CORRECTION'] : [],
        canInitiateGatewayRefund: false,
        linkedLedgerCount: ledgerEntries.length,
        impact: {
            duesRestorePaise: 0,
            companyReceivedReducePaise: 0,
            reservedPayoutReleasePaise: reservedImpactPaise,
            withdrawnPaidReducePaise: isPaid ? amountPaise : 0,
            netEarningsDeltaPaise: 0,
            payoutBalanceDeltaPaise: reservedImpactPaise,
        },
        summaryMessage: isPaid
            ? `This withdrawal is already ${status.toUpperCase()}. Removing it requires verified recovery (funds bounced/returned) or an authorized financial correction. Hiding it will NOT pretend funds returned unless confirmed.`
            : reservedImpactPaise > 0
            ? `Removing this ${status.toUpperCase()} withdrawal cancels it and atomically returns ₹${(reservedImpactPaise / 100).toFixed(2)} of reserved funds back to the provider's available online payout balance.`
            : `This ${status.toUpperCase()} withdrawal has no active balance impact and will be removed cleanly from active lists.`,
        ledgerEntries,
    };
};

const resolveLedgerAdjustmentImpact = async (doc) => {
    if (doc.bookingId || doc.settlementId || doc.withdrawalId) {
        throw makeError(
            doc.bookingId
                ? 'Booking-linked customer payment and ledger entries cannot be deleted here. Use Bookings management instead.'
                : 'This ledger entry belongs to a settlement or withdrawal. Delete the parent transaction instead.',
            409,
            doc.bookingId ? 'BOOKING_TRANSACTION_FORBIDDEN' : 'LINKED_ENTRY_NOT_STANDALONE'
        );
    }
    if (doc.entryType !== 'ADMIN_ADJUSTMENT') {
        throw makeError(
            `Ledger entry type "${doc.entryType}" is system-generated and cannot be deleted independently.`,
            409,
            'ENTRY_NOT_STANDALONE'
        );
    }
    if (isReversalEntry(doc)) {
        throw makeError(
            'Reversal audit entries cannot be deleted.',
            409,
            'REVERSAL_ENTRY_PROTECTED'
        );
    }

    const mode = normalizeLedgerMode(doc.ledgerMode);
    const prefix = mode === 'TEST' ? 'test:' : '';
    const revEventId = `${prefix}tx-delete-reversal:ledger:${doc._id}`;
    const existingRev = await ProviderLedgerEntry.findOne({ eventId: revEventId }).select('_id').lean();
    const alreadyDeleted = Boolean(existingRev || doc.hiddenFromActive);

    const amt = toPaiseSafe(doc);
    const impact = {
        duesRestorePaise: 0,
        companyReceivedReducePaise: 0,
        reservedPayoutReleasePaise: 0,
        withdrawnPaidReducePaise: 0,
        netEarningsDeltaPaise: doc.bucket === 'NET_EARNINGS' ? (doc.direction === 'CREDIT' ? -amt : amt) : 0,
        payoutBalanceDeltaPaise: doc.bucket === 'ONLINE_PAYOUT' ? (doc.direction === 'CREDIT' ? -amt : amt) : 0,
    };
    if (doc.bucket === 'COMPANY_DUES') {
        impact.duesRestorePaise = doc.direction === 'CREDIT' ? amt : -amt;
    } else if (doc.bucket === 'SETTLEMENT_PAID') {
        impact.companyReceivedReducePaise = doc.direction === 'CREDIT' ? amt : -amt;
    }

    return {
        sourceType: 'LEDGER_ADJUSTMENT',
        id: String(doc._id),
        reference: doc.transactionRef || doc.eventId,
        providerId: String(doc.providerId),
        ledgerMode: mode,
        status: alreadyDeleted ? 'REVERSED' : 'CONFIRMED',
        amountPaise: amt,
        bucket: doc.bucket,
        direction: doc.direction,
        alreadyDeleted,
        hasBalanceImpact: !alreadyDeleted,
        requiresConfirmation: !alreadyDeleted,
        allowedConfirmationModes: alreadyDeleted ? [] : ['AUTHORIZED_CORRECTION'],
        canInitiateGatewayRefund: false,
        linkedLedgerCount: 1,
        impact,
        summaryMessage: alreadyDeleted
            ? 'This standalone adjustment has already been reversed and removed from active views.'
            : `Removing this standalone ${doc.bucket} (${doc.direction}) adjustment writes an immutable reversal entry of ₹${(amt / 100).toFixed(2)} and hides both entries from active views.`,
        ledgerEntries: [doc],
    };
};

const loadTarget = async ({ sourceType, id }) => {
    const cleanType = normalizeSourceType(sourceType);
    if (!ALLOWED_SOURCE_TYPES.has(cleanType)) {
        throw makeError(
            'Unsupported transaction type. Use SETTLEMENT, WITHDRAWAL, or LEDGER_ADJUSTMENT.',
            400,
            'INVALID_SOURCE_TYPE'
        );
    }
    if (!mongoose.Types.ObjectId.isValid(String(id || ''))) {
        throw makeError('Invalid transaction ID.', 400, 'INVALID_TRANSACTION_ID');
    }

    if (cleanType === 'SETTLEMENT') {
        const doc = await ProviderSettlement.findById(id).lean();
        if (!doc) throw makeError('Settlement order not found.', 404, 'TRANSACTION_NOT_FOUND');
        return { sourceType: cleanType, doc, preview: await resolveSettlementImpact(doc) };
    }
    if (cleanType === 'WITHDRAWAL') {
        const doc = await Withdrawal.findById(id).lean();
        if (!doc) throw makeError('Withdrawal request not found.', 404, 'TRANSACTION_NOT_FOUND');
        return { sourceType: cleanType, doc, preview: await resolveWithdrawalImpact(doc) };
    }
    const doc = await ProviderLedgerEntry.findById(id).lean();
    if (!doc) throw makeError('Ledger adjustment entry not found.', 404, 'TRANSACTION_NOT_FOUND');
    return { sourceType: cleanType, doc, preview: await resolveLedgerAdjustmentImpact(doc) };
};

export const previewTransactionDeletion = async ({ sourceType, id }) => {
    const { preview } = await loadTarget({ sourceType, id });
    const { ledgerEntries, ...safePreview } = preview;
    const providerSummary = await getProviderFinancialSummary(preview.providerId, {
        ledgerMode: preview.ledgerMode,
    });
    return {
        ...safePreview,
        currentBalances: {
            outstandingDuePaise: providerSummary.outstandingDuePaise,
            netEarningsPaise: providerSummary.netEarningsPaise,
            availableOnlineWithdrawalPaise: providerSummary.availableOnlineWithdrawalPaise,
            withdrawnReservedPaise: providerSummary.withdrawnReservedPaise,
            withdrawnPaidPaise: providerSummary.withdrawnPaidPaise,
            companyAmountReceivedPaise: providerSummary.companyAmountReceivedPaise,
        },
        linkedEntryIds: ledgerEntries.map((e) => String(e._id)),
    };
};

/**
 * Atomic, idempotent, auditable deletion/reversal strictly for non-booking transactions.
 * NEVER touches bookings, invoices, or booking-linked customer payment records.
 */
export const deleteNonBookingTransaction = async ({
    sourceType,
    id,
    actorId,
    actorRole = 'admin',
    reason = '',
    confirmationMode = '',
    externalReference = '',
    initiateRefund = false,
    returnToBalance = false,
    operationId = '',
    io = null,
}) => {
    if (String(actorRole || '').toLowerCase() !== 'admin') {
        throw makeError('Only administrators can delete or reverse financial transactions.', 403, 'FORBIDDEN_ACTION');
    }

    const { sourceType: cleanType, doc, preview } = await loadTarget({ sourceType, id });
    const cleanReason = String(reason || '').trim().slice(0, 500);
    const cleanMode = String(confirmationMode || '').trim().toUpperCase();
    const cleanRef = String(externalReference || '').trim().slice(0, 128);
    const opId = String(operationId || `txdel:${cleanType}:${id}`).trim().slice(0, 128);
    const mode = preview.ledgerMode;
    const prefix = mode === 'TEST' ? 'test:' : '';

    if (preview.alreadyDeleted) {
        const currentSummary = await getProviderFinancialSummary(preview.providerId, { ledgerMode: mode });
        return {
            deleted: true,
            alreadyDeleted: true,
            sourceType: cleanType,
            id: String(id),
            ledgerMode: mode,
            reversalsCreated: 0,
            summary: currentSummary,
        };
    }

    // 1. Validate confirmation rules before touching any balance or external gateway
    if (cleanType === 'SETTLEMENT' && preview.hasBalanceImpact) {
        if (!['VERIFIED_REFUND', 'AUTHORIZED_CORRECTION'].includes(cleanMode)) {
            throw makeError(
                'Completed settlement reversal requires confirmationMode: VERIFIED_REFUND or AUTHORIZED_CORRECTION.',
                409,
                'SETTLEMENT_REVERSAL_CONFIRMATION_REQUIRED',
                { preview: { ...preview, ledgerEntries: undefined } }
            );
        }
        if (cleanReason.length < 10) {
            throw makeError(
                'Provide a clear audit reason (minimum 10 characters) for reversing a completed settlement.',
                400,
                'REASON_REQUIRED'
            );
        }
        if (cleanMode === 'VERIFIED_REFUND' && !initiateRefund && !cleanRef) {
            throw makeError(
                'Provide the verified refund reference ID, or initiate an official Razorpay refund.',
                400,
                'REFUND_REFERENCE_REQUIRED'
            );
        }
    }

    if (cleanType === 'WITHDRAWAL' && String(doc.status || '').toLowerCase() in { paid: 1, successful: 1 }) {
        if (!['VERIFIED_RECOVERY', 'AUTHORIZED_CORRECTION'].includes(cleanMode)) {
            throw makeError(
                'Paid withdrawal removal requires confirmationMode: VERIFIED_RECOVERY or AUTHORIZED_CORRECTION. Hiding a paid payout cannot pretend funds returned.',
                409,
                'WITHDRAWAL_PAID_REVERSAL_REQUIRED',
                { preview: { ...preview, ledgerEntries: undefined } }
            );
        }
        if (cleanReason.length < 10) {
            throw makeError(
                'Provide a clear audit reason (minimum 10 characters) for removing a paid withdrawal.',
                400,
                'REASON_REQUIRED'
            );
        }
        if (cleanMode === 'VERIFIED_RECOVERY' && !cleanRef) {
            throw makeError(
                'Provide the verified bank/UPI recovery or bounce reference ID.',
                400,
                'RECOVERY_REFERENCE_REQUIRED'
            );
        }
    }

    if (cleanType === 'LEDGER_ADJUSTMENT' && cleanReason.length < 5) {
        throw makeError(
            'Provide an audit reason (minimum 5 characters) to reverse a standalone adjustment.',
            400,
            'REASON_REQUIRED'
        );
    }

    // 2. For captured Razorpay settlements when initiateRefund === true, run gateway refund FIRST (double-refund guarded)
    let gatewayRefundId = '';
    if (
        cleanType === 'SETTLEMENT' &&
        cleanMode === 'VERIFIED_REFUND' &&
        initiateRefund &&
        preview.canInitiateGatewayRefund
    ) {
        const existingRefunds = await fetchGatewayPaymentRefunds(doc.gatewayPaymentId);
        const alreadyRefunded = existingRefunds.find(
            (r) =>
                ['processed', 'pending'].includes(String(r?.status || '').toLowerCase()) &&
                Math.round(Number(r?.amount || 0)) === preview.amountPaise
        );
        if (alreadyRefunded) {
            const st = String(alreadyRefunded.status || '').toLowerCase();
            if (st === 'pending') {
                throw makeError(
                    `Razorpay refund ${alreadyRefunded.id} is still pending. Settlement was NOT reversed yet.`,
                    202,
                    'REFUND_PENDING',
                    { refundId: alreadyRefunded.id }
                );
            }
            gatewayRefundId = String(alreadyRefunded.id);
        } else {
            const created = await refundGatewayPayment({
                paymentId: doc.gatewayPaymentId,
                amountPaise: preview.amountPaise,
                receipt: `rfnd-${doc.settlementNumber || String(doc._id).slice(-8)}`,
                notes: {
                    settlementId: String(doc._id),
                    settlementNumber: String(doc.settlementNumber || ''),
                    operationId: opId,
                },
            });
            const createdStatus = String(created?.status || '').toLowerCase();
            if (createdStatus === 'failed') {
                throw makeError(
                    `Razorpay refund ${created?.refundId || ''} failed. Settlement was NOT reversed.`,
                    502,
                    'REFUND_FAILED',
                    { refundId: created?.refundId || '' }
                );
            }
            if (createdStatus !== 'processed') {
                throw makeError(
                    `Razorpay refund ${created?.refundId || ''} is pending confirmation. Retry deletion once processed.`,
                    202,
                    'REFUND_PENDING',
                    { refundId: created?.refundId || '' }
                );
            }
            gatewayRefundId = String(created.refundId || '');
        }
    }

    const effectiveRef = gatewayRefundId || cleanRef;

    // 3. Execute atomic ledger reversal + soft-delete strictly serialized per (provider, mode)
    const txOut = await runInFinanceTransaction(`finance:${preview.providerId}:${mode}`, async (session) => {
        const now = new Date();
        let reversalsCreated = 0;

        if (cleanType === 'SETTLEMENT') {
            const fresh = await applySession(ProviderSettlement.findById(doc._id), session);
            if (!fresh) throw makeError('Settlement order not found.', 404, 'TRANSACTION_NOT_FOUND');
            if (fresh.isDeleted) {
                return { alreadyDeleted: true, reversalsCreated: 0, beforeSnapshot: fresh.toObject?.() || fresh };
            }

            const linked = await applySession(
                ProviderLedgerEntry.find({ settlementId: fresh._id }),
                session
            ).lean();

            const revTargetEntries = linked.filter((e) => !isReversalEntry(e));
            if (linked.length > 0) {
                await applySession(
                    ProviderLedgerEntry.updateMany(
                        { settlementId: fresh._id },
                        { $set: { hiddenFromActive: true } }
                    ),
                    session
                );
            }

            for (const e of revTargetEntries) {
                const revEventId = `${prefix}tx-delete-reversal:settlement:${fresh._id}:${e._id}`;
                const existingRev = await applySession(
                    ProviderLedgerEntry.findOne({ eventId: revEventId }),
                    session
                ).lean();
                if (existingRev) continue;

                await createEntryIdempotent(
                    {
                        eventId: revEventId,
                        ledgerMode: mode,
                        providerId: fresh.providerId,
                        settlementId: fresh._id,
                        transactionRef: effectiveRef || e.transactionRef || fresh.settlementNumber || '',
                        gatewayOrderId: e.gatewayOrderId || fresh.gatewayOrderId || '',
                        gatewayPaymentId: e.gatewayPaymentId || fresh.gatewayPaymentId || '',
                        gatewayRefundId: gatewayRefundId || '',
                        entryType: 'ADMIN_ADJUSTMENT',
                        bucket: e.bucket,
                        direction: e.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
                        amountPaise: e.amountPaise,
                        breakdown: Array.isArray(e.breakdown) ? e.breakdown : [],
                        hiddenFromActive: true,
                        notes: `Settlement removed/reversed (${cleanMode || 'UNPAID'}): ${cleanReason || 'Removed unpaid settlement'}`.slice(0, 500),
                        createdBy: actorId,
                        metadata: {
                            txDeleteReversalOf: String(e._id),
                            sourceType: 'SETTLEMENT',
                            reversedEntryType: e.entryType,
                            confirmationMode: cleanMode || 'UNPAID_CLEANUP',
                            refundReference: effectiveRef,
                            operationId: opId,
                            ledgerMode: mode,
                        },
                    },
                    session
                );
                reversalsCreated += 1;
            }

            await applySession(
                ProviderSettlement.updateOne(
                    { _id: fresh._id },
                    {
                        $set: {
                            isDeleted: true,
                            hiddenFromActive: true,
                            deletedAt: now,
                            deletedBy: actorId,
                            deletionReason: cleanReason || 'Removed unpaid settlement order',
                            deletionOperationId: opId,
                            deletionConfirmationMode: cleanMode || 'UNPAID_CLEANUP',
                            ...(effectiveRef ? { refundReference: effectiveRef } : {}),
                            ...(gatewayRefundId ? { gatewayRefundId } : {}),
                            ...(reversalsCreated > 0 ? { reversedAt: now } : {}),
                        },
                    }
                ),
                session
            );

            return { alreadyDeleted: false, reversalsCreated, beforeSnapshot: fresh.toObject?.() || fresh };
        }

        if (cleanType === 'WITHDRAWAL') {
            const fresh = await applySession(Withdrawal.findById(doc._id), session);
            if (!fresh) throw makeError('Withdrawal request not found.', 404, 'TRANSACTION_NOT_FOUND');
            if (fresh.isDeleted) {
                return { alreadyDeleted: true, reversalsCreated: 0, beforeSnapshot: fresh.toObject?.() || fresh };
            }

            const st = String(fresh.status || 'pending').toLowerCase();
            const isPaid = st === 'paid' || st === 'successful';
            const isOpenReserved = ['pending', 'approved', 'processing'].includes(st);
            const linked = await applySession(
                ProviderLedgerEntry.find({ withdrawalId: fresh._id }),
                session
            ).lean();

            if (linked.length > 0) {
                await applySession(
                    ProviderLedgerEntry.updateMany(
                        { withdrawalId: fresh._id },
                        { $set: { hiddenFromActive: true } }
                    ),
                    session
                );
            }

            const ownerId = fresh.providerId || fresh.user;
            const amountPaise = toPaiseSafe(fresh);

            if (isOpenReserved) {
                // Ensure reservation is reversed exactly once (reuses WITHDRAWAL_REVERSED eventId contract!)
                const revEventId = `${prefix}withdrawal:${fresh._id}:reversed`;
                const hasRev = await applySession(
                    ProviderLedgerEntry.findOne({ eventId: revEventId }),
                    session
                ).lean();
                if (!hasRev) {
                    await createEntryIdempotent(
                        {
                            eventId: revEventId,
                            ledgerMode: mode,
                            providerId: ownerId,
                            withdrawalId: fresh._id,
                            transactionRef: fresh.transactionReference || '',
                            entryType: 'WITHDRAWAL_REVERSED',
                            bucket: 'ONLINE_PAYOUT',
                            direction: 'CREDIT',
                            amountPaise,
                            hiddenFromActive: true,
                            notes: `Withdrawal deleted before payout — reserved balance restored: ${cleanReason || 'Admin removed request'}`.slice(0, 500),
                            createdBy: actorId,
                            metadata: {
                                txDeleteReversalOf: 'WITHDRAWAL_RESERVED',
                                sourceType: 'WITHDRAWAL',
                                confirmationMode: 'OPEN_RESERVATION_RELEASE',
                                operationId: opId,
                                ledgerMode: mode,
                            },
                        },
                        session
                    );
                    reversalsCreated += 1;
                }
            } else if (isPaid) {
                const shouldReturnBalance = cleanMode === 'VERIFIED_RECOVERY' || Boolean(returnToBalance);
                const paidEntries = linked.filter((e) => e.entryType === 'WITHDRAWAL_PAID' && !isReversalEntry(e));
                for (const e of paidEntries) {
                    const revEventId = `${prefix}tx-delete-reversal:withdrawal:${fresh._id}:${e._id}`;
                    const hasRev = await applySession(
                        ProviderLedgerEntry.findOne({ eventId: revEventId }),
                        session
                    ).lean();
                    if (!hasRev) {
                        await createEntryIdempotent(
                            {
                                eventId: revEventId,
                                ledgerMode: mode,
                                providerId: ownerId,
                                withdrawalId: fresh._id,
                                transactionRef: effectiveRef || e.transactionRef || '',
                                entryType: 'ADMIN_ADJUSTMENT',
                                bucket: 'WITHDRAWALS_PAID',
                                direction: 'DEBIT',
                                amountPaise: e.amountPaise,
                                hiddenFromActive: true,
                                notes: `Paid withdrawal reversed (${cleanMode}): ${cleanReason}`.slice(0, 500),
                                createdBy: actorId,
                                metadata: {
                                    txDeleteReversalOf: String(e._id),
                                    sourceType: 'WITHDRAWAL',
                                    reversedEntryType: e.entryType,
                                    confirmationMode: cleanMode,
                                    recoveryReference: effectiveRef,
                                    operationId: opId,
                                    ledgerMode: mode,
                                },
                            },
                            session
                        );
                        reversalsCreated += 1;
                    }
                }

                // Only return balance to availableOnlineWithdrawalPaise when funds were actually recovered or explicitly authorized!
                if (shouldReturnBalance) {
                    const resEntries = linked.filter((e) => e.entryType === 'WITHDRAWAL_RESERVED' && !isReversalEntry(e));
                    for (const e of resEntries) {
                        const revEventId = `${prefix}tx-delete-reversal:withdrawal:${fresh._id}:${e._id}`;
                        const hasRev = await applySession(
                            ProviderLedgerEntry.findOne({ eventId: revEventId }),
                            session
                        ).lean();
                        if (!hasRev) {
                            await createEntryIdempotent(
                                {
                                    eventId: revEventId,
                                    ledgerMode: mode,
                                    providerId: ownerId,
                                    withdrawalId: fresh._id,
                                    transactionRef: effectiveRef || e.transactionRef || '',
                                    entryType: 'WITHDRAWAL_REVERSED',
                                    bucket: 'ONLINE_PAYOUT',
                                    direction: 'CREDIT',
                                    amountPaise: e.amountPaise,
                                    hiddenFromActive: true,
                                    notes: `Recovered payout returned to online balance (${cleanMode}): ${cleanReason}`.slice(0, 500),
                                    createdBy: actorId,
                                    metadata: {
                                        txDeleteReversalOf: String(e._id),
                                        sourceType: 'WITHDRAWAL',
                                        reversedEntryType: e.entryType,
                                        confirmationMode: cleanMode,
                                        recoveryReference: effectiveRef,
                                        operationId: opId,
                                        ledgerMode: mode,
                                    },
                                },
                                session
                            );
                            reversalsCreated += 1;
                        }
                    }
                }
            }

            await applySession(
                Withdrawal.updateOne(
                    { _id: fresh._id },
                    {
                        $set: {
                            ...(isOpenReserved ? { status: 'cancelled', cancelledAt: now } : {}),
                            isDeleted: true,
                            hiddenFromActive: true,
                            deletedAt: now,
                            deletedBy: actorId,
                            deletionReason: cleanReason || `Removed ${st} withdrawal request`,
                            deletionOperationId: opId,
                            deletionConfirmationMode: cleanMode || (isOpenReserved ? 'OPEN_RESERVATION_RELEASE' : 'INACTIVE_CLEANUP'),
                            ...(effectiveRef ? { recoveryReference: effectiveRef } : {}),
                            ...(reversalsCreated > 0 ? { reversedAt: now } : {}),
                        },
                    }
                ),
                session
            );

            return { alreadyDeleted: false, reversalsCreated, beforeSnapshot: fresh.toObject?.() || fresh };
        }

        // LEDGER_ADJUSTMENT (strictly standalone)
        const freshEntry = await applySession(ProviderLedgerEntry.findById(doc._id), session).lean();
        if (!freshEntry) throw makeError('Ledger adjustment not found.', 404, 'TRANSACTION_NOT_FOUND');
        if (freshEntry.bookingId || freshEntry.settlementId || freshEntry.withdrawalId) {
            throw makeError('Linked ledger entries cannot be deleted independently.', 409, 'LINKED_ENTRY_NOT_STANDALONE');
        }
        const revEventId = `${prefix}tx-delete-reversal:ledger:${freshEntry._id}`;
        const existingRev = await applySession(
            ProviderLedgerEntry.findOne({ eventId: revEventId }),
            session
        ).lean();
        if (existingRev) {
            return { alreadyDeleted: true, reversalsCreated: 0, beforeSnapshot: freshEntry };
        }

        await applySession(
            ProviderLedgerEntry.updateOne({ _id: freshEntry._id }, { $set: { hiddenFromActive: true } }),
            session
        );
        await createEntryIdempotent(
            {
                eventId: revEventId,
                ledgerMode: mode,
                providerId: freshEntry.providerId,
                transactionRef: effectiveRef || freshEntry.transactionRef || '',
                entryType: 'ADMIN_ADJUSTMENT',
                bucket: freshEntry.bucket,
                direction: freshEntry.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
                amountPaise: freshEntry.amountPaise,
                breakdown: Array.isArray(freshEntry.breakdown) ? freshEntry.breakdown : [],
                hiddenFromActive: true,
                notes: `Standalone adjustment reversed: ${cleanReason}`.slice(0, 500),
                createdBy: actorId,
                metadata: {
                    txDeleteReversalOf: String(freshEntry._id),
                    sourceType: 'LEDGER_ADJUSTMENT',
                    reversedEntryType: freshEntry.entryType,
                    confirmationMode: cleanMode || 'AUTHORIZED_CORRECTION',
                    operationId: opId,
                    ledgerMode: mode,
                },
            },
            session
        );

        return { alreadyDeleted: false, reversalsCreated: 1, beforeSnapshot: freshEntry };
    });

    const summaryAfter = await getProviderFinancialSummary(preview.providerId, { ledgerMode: mode });

    if (!txOut.alreadyDeleted) {
        await recordBillingAudit({
            action: `${cleanType}_DELETED`,
            entityType: 'TRANSACTION_DELETION',
            entityId: String(id),
            actorId,
            actorRole: 'admin',
            reason: cleanReason || `Admin removed ${cleanType}`,
            before: {
                sourceType: cleanType,
                status: preview.status,
                amountPaise: preview.amountPaise,
                ledgerMode: mode,
                reference: preview.reference,
                providerId: preview.providerId,
            },
            after: {
                operationId: opId,
                confirmationMode: cleanMode || (preview.hasBalanceImpact ? 'OPEN_RESERVATION_RELEASE' : 'INACTIVE_CLEANUP'),
                externalReference: effectiveRef,
                gatewayRefundId,
                reversalsCreated: txOut.reversalsCreated,
                returnToBalance: Boolean(cleanMode === 'VERIFIED_RECOVERY' || returnToBalance),
                balancesAfter: {
                    outstandingDuePaise: summaryAfter.outstandingDuePaise,
                    netEarningsPaise: summaryAfter.netEarningsPaise,
                    availableOnlineWithdrawalPaise: summaryAfter.availableOnlineWithdrawalPaise,
                    withdrawnReservedPaise: summaryAfter.withdrawnReservedPaise,
                    withdrawnPaidPaise: summaryAfter.withdrawnPaidPaise,
                    companyAmountReceivedPaise: summaryAfter.companyAmountReceivedPaise,
                },
            },
            metadata: { ledgerMode: mode, operationId: opId, sourceType: cleanType },
        });

        if (io) {
            io.to(String(preview.providerId)).emit('settlementUpdated', {
                providerId: String(preview.providerId),
                ledgerMode: mode,
                deletedSourceType: cleanType,
                deletedId: String(id),
                outstandingDuePaise: summaryAfter.outstandingDuePaise,
                availableOnlineWithdrawalPaise: summaryAfter.availableOnlineWithdrawalPaise,
            });
        }
    }

    return {
        deleted: true,
        alreadyDeleted: txOut.alreadyDeleted,
        sourceType: cleanType,
        id: String(id),
        ledgerMode: mode,
        operationId: opId,
        reversalsCreated: txOut.reversalsCreated,
        gatewayRefundId,
        summary: summaryAfter,
    };
};
