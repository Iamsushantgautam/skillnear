import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import Booking from '../models/Booking.js';
import BookingPaymentRecord from '../models/BookingPaymentRecord.js';
import ProviderSettlement from '../models/ProviderSettlement.js';
import ProviderLedgerEntry from '../models/ProviderLedgerEntry.js';
import BillingSettings from '../models/BillingSettings.js';
import BillingRule from '../models/BillingRule.js';
import BillingAuditLog from '../models/BillingAuditLog.js';
import Counter from '../models/Counter.js';
import Invoice from '../models/Invoice.js';
import Notification from '../models/Notification.js';
import PushSubscription from '../models/PushSubscription.js';
import Withdrawal from '../models/Withdrawal.js';
import {
    getUpiConfig,
    getUpiPublicStatus,
    requireUpiConfig,
    buildUpiQrPayload,
    normalizeUtr,
} from '../services/upiPaymentService.js';
import {
    buildBookingUpiQr,
    submitBookingUtrPayment,
    adminRejectBookingUtrPayment,
    finalizeBookingOnlinePayment,
} from '../services/paymentFinalizationService.js';
import {
    aggregateLedgerEntries,
    createSettlementOrder,
    submitSettlementUtr,
    adminRejectSettlementUtr,
    verifyAndFinalizeSettlement,
    recordBookingCompletionLedger,
    getProviderCompletedBookingHistory,
    getProviderFinancialSummary,
    resolveServerLedgerMode,
} from '../services/settlementLedgerService.js';

const makeId = () => new mongoose.Types.ObjectId();

