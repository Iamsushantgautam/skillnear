import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    getActualDurationMinutes,
    formatDurationMinutes,
    serializeBooking,
    serializeBookingForProviderRequest,
} from '../utils/bookingSerializer.js';
import { computeDisplayDuration } from '../utils/istTime.js';
import { calculateBillingQuote, buildDefaultFallbackRules } from '../services/billingEngineService.js';

const TEST_BILLING_RULES = buildDefaultFallbackRules({
    version: 1,
    defaultCustomerTaxBps: 500,
    defaultProviderCommissionBps: 1000,
});
import { generateInvoicePdfBuffer } from '../utils/invoicePdfGenerator.js';

describe('actual service date, time & duration (Asia/Kolkata, minute boundaries)', () => {
    it('calculates visible minute-boundary duration across hidden seconds while preserving exact elapsed metrics', () => {
        // 29 Dec 2026, 8:36:45 PM IST -> 29 Dec 2026, 9:04:10 PM IST
        // Raw elapsed = 1645s (27m 25s), displayed minute difference = 28 minutes
        const hiddenSeconds = {
            startedAt: '2026-12-29T15:06:45.000Z',
            completedAt: '2026-12-29T15:34:10.000Z',
        };
        const detail = computeDisplayDuration(hiddenSeconds.startedAt, hiddenSeconds.completedAt);
        assert.equal(detail.totalMinutes, 28);
        assert.equal(detail.hours, 0);
        assert.equal(detail.minutes, 28);
        assert.equal(detail.label, '28 minutes');
        assert.equal(detail.sameDay, true);
        assert.equal(detail.exactElapsedMs, 1645000);
        assert.equal(detail.exactElapsedSeconds, 1645);
        assert.equal(detail.rawElapsedMinutes, 27);
        assert.equal(getActualDurationMinutes(hiddenSeconds), 28);

        // Customer & provider serializers expose 28 min display + separate exact elapsed fields
        const serialized = serializeBooking({
            _id: 'bk-sec',
            serviceOrderId: '8492061735624810',
            status: 'completed',
            ...hiddenSeconds,
            totalPrice: 300,
        });
        assert.equal(serialized.duration.actualMinutes, 28);
        assert.equal(serialized.duration.exactElapsedSeconds, 1645);
        assert.equal(serialized.duration.rawElapsedMinutes, 27);

        const providerView = serializeBookingForProviderRequest({
            _id: 'bk-sec-p',
            serviceOrderId: '8492061735624811',
            status: 'completed',
            ...hiddenSeconds,
            subtotalPaise: 30000,
            totalPricePaise: 30000,
        });
        assert.equal(providerView.duration.actualMinutes, 28);
        assert.equal(providerView.duration.exactElapsedSeconds, 1645);
        assert.equal(providerView.duration.rawElapsedMinutes, 27);
    });

    it('handles exact hours, same-day, overnight, multi-day, singular, and same-minute durations', () => {
        // 5:30 AM -> 10:30 AM IST (with hidden seconds) = 5 hours
        const exactFive = computeDisplayDuration('2026-12-29T00:00:50.000Z', '2026-12-29T05:00:05.000Z');
        assert.equal(exactFive.totalMinutes, 300);
        assert.equal(exactFive.label, '5 hours');

        // 5:30 AM -> 10:40 AM IST = 5 hours 10 minutes
        const sameDay = computeDisplayDuration('2026-12-29T00:00:00.000Z', '2026-12-29T05:10:00.000Z');
        assert.equal(sameDay.totalMinutes, 310);
        assert.equal(sameDay.label, '5 hours 10 minutes');

        // Overnight: 29 Dec 2026, 11:50:55 PM IST -> 30 Dec 2026, 12:10:05 AM IST = 20 minutes
        const overnightShort = computeDisplayDuration('2026-12-29T18:20:55.000Z', '2026-12-29T18:40:05.000Z');
        assert.equal(overnightShort.totalMinutes, 20);
        assert.equal(overnightShort.label, '20 minutes');
        assert.equal(overnightShort.sameDay, false);
        assert.equal(overnightShort.rawElapsedMinutes, 19);

        // Overnight: 29 Dec 2026, 11:30 PM -> 30 Dec 2026, 1:00 AM IST = 1 hour 30 minutes
        const overnight = computeDisplayDuration('2026-12-29T18:00:00.000Z', '2026-12-29T19:30:00.000Z');
        assert.equal(overnight.totalMinutes, 90);
        assert.equal(overnight.label, '1 hour 30 minutes');

        // Multi-day: 29 Dec 2026 10:00 AM -> 31 Dec 2026 12:15 PM = 50 hours 15 minutes
        const multiDay = computeDisplayDuration('2026-12-29T04:30:00.000Z', '2026-12-31T06:45:00.000Z');
        assert.equal(multiDay.totalMinutes, 3015);
        assert.equal(multiDay.label, '50 hours 15 minutes');

        // Singular units and zero
        assert.equal(formatDurationMinutes(61), '1 hour 1 minute');
        assert.equal(formatDurationMinutes(1), '1 minute');
        assert.equal(formatDurationMinutes(0), '< 1 minute');

        // Same minute: 00:00:00Z -> 00:00:59Z stays in the same minute = 0 (< 1 minute)
        const sameMinute = computeDisplayDuration('2026-12-29T00:00:00.000Z', '2026-12-29T00:00:59.000Z');
        assert.equal(sameMinute.totalMinutes, 0);
        assert.equal(sameMinute.label, '< 1 minute');
        assert.equal(sameMinute.exactElapsedSeconds, 59);
    });

    it('returns null for missing, invalid, incomplete, or inverted timestamps (completedAt < startedAt)', () => {
        assert.equal(computeDisplayDuration(null, null), null);
        assert.equal(computeDisplayDuration('invalid', '2026-12-29T05:00:00.000Z'), null);
        assert.equal(getActualDurationMinutes({ startedAt: null, completedAt: null }), null);
        assert.equal(getActualDurationMinutes({ startedAt: '2026-12-29T05:00:00.000Z', completedAt: null }), null);
        assert.equal(
            getActualDurationMinutes({
                startedAt: '2026-12-29T06:00:00.000Z',
                completedAt: '2026-12-29T05:00:00.000Z',
            }),
            null
        );

        const ongoing = serializeBooking({
            _id: 'bk-live',
            serviceOrderId: '8492061735624810',
            status: 'in_progress',
            startedAt: '2026-12-29T00:00:00.000Z',
            completedAt: null,
            totalPrice: 300,
        });
        assert.equal(ongoing.duration.actualStartedAt, '2026-12-29T00:00:00.000Z');
        assert.equal(ongoing.duration.actualCompletedAt, null);
        assert.equal(ongoing.duration.actualMinutes, null);
        assert.equal(ongoing.duration.exactElapsedMs, null);
    });

    it('recomputes 28 minutes from timestamps on PDF even when legacy actualDurationMinutes is 27', () => {
        const pdf = generateInvoicePdfBuffer({
            invoiceNumber: 'INV-2026-000002',
            serviceId: '8492061735624810',
            issuedAt: '2026-12-29T15:35:00.000Z',
            issuer: { businessName: 'SkillNear', supportEmail: 'support@skillnear.in' },
            customerSnapshot: { name: 'Asha', address: 'Lucknow' },
            providerSnapshot: { name: 'Rohan' },
            categoryName: 'Plumbers',
            bookingMode: 'FIXED_PRICE',
            serviceDate: '2026-12-29T15:00:00.000Z',
            serviceStartedAt: '2026-12-29T15:06:45.000Z',   // 29 Dec 2026, 8:36 PM IST
            serviceCompletedAt: '2026-12-29T15:34:10.000Z', // 29 Dec 2026, 9:04 PM IST
            actualDurationMinutes: 27, // stale legacy value must be overridden by timestamps
            items: [
                {
                    title: 'Tap Repair',
                    quantity: 1,
                    unitRatePaise: 15000,
                    amountPaise: 15000,
                },
            ],
            subtotalPaise: 15000,
            totalDuePaise: 15000,
            amountPaidPaise: 15000,
            outstandingPaise: 0,
            paymentMethod: 'Cash',
            paymentStatus: 'paid',
        });

        const text = pdf.toString('latin1');
        assert.ok(text.includes('29 Dec 2026, 8:36 PM'));
        assert.ok(text.includes('29 Dec 2026, 9:04 PM'));
        assert.ok(text.includes('Total duration: 28 minutes'));
    });

    it('keeps hourly billing quote calculations strictly unchanged', () => {
        const hourlyQuote = calculateBillingQuote(
            {
                catalogSubtotalPaise: 70000, // 2 hours * Rs. 350/hr
                bookingMode: 'HOURLY_PROVIDER',
            },
            TEST_BILLING_RULES
        );
        assert.equal(hourlyQuote.catalogSubtotalPaise, 70000);
        assert.equal(hourlyQuote.customerTotalPaise, 73500); // unchanged +5% default GST/tax
    });
});
