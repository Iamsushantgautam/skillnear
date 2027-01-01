import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Booking from '../models/Booking.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import Invoice from '../models/Invoice.js';
import BookingMessage from '../models/BookingMessage.js';
import Review from '../models/Review.js';
import Notification from '../models/Notification.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import { aggregateLedgerEntries, invalidateAllBillingCaches } from '../services/settlementLedgerService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const CONFIRM_TEST = args.includes('--confirm-test-cleanup');
const ALLOW_ORPHAN_INVOICE_REMOVAL = args.includes('--remove-test-invoices');
const backupArg = args.find((a) => a.startsWith('--backup-dir='));
const BACKUP_DIR = backupArg
    ? path.resolve(backupArg.slice('--backup-dir='.length))
    : path.resolve(__dirname, '../backups');

const HEX_ID_RE = /^[a-f0-9]{24}$/i;
const toId = (v) => (v ? String(v._id || v) : '');
const inr = (paise) => `₹${(Number(paise || 0) / 100).toFixed(2)}`;

const run = async () => {
    if (APPLY && !CONFIRM_TEST) {
        console.error('Refusing --apply without --confirm-test-cleanup. Run without flags first for a dry-run report.');
        process.exit(1);
    }

    const conn = await connectDB();
    console.log(`\n=== SKILLNEAR-DB ORPHAN REPAIR (${APPLY ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===`);
    console.log('Database:', conn.connection.name);

    const [bookings, ledgerEntries, settlements, invoices, messages, reviews, notifications] =
        await Promise.all([
            Booking.find({}).select('_id serviceOrderId provider').lean(),
            ProviderLedgerEntry.find({}).lean(),
            ProviderSettlement.find({}).select('-gatewaySignature').lean(),
            Invoice.find({}).lean(),
            BookingMessage.find({}).lean(),
            Review.find({}).lean(),
            Notification.find({
                $or: [
                    { relatedEntityType: 'booking' },
                    { link: /\/(bookings|finding|chat|provider-app\/jobs)\/[a-f0-9]{24}/i },
                ],
            }).lean(),
        ]);

    const bookingIds = new Set(bookings.map((b) => toId(b._id)));
    const settlementIds = new Set(settlements.map((s) => toId(s._id)));

    const orphanLedger = ledgerEntries.filter((e) => e.bookingId && !bookingIds.has(toId(e.bookingId)));
    const protectedLedger = orphanLedger.filter(
        (e) => (e.settlementId && settlementIds.has(toId(e.settlementId))) || Boolean(e.withdrawalId)
    );
    const removableTestLedger = orphanLedger.filter((e) => !protectedLedger.includes(e));

    const orphanInvoices = invoices.filter((i) => !bookingIds.has(toId(i.bookingId)));
    const invoicesWithGatewayRef = orphanInvoices.filter((i) => Boolean(String(i.paymentReference || '').trim()));
    const removableOrphanInvoices = orphanInvoices.filter((i) => !invoicesWithGatewayRef.includes(i));

    const orphanMessages = messages.filter((m) => !bookingIds.has(toId(m.bookingId)));
    const orphanReviews = reviews.filter((r) => r.bookingId && !bookingIds.has(toId(r.bookingId)));
    const orphanNotifications = notifications.filter((n) => {
        if (n.relatedEntityType === 'booking' && n.relatedEntityId && HEX_ID_RE.test(n.relatedEntityId)) {
            return !bookingIds.has(String(n.relatedEntityId));
        }
        const m = String(n.link || '').match(/\/(?:bookings|finding|chat|provider-app\/jobs)\/([a-f0-9]{24})/i);
        return Boolean(m && !bookingIds.has(m[1]));
    });

    console.log('\n--- Planned Reconciliation Summary ---');
    console.log({
        removableTestLedgerEntries: removableTestLedger.length,
        protectedLedgerEntriesWithSettlementOrWithdrawal: protectedLedger.length,
        orphanInvoices: orphanInvoices.length,
        orphanInvoicesWithGatewayPaymentRef: invoicesWithGatewayRef.length,
        orphanMessages: orphanMessages.length,
        orphanReviews: orphanReviews.length,
        orphanNotifications: orphanNotifications.length,
        invoiceAction: ALLOW_ORPHAN_INVOICE_REMOVAL ? 'DELETE_TEST_ORPHAN_INVOICES' : 'VOID_ORPHAN_INVOICES_PRESERVED',
    });

    const impact = aggregateLedgerEntries(removableTestLedger);
    console.log(
        `Financial delta from removable orphan ledger entries: cash=${inr(impact.cashCollectedPaise)}, netEarnings=${inr(impact.netEarningsPaise)}, dues=${inr(impact.companyDuesAccruedPaise)}, onlinePayout=${inr(impact.onlinePayoutEarnedPaise)}`
    );

    if (protectedLedger.length > 0 || invoicesWithGatewayRef.length > 0) {
        console.log('\n[SAFETY] Protected records with gateway/settlement/withdrawal links will NEVER be auto-deleted:');
        for (const e of protectedLedger) console.log(`  - Ledger ${toId(e._id)} (booking ${toId(e.bookingId)})`);
        for (const i of invoicesWithGatewayRef) console.log(`  - Invoice ${i.invoiceNumber} (ref ${i.paymentReference})`);
    }

    if (!APPLY) {
        console.log('\nDRY-RUN COMPLETE. No documents were modified.');
        console.log('To apply after reviewing backup plan and confirming records are test-only:');
        console.log('  node backend/scripts/repairBookingOrphans.mjs --apply --confirm-test-cleanup');
        console.log('Add --remove-test-invoices only if orphan invoices should be removed instead of voided.\n');
        await mongoose.disconnect();
        return;
    }

    // 1. Write full JSON backup BEFORE making any mutation
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(BACKUP_DIR, `orphan-cleanup-${stamp}.json`);
    await fs.writeFile(
        backupFile,
        JSON.stringify(
            {
                createdAt: new Date().toISOString(),
                database: conn.connection.name,
                removableTestLedger,
                orphanInvoices: removableOrphanInvoices,
                orphanMessages,
                orphanReviews,
                orphanNotifications,
            },
            null,
            2
        ),
        'utf8'
    );
    console.log(`\nBackup saved: ${backupFile}`);

    // 2. Apply cleanup atomically in a single transaction
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            if (removableTestLedger.length > 0) {
                await ProviderLedgerEntry.deleteMany({
                    _id: { $in: removableTestLedger.map((e) => e._id) },
                }).session(session);
            }
            if (orphanMessages.length > 0) {
                await BookingMessage.deleteMany({
                    _id: { $in: orphanMessages.map((m) => m._id) },
                }).session(session);
            }
            if (orphanReviews.length > 0) {
                await Review.deleteMany({
                    _id: { $in: orphanReviews.map((r) => r._id) },
                }).session(session);
            }
            if (orphanNotifications.length > 0) {
                await Notification.deleteMany({
                    _id: { $in: orphanNotifications.map((n) => n._id) },
                }).session(session);
            }
            if (removableOrphanInvoices.length > 0) {
                if (ALLOW_ORPHAN_INVOICE_REMOVAL) {
                    await Invoice.deleteMany({
                        _id: { $in: removableOrphanInvoices.map((i) => i._id) },
                    }).session(session);
                } else {
                    const now = new Date();
                    for (const inv of removableOrphanInvoices) {
                        if (inv.status !== 'VOID') {
                            await Invoice.updateOne(
                                { _id: inv._id },
                                {
                                    $set: { status: 'VOID' },
                                    $push: {
                                        adjustments: {
                                            type: 'adjustment',
                                            amountPaise: Number(inv.totalDuePaise || 0),
                                            reason: 'Voided during audited orphan cleanup (parent booking missing)',
                                            reference: inv.serviceId || toId(inv.bookingId),
                                            createdAt: now,
                                        },
                                    },
                                }
                            ).session(session);
                        }
                    }
                }
            }

            await BillingAuditLog.create(
                [
                    {
                        action: 'ORPHAN_CLEANUP_APPLIED',
                        entityType: 'RECONCILIATION',
                        entityId: stamp,
                        actorRole: 'system_script',
                        reason: 'Backed-up transactional cleanup of verified orphan test booking records',
                        metadata: {
                            backupFile,
                            deletedLedgerEntries: removableTestLedger.length,
                            deletedMessages: orphanMessages.length,
                            deletedReviews: orphanReviews.length,
                            deletedNotifications: orphanNotifications.length,
                            invoiceAction: ALLOW_ORPHAN_INVOICE_REMOVAL ? 'DELETED' : 'VOIDED',
                            invoicesAffected: removableOrphanInvoices.length,
                            financialDeltaPaise: {
                                cashCollectedPaise: impact.cashCollectedPaise,
                                netEarningsPaise: impact.netEarningsPaise,
                                companyDuesAccruedPaise: impact.companyDuesAccruedPaise,
                            },
                        },
                    },
                ],
                { session }
            );
        });
    } finally {
        await session.endSession();
    }

    invalidateAllBillingCaches();
    console.log('Cleanup committed cleanly. Re-run auditBookingOrphans.mjs to verify zero remaining orphans.\n');
    await mongoose.disconnect();
};

run().catch(async (err) => {
    console.error('Orphan repair failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