const withEnv = async (patch, fn) => {
    const prev = {};
    for (const [k, v] of Object.entries(patch)) {
        prev[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    try {
        return await fn();
    } finally {
        for (const [k, v] of Object.entries(prev)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
};

const matchFilter = (doc, filter = {}) => {
    if (!filter || Object.keys(filter).length === 0) return true;
    for (const [k, v] of Object.entries(filter)) {
        if (k === '$and') {
            if (!v.every((c) => matchFilter(doc, c))) return false;
            continue;
        }
        if (k === '$or') {
            if (!v.some((c) => matchFilter(doc, c))) return false;
            continue;
        }
        const dv = k.split('.').reduce((acc, p) => (acc == null ? undefined : acc[p]), doc);
        if (v && typeof v === 'object' && !(v instanceof mongoose.Types.ObjectId) && !(v instanceof Date)) {
            if ('$exists' in v && Boolean(v.$exists) !== (dv !== undefined)) return false;
            if ('$ne' in v) {
                if (v.$ne === null) {
                    if (dv === null || dv === undefined) return false;
                } else if (String(dv) === String(v.$ne)) return false;
            }
            if ('$gt' in v && !(Number(dv) > Number(v.$gt))) return false;
            if ('$in' in v && !v.$in.map(String).includes(String(dv))) return false;
            if ('$nin' in v && v.$nin.map(String).includes(String(dv))) return false;
            continue;
        }
        if (v === null) {
            if (dv !== null && dv !== undefined) return false;
        } else if (String(dv) !== String(v)) return false;
    }
    return true;
};

const wrapDoc = (doc, store) => {
    if (!doc) return null;
    if (typeof doc.save === 'function') return doc;
    return Object.assign(doc, {
        toObject() {
            const out = { ...doc };
            delete out.save;
            delete out.toObject;
            return out;
        },
        async save() {
            const idx = store.findIndex((x) => String(x._id) === String(doc._id));
            if (idx >= 0) store[idx] = doc;
            else store.push(doc);
            return doc;
        },
    });
};

const wrapChain = (result) => {
    const clone = (val) => {
        if (Array.isArray(val)) return val.map((x) => (x && typeof x === 'object' ? { ...x } : x));
        if (val && typeof val === 'object') {
            const copy = { ...val };
            delete copy.save;
            delete copy.toObject;
            return copy;
        }
        return val;
    };
    const obj = {
        select() { return obj; },
        sort() { return obj; },
        skip() { return obj; },
        limit() { return obj; },
        session() { return obj; },
        populate() { return obj; },
        lean() { return Promise.resolve(clone(result)); },
        then(res, rej) { return Promise.resolve(result).then(res, rej); },
        catch(rej) { return Promise.resolve(result).catch(rej); },
    };
    return obj;
};

const withStore = async (fn) => {
    const stores = {
        bookings: [],
        records: [],
        settlements: [],
        ledger: [],
        audits: [],
        counters: {},
        invoices: [],
    };
    const origs = new Map();
    const patch = (model, name, impl) => {
        const key = `${model.modelName}.${name}`;
        if (!origs.has(key)) origs.set(key, [model, name, model[name]]);
        model[name] = impl;
    };
    try {
        patch(BillingSettings, 'findById', () => wrapChain({
            _id: 'global',
            version: 1,
            settlementRestrictionEnabled: true,
            maxOutstandingDuePaise: 50000,
            warningThresholdPaise: 30000,
            allowPartialSettlement: true,
            minPartialSettlementPaise: 5000,
            defaultCustomerTaxBps: 0,
            defaultProviderCommissionBps: 2000,
        }));
        patch(BillingRule, 'find', () => wrapChain([]));
        patch(BillingAuditLog, 'create', async (doc) => {
            const d = Array.isArray(doc) ? doc[0] : doc;
            const created = { _id: makeId(), ...d, createdAt: new Date() };
            stores.audits.push(created);
            return created;
        });
        patch(Counter, 'findOneAndUpdate', async (filter) => {
            const k = filter._id;
            stores.counters[k] = (stores.counters[k] || 0) + 1;
            return { _id: k, seq: stores.counters[k] };
        });
        patch(Notification, 'findOne', () => wrapChain(null));
        patch(Notification, 'create', async (d) => d);
        patch(Notification, 'countDocuments', async () => 0);
        patch(PushSubscription, 'find', () => wrapChain([]));
        patch(Withdrawal, 'find', () => wrapChain([]));
        patch(Invoice, 'findOne', () => wrapChain(null));
        patch(Invoice, 'create', async (d) => {
            const inv = { _id: makeId(), ...d };
            stores.invoices.push(inv);
            return inv;
        });

        // Booking mocks
        patch(Booking, 'findById', (id) => wrapChain(wrapDoc(stores.bookings.find((b) => String(b._id) === String(id)) || null, stores.bookings)));
        patch(Booking, 'findOne', (filter) => wrapChain(wrapDoc(stores.bookings.find((b) => matchFilter(b, filter)) || null, stores.bookings)));
        patch(Booking, 'find', (filter) => wrapChain(stores.bookings.filter((b) => matchFilter(b, filter))));
        patch(Booking, 'updateOne', async (filter, update) => {
            const b = stores.bookings.find((x) => matchFilter(x, filter));
            if (!b) return { matchedCount: 0, modifiedCount: 0 };
            for (const [k, v] of Object.entries(update.$set || {})) {
                if (k.includes('.')) {
                    const parts = k.split('.');
                    let cur = b;
                    for (let i = 0; i < parts.length - 1; i++) {
                        cur[parts[i]] = cur[parts[i]] || {};
                        cur = cur[parts[i]];
                    }
                    cur[parts[parts.length - 1]] = v;
                } else {
                    b[k] = v;
                }
            }
            return { matchedCount: 1, modifiedCount: 1 };
        });
        patch(Booking, 'findOneAndUpdate', async (filter, update) => {
            const b = stores.bookings.find((x) => matchFilter(x, filter));
            if (!b) return null;
            Object.assign(b, update.$set || {});
            if (update.$push?.statusHistory) {
                b.statusHistory = [...(b.statusHistory || []), update.$push.statusHistory];
            }
            return wrapDoc(b, stores.bookings);
        });

        // BookingPaymentRecord mocks
        patch(BookingPaymentRecord, 'findOne', (filter) => wrapChain(stores.records.find((r) => matchFilter(r, filter)) || null));
        patch(BookingPaymentRecord, 'create', async (doc) => {
            if (stores.records.some((r) => String(r.bookingId) === String(doc.bookingId))) {
                const err = new Error('duplicate bookingId');
                err.code = 11000;
                throw err;
            }
            if (stores.records.some((r) => r.paymentReference === doc.paymentReference || (doc.utrNumber && r.utrNumber === doc.utrNumber))) {
                const err = new Error('duplicate utr');
                err.code = 11000;
                throw err;
            }
            const created = { _id: makeId(), ...doc };
            stores.records.push(created);
            return created;
        });

        // ProviderSettlement mocks
        patch(ProviderSettlement, 'findById', (id) => wrapChain(wrapDoc(stores.settlements.find((s) => String(s._id) === String(id)) || null, stores.settlements)));
        patch(ProviderSettlement, 'findOne', (filter) => wrapChain(wrapDoc(stores.settlements.find((s) => matchFilter(s, filter)) || null, stores.settlements)));
        patch(ProviderSettlement, 'find', (filter) => wrapChain(stores.settlements.filter((s) => matchFilter(s, filter))));
        patch(ProviderSettlement, 'create', async (doc) => {
            const d = Array.isArray(doc) ? doc[0] : doc;
            const created = wrapDoc({ _id: makeId(), status: 'CREATED', createdAt: new Date(), ...d }, stores.settlements);
            stores.settlements.push(created);
            return Array.isArray(doc) ? [created] : created;
        });
        patch(ProviderSettlement, 'updateOne', async (filter, update) => {
            const s = stores.settlements.find((x) => matchFilter(x, filter));
            if (!s) return { matchedCount: 0, modifiedCount: 0 };
            Object.assign(s, update.$set || {});
            return { matchedCount: 1, modifiedCount: 1 };
        });
        patch(ProviderSettlement, 'updateMany', async (filter, update) => {
            let count = 0;
            for (const s of stores.settlements) {
                if (matchFilter(s, filter)) {
                    Object.assign(s, update.$set || {});
                    count += 1;
                }
            }
            return { matchedCount: count, modifiedCount: count };
        });
        patch(ProviderSettlement, 'findOneAndUpdate', async (filter, update) => {
            const s = stores.settlements.find((x) => matchFilter(x, filter));
            if (!s) return null;
            Object.assign(s, update.$set || {});
            return wrapDoc(s, stores.settlements);
        });

        // ProviderLedgerEntry mocks
        patch(ProviderLedgerEntry, 'find', (filter) => wrapChain(stores.ledger.filter((e) => matchFilter(e, filter))));
        patch(ProviderLedgerEntry, 'findOne', (filter) => wrapChain(stores.ledger.find((e) => matchFilter(e, filter)) || null));
        patch(ProviderLedgerEntry, 'create', async (doc) => {
            const d = Array.isArray(doc) ? doc[0] : doc;
            if (stores.ledger.some((e) => e.eventId === d.eventId)) {
                const err = new Error('duplicate eventId');
                err.code = 11000;
                throw err;
            }
            const created = { _id: makeId(), createdAt: new Date(), ...d };
            stores.ledger.push(created);
            return Array.isArray(doc) ? [created] : created;
        });

        return await fn(stores);
    } finally {
        for (const [model, name, fnOrig] of origs.values()) {
            model[name] = fnOrig;
        }
    }
};

describe('Direct UPI QR + Admin UTR verification (zero Razorpay)', () => {
    test('fails closed when UPI_MERCHANT_VPA is missing or invalid (no hardcoded fallback)', async () => {
        await withEnv({ UPI_MERCHANT_VPA: undefined }, async () => {
            assert.equal(getUpiConfig().configured, false);
            assert.equal(getUpiPublicStatus().configured, false);
            assert.equal(getUpiPublicStatus().merchantVpa, '');
            assert.throws(() => requireUpiConfig(), (err) => err.statusCode === 503 && err.code === 'UPI_NOT_CONFIGURED');
            await assert.rejects(
                () => buildUpiQrPayload({ amountPaise: 50000, reference: 'SN-1' }),
                (err) => err.statusCode === 503 && err.code === 'UPI_NOT_CONFIGURED'
            );
            await assert.rejects(
                () => buildBookingUpiQr({ booking: { _id: makeId(), serviceOrderId: 'SN-1' }, amountPaise: 50000 }),
                (err) => err.statusCode === 503 && err.code === 'UPI_NOT_CONFIGURED'
            );
        });

        await withEnv({ UPI_MERCHANT_VPA: 'not-a-valid-vpa' }, async () => {
            assert.equal(getUpiConfig().configured, false);
            assert.equal(getUpiConfig().invalidFormat, true);
            assert.throws(() => requireUpiConfig(), (err) => err.statusCode === 503 && err.code === 'UPI_NOT_CONFIGURED');
        });
    });

    test('generates booking UPI QR with exact payee VPA, exact amount, and reference', async () => {
        await withEnv({ UPI_MERCHANT_VPA: 'skillnear@icici', UPI_MERCHANT_NAME: 'SkillNear Pvt Ltd' }, async () => {
            const qr = await buildBookingUpiQr({
                booking: { _id: makeId(), serviceOrderId: 'SN-2027-001' },
                amountPaise: 123450,
            });
            assert.equal(qr.upiVpa, 'skillnear@icici');
            assert.equal(qr.amountPaise, 123450);
            assert.equal(qr.ref, 'SN-2027-001');
            assert.equal(qr.realMoney, true);
            assert.equal(qr.isTestMode, false);
            assert.ok(qr.upiUri.includes('pa=skillnear%40icici'));
            assert.ok(qr.upiUri.includes('am=1234.50'));
            assert.ok(qr.upiUri.includes('tr=SN-2027-001'));
            assert.ok(qr.imageUrl.startsWith('data:image/png;base64,'));
        });
    });

    test('booking UTR flow stays pending until admin verifies, blocks duplicates across bookings & settlements, and allows resubmission after reject', async () => {
        await withEnv({ UPI_MERCHANT_VPA: 'skillnear@icici', UPI_MERCHANT_NAME: 'SkillNear' }, async () => {
            await withStore(async (stores) => {
                const customerId = makeId();
                const providerId = makeId();
                const adminId = makeId();
                const bookingA = wrapDoc({
                    _id: makeId(),
                    serviceOrderId: 'SN-A-1',
                    user: customerId,
                    provider: providerId,
                    status: 'delivered',
                    paymentStatus: 'pending',
                    paymentMode: 'Pending',
                    paymentMethod: 'pending',
                    subtotal: 1000,
                    subtotalPaise: 100000,
                    totalPrice: 1000,
                    totalPricePaise: 100000,
                    discountPaise: 0,
                    currency: 'INR',
                    serviceOtpVerifiedAt: new Date(),
                    statusHistory: [],
                    utrHistory: [],
                }, stores.bookings);
                const bookingB = wrapDoc({
                    ...bookingA.toObject(),
                    _id: makeId(),
                    serviceOrderId: 'SN-B-2',
                    statusHistory: [],
                    utrHistory: [],
                }, stores.bookings);
                stores.bookings.push(bookingA, bookingB);

                // Invalid UTR rejected
                assert.throws(() => normalizeUtr('bad!'), (err) => err.statusCode === 400 && err.code === 'INVALID_UTR');

                // Submit UTR on Booking A -> strictly stays pending!
                const subA = await submitBookingUtrPayment({
                    bookingId: bookingA._id,
                    utrNumber: '412345678901',
                    actorId: providerId,
                    actorRole: 'provider',
                });
                assert.equal(subA.submitted, true);
                assert.equal(subA.paymentStatus, 'pending');
                assert.equal(subA.utrStatus, 'PENDING_VERIFICATION');
                assert.equal(bookingA.paymentStatus, 'pending');
                assert.equal(bookingA.status, 'delivered');
                assert.equal(stores.records.length, 0);
                assert.equal(stores.ledger.length, 0);

                // Replaying same UTR on same booking is idempotent
                const replaySub = await submitBookingUtrPayment({
                    bookingId: bookingA._id,
                    utrNumber: '412345678901',
                    actorId: customerId,
                    actorRole: 'customer',
                });
                assert.equal(replaySub.alreadySubmitted, true);

                // Duplicate UTR on Booking B rejected with 409 DUPLICATE_UTR
                await assert.rejects(
                    () => submitBookingUtrPayment({
                        bookingId: bookingB._id,
                        utrNumber: '412345678901',
                        actorId: providerId,
                        actorRole: 'provider',
                    }),
                    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_UTR'
                );

                // Non-admin cannot verify Booking A
                await assert.rejects(
                    () => finalizeBookingOnlinePayment({
                        bookingId: bookingA._id,
                        actorId: providerId,
                        actorRole: 'provider',
                        confirmationSource: 'UPI_ADMIN_VERIFIED',
                        verifiedPaymentReference: '412345678901',
                        verifiedAmountPaise: 100000,
                    }),
                    (err) => err.statusCode === 403 && err.code === 'FORBIDDEN_ACTION'
                );

                // Admin rejects UTR -> clears slot and allows resubmission
                await assert.rejects(
                    () => adminRejectBookingUtrPayment({
                        bookingId: bookingA._id,
                        actorId: adminId,
                        actorRole: 'admin',
                        reason: 'no',
                    }),
                    (err) => err.statusCode === 400 && err.code === 'REASON_REQUIRED'
                );
                const rej = await adminRejectBookingUtrPayment({
                    bookingId: bookingA._id,
                    actorId: adminId,
                    actorRole: 'admin',
                    reason: 'UTR not found in bank statement',
                });
                assert.equal(rej.rejected, true);
                assert.equal(bookingA.utrNumber, '');
                assert.equal(bookingA.utrStatus, 'REJECTED');
                assert.equal(bookingA.paymentStatus, 'pending');

                // Provider submits corrected UTR
                await submitBookingUtrPayment({
                    bookingId: bookingA._id,
                    utrNumber: '499999999999',
                    actorId: providerId,
                    actorRole: 'provider',
                });

                // Amount mismatch rejected on admin verify
                await assert.rejects(
                    () => finalizeBookingOnlinePayment({
                        bookingId: bookingA._id,
                        actorId: adminId,
                        actorRole: 'admin',
                        confirmationSource: 'UPI_ADMIN_VERIFIED',
                        verifiedPaymentReference: '499999999999',
                        verifiedAmountPaise: 90000,
                    }),
                    (err) => err.statusCode === 400 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
                );

                // Admin verifies exact amount -> marks Paid, writes LIVE ledger ONCE
                const verified = await finalizeBookingOnlinePayment({
                    bookingId: bookingA._id,
                    actorId: adminId,
                    actorRole: 'admin',
                    confirmationSource: 'UPI_ADMIN_VERIFIED',
                    verifiedPaymentReference: '499999999999',
                    verifiedAmountPaise: 100000,
                });
                assert.equal(verified.confirmed, true);
                assert.equal(verified.alreadyPaid, false);
                assert.equal(verified.ledgerMode, 'LIVE');
                assert.equal(bookingA.paymentStatus, 'paid');
                assert.equal(bookingA.status, 'completed');
                assert.equal(bookingA.utrStatus, 'VERIFIED');
                assert.equal(stores.records.length, 1);
                assert.equal(stores.records[0].confirmationSource, 'UPI_ADMIN_VERIFIED');
                assert.equal(stores.records[0].isSimulated, false);

                // Repeat verify call is strictly idempotent
                const ledgerCountBefore = stores.ledger.length;
                const verifyAgain = await finalizeBookingOnlinePayment({
                    bookingId: bookingA._id,
                    actorId: adminId,
                    actorRole: 'admin',
                    confirmationSource: 'UPI_ADMIN_VERIFIED',
                    verifiedPaymentReference: '499999999999',
                    verifiedAmountPaise: 100000,
                });
                assert.equal(verifyAgain.alreadyPaid, true);
                assert.equal(stores.ledger.length, ledgerCountBefore);
            });
        });
    });

    test('Direct UPI settlement reuses QR + UTR + admin verification, rejects cross-collection duplicate UTR, and clears dues once', async () => {
        await withStore(async (stores) => {
            const providerId = makeId();
            const adminId = makeId();
            const bookingId = makeId();

            // Fail closed when UPI_MERCHANT_VPA is unset
            await withEnv({ UPI_MERCHANT_VPA: undefined }, async () => {
                await assert.rejects(
                    () => createSettlementOrder({ providerId, amountPaise: 20000 }),
                    (err) => err.statusCode === 503 && err.code === 'UPI_NOT_CONFIGURED'
                );
            });

            await withEnv({ UPI_MERCHANT_VPA: 'skillnear@icici', UPI_MERCHANT_NAME: 'SkillNear' }, async () => {
                // Seed genuine verified cash booking creating ₹200 dues + verified booking payment record
                stores.ledger.push(
                    { _id: makeId(), eventId: `booking:${bookingId}:net_earnings`, ledgerMode: 'LIVE', providerId, bookingId, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 80000 },
                    { _id: makeId(), eventId: `booking:${bookingId}:cash_collected`, ledgerMode: 'LIVE', providerId, bookingId, entryType: 'BOOKING_CASH_COLLECTED', bucket: 'CASH_COLLECTED', direction: 'CREDIT', amountPaise: 100000 },
                    { _id: makeId(), eventId: `booking:${bookingId}:company_due`, ledgerMode: 'LIVE', providerId, bookingId, entryType: 'COMPANY_DUE_ACCRUED', bucket: 'COMPANY_DUES', direction: 'DEBIT', amountPaise: 20000 }
                );
                stores.records.push({
                    _id: makeId(),
                    bookingId,
                    providerId,
                    paymentReference: '488888888888',
                    utrNumber: '488888888888',
                    amountPaise: 100000,
                    confirmationSource: 'UPI_ADMIN_VERIFIED',
                    ledgerMode: 'LIVE',
                });

                const created = await createSettlementOrder({ providerId, amountPaise: 20000 });
                assert.equal(created.settlement.gateway, 'DIRECT_UPI');
                assert.equal(created.settlement.upiVpa, 'skillnear@icici');
                assert.ok(created.order.imageUrl.startsWith('data:image/png;base64,'));
                assert.equal(created.settlement.status, 'CREATED');

                // Dues remain ₹200 before verification
                let summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
                assert.equal(summary.outstandingDuePaise, 20000);
                assert.equal(summary.availableOnlineWithdrawalPaise, 0);

                // Cross-collection duplicate UTR from a booking is rejected
                await assert.rejects(
                    () => submitSettlementUtr({
                        providerId,
                        settlementId: created.settlement._id,
                        utrNumber: '488888888888',
                    }),
                    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_UTR'
                );

                // Valid UTR keeps settlement PENDING and dues unchanged until admin verifies
                const sub = await submitSettlementUtr({
                    providerId,
                    settlementId: created.settlement._id,
                    utrNumber: '477777777777',
                });
                assert.equal(sub.settlement.status, 'PENDING');
                assert.equal(sub.settlement.utrStatus, 'PENDING_VERIFICATION');
                summary = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
                assert.equal(summary.outstandingDuePaise, 20000);

                // Reject + resubmit flow
                const rej = await adminRejectSettlementUtr({
                    settlementId: created.settlement._id,
                    actorId: adminId,
                    reason: 'Amount not credited yet',
                });
                assert.equal(rej.settlement.utrNumber, '');
                assert.equal(rej.settlement.status, 'CREATED');

                await submitSettlementUtr({
                    providerId,
                    settlementId: created.settlement._id,
                    utrNumber: '466666666666',
                });

                // Admin verifies exact amount -> clears dues once
                const verified = await verifyAndFinalizeSettlement({
                    settlementId: created.settlement._id,
                    gatewayPaymentId: '466666666666',
                    expectedAmountPaise: 20000,
                    actorId: adminId,
                });
                assert.equal(verified.alreadyPaid, false);
                assert.equal(verified.settlement.status, 'PAID');
                assert.equal(verified.summary.outstandingDuePaise, 0);
                assert.equal(verified.summary.companyAmountReceivedPaise, 20000);

                // Replay does NOT double-credit
                const replay = await verifyAndFinalizeSettlement({
                    settlementId: created.settlement._id,
                    gatewayPaymentId: '466666666666',
                    expectedAmountPaise: 20000,
                    actorId: adminId,
                });
                assert.equal(replay.alreadyPaid, true);
                assert.equal(replay.summary.companyAmountReceivedPaise, 20000);
            });
        });
    });

    test('bidirectional dues offset: online clears cash dues, cash deducts from real online payout, and TEST records stay excluded', async () => {
        await withStore(async (stores) => {
            const providerId = makeId();
            const customerId = makeId();
            const adminId = makeId();

            assert.equal(resolveServerLedgerMode(), 'LIVE');

            // 1. Historical TEST booking exists in DB -> MUST be strictly excluded from active totals & provider history
            const testBooking = {
                _id: makeId(),
                serviceOrderId: 'SN-TEST-LEGACY',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'pending',
                isDemoPayment: true,
                recordType: 'TEST',
                demoPaymentStatus: 'paid',
                paymentMode: 'Online',
                totalPrice: 500,
                totalPricePaise: 50000,
                completedAt: new Date(),
            };
            stores.bookings.push(testBooking);
            stores.ledger.push(
                { _id: makeId(), eventId: `test:booking:${testBooking._id}:online_collected`, ledgerMode: 'TEST', providerId, bookingId: testBooking._id, entryType: 'BOOKING_ONLINE_COLLECTED', bucket: 'ONLINE_COLLECTED', direction: 'CREDIT', amountPaise: 50000 },
                { _id: makeId(), eventId: `test:booking:${testBooking._id}:net_earnings`, ledgerMode: 'TEST', providerId, bookingId: testBooking._id, entryType: 'PROVIDER_NET_EARNING_CREDITED', bucket: 'NET_EARNINGS', direction: 'CREDIT', amountPaise: 40000 },
                { _id: makeId(), eventId: `test:booking:${testBooking._id}:online_payout`, ledgerMode: 'TEST', providerId, bookingId: testBooking._id, entryType: 'ONLINE_PAYOUT_CREDITED', bucket: 'ONLINE_PAYOUT', direction: 'CREDIT', amountPaise: 40000 }
            );

            // 2. Genuine LIVE online booking ₹1,000 (20% comm -> ₹200 charge, ₹800 net, ₹800 payout)
            const bOnline = wrapDoc({
                _id: makeId(),
                serviceOrderId: 'SN-LIVE-ONL-1',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'paid',
                paymentMode: 'Online',
                paymentMethod: 'upi',
                subtotalPaise: 100000,
                totalPrice: 1000,
                totalPricePaise: 100000,
                discountPaise: 0,
                completedAt: new Date(),
                serviceOtpVerifiedAt: new Date(),
            }, stores.bookings);
            stores.bookings.push(bOnline);
            await recordBookingCompletionLedger(bOnline, adminId, { ledgerMode: 'LIVE' });

            let sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.onlineCollectedPaise, 100000);
            assert.equal(sum.netEarningsPaise, 80000);
            assert.equal(sum.availableOnlineWithdrawalPaise, 80000);
            assert.equal(sum.outstandingDuePaise, 0);

            // 3. Genuine LIVE cash booking ₹1,500 (20% comm -> ₹300 due). Auto-deducted from ₹800 online payout!
            const bCash1 = wrapDoc({
                _id: makeId(),
                serviceOrderId: 'SN-LIVE-CSH-1',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'paid',
                paymentMode: 'Cash',
                paymentMethod: 'cash_on_delivery',
                subtotalPaise: 150000,
                totalPrice: 1500,
                totalPricePaise: 150000,
                discountPaise: 0,
                completedAt: new Date(),
                serviceOtpVerifiedAt: new Date(),
            }, stores.bookings);
            stores.bookings.push(bCash1);
            await recordBookingCompletionLedger(bCash1, providerId, { ledgerMode: 'LIVE' });

            // Replay must NOT double-deduct
            await recordBookingCompletionLedger(bCash1, providerId, { ledgerMode: 'LIVE' });

            sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.cashCollectedPaise, 150000);
            assert.equal(sum.netEarningsPaise, 200000); // 800 + 1200
            assert.equal(sum.outstandingDuePaise, 0); // ₹300 cash due recovered from online payout!
            assert.equal(sum.availableOnlineWithdrawalPaise, 50000); // ₹800 - ₹300 = ₹500
            assert.equal(sum.companyAmountReceivedPaise, 50000); // ₹200 online retained + ₹300 recovered

            // 4. Second LIVE cash booking ₹3,500 (20% comm -> ₹700 due). Only ₹500 available -> ₹200 stays Outstanding Dues!
            const bCash2 = wrapDoc({
                _id: makeId(),
                serviceOrderId: 'SN-LIVE-CSH-2',
                user: customerId,
                provider: providerId,
                status: 'completed',
                paymentStatus: 'paid',
                paymentMode: 'Cash',
                paymentMethod: 'cash_on_delivery',
                subtotalPaise: 350000,
                totalPrice: 3500,
                totalPricePaise: 350000,
                discountPaise: 0,
                completedAt: new Date(),
                serviceOtpVerifiedAt: new Date(),
            }, stores.bookings);
            stores.bookings.push(bCash2);
            await recordBookingCompletionLedger(bCash2, providerId, { ledgerMode: 'LIVE' });

            sum = await getProviderFinancialSummary(providerId, { ledgerMode: 'LIVE' });
            assert.equal(sum.availableOnlineWithdrawalPaise, 0);
            assert.equal(sum.outstandingDuePaise, 20000); // ₹700 - ₹500 = ₹200 remaining!
            assert.equal(sum.companyAmountReceivedPaise, 100000); // ₹200 + ₹300 + ₹500

            // 5. Active provider history strictly excludes historical TEST booking
            const history = await getProviderCompletedBookingHistory(providerId);
            assert.equal(history.items.length, 3);
            assert.ok(history.items.every((i) => i.ledgerMode === 'LIVE'));
            assert.equal(history.totalOnlineBookingValuePaise, 100000);
            assert.equal(history.totalJobNetEarningsPaise, 480000); // 800 + 1200 + 2800

            // 6. Pure aggregator matches DB summary
            const liveEntries = stores.ledger.filter((e) => e.ledgerMode === 'LIVE');
            const agg = aggregateLedgerEntries(liveEntries, null, { ledgerMode: 'LIVE' });
            assert.equal(agg.outstandingDuePaise, 20000);
            assert.equal(agg.availableOnlineWithdrawalPaise, 0);
        });
    });
});
