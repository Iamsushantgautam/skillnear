/**
 * Idempotent migration script:
 * 1. Assigns unique 16-digit Service IDs to historical bookings missing serviceOrderId
 *    (never overwrites existing booking Service IDs).
 * 2. Issues one Invoice record per eligible historical booking missing an invoice
 *    (preserving any existing booking.invoiceNumber).
 *
 * Usage: node backend/scripts/backfillServiceAndInvoiceIds.mjs
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Invoice from '../models/Invoice.js';
import Counter from '../models/Counter.js';
import { ensureBookingIdsBackfilled } from '../utils/bookingIds.js';
import { isBookingEligibleForInvoice, issueInvoiceForBooking } from '../services/invoiceService.js';

dotenv.config({ path: new URL('../.env', import.meta.url) });

const run = async () => {
    const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!uri) {
        throw new Error('MONGO_URI is required to run this migration.');
    }
    await mongoose.connect(uri);

    let backfilledIds = 0;
    let issuedInvoices = 0;
    const cursor = Booking.find({}).cursor();
    for await (const booking of cursor) {
        const hadOrderId = Boolean(String(booking.serviceOrderId || '').trim());
        await ensureBookingIdsBackfilled(booking, Booking);
        if (!hadOrderId && booking.serviceOrderId) {
            backfilledIds += 1;
        }
        if (isBookingEligibleForInvoice(booking)) {
            const existing = await Invoice.exists({ bookingId: booking._id });
            if (!existing) {
                const issued = await issueInvoiceForBooking(booking, {
                    BookingModel: Booking,
                    InvoiceModel: Invoice,
                    CounterModel: Counter,
                });
                if (issued) issuedInvoices += 1;
            }
        }
    }

    console.log(
        `Migration complete. Backfilled Service IDs: ${backfilledIds}, Issued Invoices: ${issuedInvoices}`
    );
    await mongoose.disconnect();
};

run().catch(async (err) => {
    console.error('Migration failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
