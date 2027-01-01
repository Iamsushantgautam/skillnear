import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
    IST_TIMEZONE,
    getIstParts,
    getIstDateKey,
    isSameIstDay,
    isUtcMidnight,
    istLocalToUtcDate,
    getIstDayBoundsUtc,
    getIstMonthBoundsUtc,
    parseIncomingBookingDate,
    formatIstDateTime,
    formatIstDate,
    formatIstBookingDate,
} from '../utils/istTime.js';
import {
    formatDateTime as clientFormatDateTime,
    formatBookingDate as clientFormatBookingDate,
    computeElapsedDuration,
    getIstDateKey as clientGetIstDateKey,
} from '../../client/src/utils/bookingTime.js';
import {
    formatDateTime as adminFormatDateTime,
    formatBookingDate as adminFormatBookingDate,
} from '../admin/src/utils/istTime.js';
import { generateInvoicePdfBuffer } from '../utils/invoicePdfGenerator.js';

test('UTC 15:07 converts to 8:37 PM IST consistently across backend, client, admin, and PDF', () => {
    const utcIso = '2026-12-29T15:07:00.000Z';
    const expected = '29 Dec 2026, 8:37 PM';

    assert.equal(IST_TIMEZONE, 'Asia/Kolkata');
    assert.equal(formatIstDateTime(utcIso), expected);
    assert.equal(clientFormatDateTime(utcIso), expected);
    assert.equal(adminFormatDateTime(utcIso), expected);

    const parts = getIstParts(utcIso);
    assert.deepEqual(parts, {
        year: 2026,
        month: 12,
        day: 29,
        hour: 20,
        minute: 37,
        second: 0,
    });

    const pdf = generateInvoicePdfBuffer({
        invoiceNumber: 'INV-2026-000099',
        serviceId: '1122334455667788',
        issuedAt: utcIso,
        serviceDate: utcIso,
        serviceStartedAt: utcIso,
        serviceCompletedAt: '2026-12-29T16:07:00.000Z',
        issuer: { businessName: 'SkillNear', supportEmail: 'support@skillnear.in' },
        customerSnapshot: { name: 'Riya', address: 'Lucknow' },
        providerSnapshot: { name: 'Arjun' },
        categoryName: 'Plumbers',
        bookingMode: 'FIXED_PRICE',
        items: [{ title: 'Tap Repair', quantity: 1, unitRatePaise: 15000, amountPaise: 15000 }],
        subtotalPaise: 15000,
        totalDuePaise: 15000,
        amountPaidPaise: 15000,
        outstandingPaise: 0,
        paymentMethod: 'Cash',
        paymentStatus: 'paid',
    });
    const pdfText = pdf.toString('latin1');
    assert.ok(pdfText.includes('29 Dec 2026, 8:37 PM'));
    assert.ok(pdfText.includes('29 Dec 2026, 9:37 PM'));
});

test('prevents fake 5:30 AM from date-only booking payloads and legacy UTC-midnight records', () => {
    const serverNow = new Date('2026-12-29T15:07:00.000Z'); // 8:37 PM IST

    // Date-only "As soon as available" must use real current server UTC time (never 00:00:00Z!)
    const immediate = parseIncomingBookingDate('2026-12-29', 'As soon as available', serverNow);
    assert.equal(immediate.toISOString(), '2026-12-29T15:07:00.000Z');
    assert.equal(formatIstDateTime(immediate), '29 Dec 2026, 8:37 PM');

    // Date-only with explicit IST slot parses as IST -> UTC
    const scheduled = parseIncomingBookingDate('2026-12-29', '10:30 AM', serverNow);
    assert.equal(scheduled.toISOString(), '2026-12-29T05:00:00.000Z');
    assert.equal(formatIstDateTime(scheduled), '29 Dec 2026, 10:30 AM');

    // Legacy UTC-midnight record must show date only, NEVER fabricated 5:30 AM
    const legacyMidnight = '2026-12-29T00:00:00.000Z';
    assert.equal(isUtcMidnight(legacyMidnight), true);
    assert.equal(formatIstBookingDate(legacyMidnight), '29 Dec 2026');
    assert.equal(clientFormatBookingDate(legacyMidnight), '29 Dec 2026');
    assert.equal(adminFormatBookingDate(legacyMidnight), '29 Dec 2026');
    assert.ok(!clientFormatBookingDate(legacyMidnight).includes('5:30'));
});

test('overnight bookings, IST date rollover, and IST calendar day/month boundaries work accurately', () => {
    const beforeMidnightIst = '2026-12-29T18:29:59.000Z'; // 29 Dec 2026, 11:59 PM IST
    const atMidnightIst = '2026-12-29T18:30:00.000Z';     // 30 Dec 2026, 12:00 AM IST

    assert.equal(getIstDateKey(beforeMidnightIst), '2026-12-29');
    assert.equal(getIstDateKey(atMidnightIst), '2026-12-30');
    assert.equal(clientGetIstDateKey(beforeMidnightIst), '2026-12-29');
    assert.equal(clientGetIstDateKey(atMidnightIst), '2026-12-30');
    assert.equal(isSameIstDay(beforeMidnightIst, atMidnightIst), false);

    // Overnight elapsed duration crosses IST midnight properly
    const elapsed = computeElapsedDuration('2026-12-29T18:00:00.000Z', '2026-12-29T19:30:00.000Z');
    assert.equal(elapsed.totalMinutes, 90);
    assert.equal(elapsed.label, '1 hour 30 minutes');
    assert.equal(elapsed.sameDay, false);

    // IST day bounds for 29 Dec 2026
    const dayBounds = getIstDayBoundsUtc('2026-12-29');
    assert.equal(dayBounds.start.toISOString(), '2026-12-28T18:30:00.000Z');
    assert.equal(dayBounds.end.toISOString(), '2026-12-29T18:29:59.999Z');

    // IST month bounds for Dec 2026
    const monthBounds = getIstMonthBoundsUtc(2026, 12);
    assert.equal(monthBounds.start.toISOString(), '2026-11-30T18:30:00.000Z');
    assert.equal(monthBounds.end.toISOString(), '2026-12-31T18:29:59.999Z');

    // IST wall-clock helper
    assert.equal(istLocalToUtcDate('2026-12-29', 20, 37).toISOString(), '2026-12-29T15:07:00.000Z');
});

test('missing or invalid timestamps return Unavailable (never fake dates or 5:30 AM)', () => {
    for (const bad of [null, undefined, '', 'not-a-date', NaN]) {
        assert.equal(formatIstDateTime(bad), 'Unavailable');
        assert.equal(formatIstDate(bad), 'Unavailable');
        assert.equal(clientFormatDateTime(bad), 'Unavailable');
        assert.equal(adminFormatDateTime(bad), 'Unavailable');
    }
});

test('displayed IST time is invariant under different host timezones (UTC and America/New_York)', () => {
    const istModuleUrl = new URL('../utils/istTime.js', import.meta.url).href;
    const script = `
      import { formatIstDateTime } from ${JSON.stringify(istModuleUrl)};
      console.log(formatIstDateTime('2026-12-29T15:07:00.000Z'));
    `;
    const utcOut = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, TZ: 'UTC' },
        encoding: 'utf8',
    }).trim();
    const nyOut = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, TZ: 'America/New_York' },
        encoding: 'utf8',
    }).trim();
    assert.equal(utcOut, '29 Dec 2026, 8:37 PM');
    assert.equal(nyOut, '29 Dec 2026, 8:37 PM');
});
