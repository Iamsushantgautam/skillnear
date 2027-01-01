import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    classifyBookingFinancialStatus,
    isStatusTransitionAllowed,
    validateBookingTransition,
    safeDeleteBooking,
    archiveBookingWithAudit,
} from '../services/bookingLifecycleService.js';
import { aggregateLedgerEntries } from '../services/settlementLedgerService.js';

describe('bookingLifecycleService financial safety & state transitions', () => {
    it('classifies unpaid bookings without financial records as SAFE_TO_DELETE', () => {
        const result = classifyBookingFinancialStatus({
            booking: {
                _id: '660000000000000000000001',
                status: 'pending',
                paymentStatus: 'unpaid',
                amountPaidPaise: 0,
                refundedPaise: 0,
                invoiceIssued: false,
            },
            invoices: [],
            ledgerEntries: [],
            hasLinkedSettlement: false,
        });
        assert.equal(result.classification, 'SAFE_TO_DELETE');
        assert.equal(result.canHardDelete, true);
        assert.equal(result.recommendedAction, 'DELETE');
    });

    it('blocks hard delete on paid, invoiced, ledger-linked, or gateway-referenced bookings', () => {
        const paid = classifyBookingFinancialStatus({
            booking: { status: 'completed', paymentStatus: 'paid', amountPaidPaise: 11445 },
            invoices: [],
            ledgerEntries: [],
        });
        assert.equal(paid.canHardDelete, false);
        assert.equal(paid.classification, 'HAS_FINANCIAL_RECORDS');
        assert.equal(paid.recommendedAction, 'ARCHIVE_WITH_AUDIT');

        const invoiced = classifyBookingFinancialStatus({
            booking: { status: 'pending', paymentStatus: 'unpaid', invoiceIssued: true },
            invoices: [{ invoiceNumber: 'INV-2026-000001', paymentStatus: 'paid', amountPaidPaise: 11445 }],
            ledgerEntries: [],
        });
        assert.equal(invoiced.canHardDelete, false);
        assert.equal(invoiced.hasIrreversibleRealPayment, true);

        const ledgerLinked = classifyBookingFinancialStatus({
            booking: { status: 'cancelled', paymentStatus: 'unpaid' },
            invoices: [],
            ledgerEntries: [{ entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 1635 }],
        });
        assert.equal(ledgerLinked.canHardDelete, false);
    });

    it('permits test cascade ONLY when recordType=TEST and zero gateway/settlement links exist', () => {
        const allowed = classifyBookingFinancialStatus({
            booking: { status: 'completed', paymentStatus: 'paid', recordType: 'TEST' },
            invoices: [{ invoiceNumber: 'INV-TEST', paymentStatus: 'paid', amountPaidPaise: 10000 }],
            ledgerEntries: [{ entryType: 'COMPANY_DUE_ACCRUED', amountPaise: 1000 }],
            hasLinkedSettlement: false,
            allowTestCascade: true,
        });
        assert.equal(allowed.canHardDelete, true);
        assert.equal(allowed.classification, 'TEST_CASCADE_ALLOWED');

        // Refuses cascade if gateway payment reference is present even when tagged TEST
        const blockedGateway = classifyBookingFinancialStatus({
            booking: { status: 'completed', paymentStatus: 'paid', recordType: 'TEST', paymentReference: 'pay_REAL123' },
            invoices: [],
            ledgerEntries: [],
            hasLinkedSettlement: false,
            allowTestCascade: true,
        });
        assert.equal(blockedGateway.canHardDelete, false);

        // Refuses cascade if tied to a verified provider settlement
        const blockedSettlement = classifyBookingFinancialStatus({
            booking: { status: 'completed', paymentStatus: 'paid', recordType: 'TEST' },
            invoices: [],
            ledgerEntries: [{ settlementId: '660000000000000000000099' }],
            hasLinkedSettlement: true,
            allowTestCascade: true,
        });
        assert.equal(blockedSettlement.canHardDelete, false);
    });

    it('enforces explicit allowed status transitions', () => {
        assert.equal(isStatusTransitionAllowed('pending', 'confirmed'), true);
        assert.equal(isStatusTransitionAllowed('confirmed', 'in_progress'), true);
        assert.equal(isStatusTransitionAllowed('in_progress', 'completed'), true);
        assert.equal(isStatusTransitionAllowed('completed', 'cancelled'), false);
        assert.equal(isStatusTransitionAllowed('completed', 'pending'), false);
        assert.equal(isStatusTransitionAllowed('cancelled', 'confirmed'), false);
        assert.equal(isStatusTransitionAllowed('cancelled', 'completed'), false);
    });

    it('rejects unauthorized or invalid delete/archive calls before touching DB', async () => {
        await assert.rejects(
            () => safeDeleteBooking({ bookingId: '660000000000000000000001', actorRole: 'provider' }),
            (err) => err.statusCode === 403 && err.code === 'ADMIN_REQUIRED'
        );
        await assert.rejects(
            () => safeDeleteBooking({ bookingId: 'bad-id', actorRole: 'admin' }),
            (err) => err.statusCode === 400 && err.code === 'INVALID_BOOKING_ID'
        );
        await assert.rejects(
            () => archiveBookingWithAudit({ bookingId: '660000000000000000000001', actorRole: 'customer', reason: 'test reason' }),
            (err) => err.statusCode === 403 && err.code === 'ADMIN_REQUIRED'
        );
        await assert.rejects(
            () => archiveBookingWithAudit({ bookingId: '660000000000000000000001', actorRole: 'admin', reason: 'no' }),
            (err) => err.statusCode === 400 && err.code === 'REASON_REQUIRED'
        );
    });

    it('recalculates provider dues and unblocks acceptance after immutable archive reversal entries', () => {
        const settings = {
            settlementRestrictionEnabled: true,
            maxOutstandingDuePaise: 100000, // Rs. 1,000
            warningThresholdPaise: 70000,
        };
        const initialEntries = [
            { bucket: 'CASH_COLLECTED', direction: 'CREDIT', amountPaise: 1000000 },
            { bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 900000 },
            { bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 100000 },
        ];
        const before = aggregateLedgerEntries(initialEntries, settings);
        assert.equal(before.outstandingDuePaise, 100000);
        assert.equal(before.restriction.isBlocked, true);

        const afterReversal = aggregateLedgerEntries(
            [
                ...initialEntries,
                { bucket: 'CASH_COLLECTED', direction: 'DEBIT', amountPaise: 1000000 },
                { bucket: 'NET_EARNINGS', direction: 'DEBIT', amountPaise: 900000 },
                { bucket: 'COMPANY_DUES', direction: 'CREDIT', amountPaise: 100000 },
            ],
            settings
        );
        assert.equal(afterReversal.cashCollectedPaise, 0);
        assert.equal(afterReversal.netEarningsPaise, 0);
        assert.equal(afterReversal.outstandingDuePaise, 0);
        assert.equal(afterReversal.restriction.isBlocked, false);
    });

    it('keeps unpaid finished bookings in delivered (awaiting payment) until payment is confirmed', () => {
        const unpaidFinish = validateBookingTransition({
            fromStatus: 'in_progress',
            toStatus: 'completed',
            actorRole: 'provider',
            hasAssignedProvider: true,
            otpVerified: true,
            isAssignedProvider: true,
            paymentPaid: false,
        });
        assert.equal(unpaidFinish.ok, true);
        assert.equal(unpaidFinish.resolvedStatus, 'delivered');

        const paidPromotion = validateBookingTransition({
            fromStatus: 'delivered',
            toStatus: 'completed',
            actorRole: 'admin',
            hasAssignedProvider: true,
            otpVerified: true,
            paymentPaid: true,
        });
        assert.equal(paidPromotion.ok, true);
        assert.equal(paidPromotion.resolvedStatus, 'completed');

        const adminUnpaidOverride = validateBookingTransition({
            fromStatus: 'delivered',
            toStatus: 'completed',
            actorRole: 'admin',
            hasAssignedProvider: true,
            otpVerified: true,
            paymentPaid: false,
        });
        assert.equal(adminUnpaidOverride.ok, true);
        assert.equal(adminUnpaidOverride.resolvedStatus, 'delivered');
    });
});
