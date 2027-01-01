import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    validateHourlyOfferingInput,
    computeHourlyBookingQuote,
    hasScheduleOverlap,
    buildAvailableSlots,
    sanitizePublicProvider,
} from '../utils/providerMarketplaceHelpers.js';

describe('providerMarketplaceHelpers', () => {
    it('validates hourly offerings and converts INR rates to integer paise', () => {
        const bad = validateHourlyOfferingInput({
            categoryId: 'bad-id',
            title: 'A',
            hourlyRate: 10,
            portfolioImages: ['javascript:alert(1)'],
        });
        assert.equal(bad.isValid, false);
        assert.ok(bad.errors.categoryId);
        assert.ok(bad.errors.title);
        assert.ok(bad.errors.hourlyRate);
        assert.ok(bad.errors.portfolioImages);

        const good = validateHourlyOfferingInput({
            categoryId: '507f1f77bcf86cd799439011',
            title: 'General Plumbing Repairs',
            hourlyRate: 350,
            minimumBookingMinutes: 60,
            maximumBookingMinutes: 240,
            bookingIncrementMinutes: 60,
            portfolioImages: ['https://cdn.example.com/work1.webp'],
        });
        assert.equal(good.isValid, true);
        assert.equal(good.data.hourlyRateInPaise, 35000);
        assert.equal(good.data.portfolioImages.length, 1);
    });

    it('computes authoritative hourly subtotals in integer paise without hardcoded tax and rejects invalid durations', () => {
        const quote = computeHourlyBookingQuote({
            hourlyRateInPaise: 35000, // ₹350/hr
            durationMinutes: 120,     // 2 hours
            minimumBookingMinutes: 60,
            maximumBookingMinutes: 360,
            bookingIncrementMinutes: 60,
        });
        assert.equal(quote.subtotalPaise, 70000); // ₹700
        assert.equal(quote.taxPaise, 0);          // tax comes strictly from billingEngineService + DB
        assert.equal(quote.totalPricePaise, 70000);
        assert.equal(quote.totalPrice, 700);

        const withExplicitTax = computeHourlyBookingQuote({
            hourlyRateInPaise: 35000,
            durationMinutes: 120,
            minimumBookingMinutes: 60,
            maximumBookingMinutes: 360,
            bookingIncrementMinutes: 60,
            taxRate: 0.05,
        });
        assert.equal(withExplicitTax.taxPaise, 3500);
        assert.equal(withExplicitTax.totalPricePaise, 73500);

        const tooShort = computeHourlyBookingQuote({
            hourlyRateInPaise: 35000,
            durationMinutes: 30,
            minimumBookingMinutes: 60,
        });
        assert.equal(tooShort.code, 'INVALID_DURATION');

        const badInc = computeHourlyBookingQuote({
            hourlyRateInPaise: 35000,
            durationMinutes: 90,
            minimumBookingMinutes: 60,
            bookingIncrementMinutes: 60,
        });
        assert.equal(badInc.code, 'INVALID_INCREMENT');
    });

    it('detects overlapping slots and excludes booked times from available slots', () => {
        const booked = [
            {
                status: 'confirmed',
                scheduledStart: new Date(2026, 11, 30, 10, 0).toISOString(),
                scheduledEnd: new Date(2026, 11, 30, 12, 0).toISOString(),
            },
            {
                status: 'cancelled',
                scheduledStart: new Date(2026, 11, 30, 14, 0).toISOString(),
                scheduledEnd: new Date(2026, 11, 30, 16, 0).toISOString(),
            },
        ];

        assert.equal(
            hasScheduleOverlap(booked, new Date(2026, 11, 30, 11, 0), new Date(2026, 11, 30, 13, 0)),
            true
        );
        assert.equal(
            hasScheduleOverlap(booked, new Date(2026, 11, 30, 14, 0), new Date(2026, 11, 30, 15, 0)),
            false
        );

        const slots = buildAvailableSlots({
            weeklySchedule: [{ dayOfWeek: new Date(2026, 11, 30).getDay(), isAvailable: true, startHour: '09:00', endHour: '16:00' }],
            dateStr: '2026-12-30',
            durationMinutes: 60,
            bookedRanges: booked,
            nowMs: new Date(2026, 11, 29, 9, 0).getTime(),
        });
        const labels = slots.map((s) => s.label);
        assert.ok(labels.includes('09:00'));
        assert.ok(!labels.includes('10:00'));
        assert.ok(!labels.includes('11:00'));
        assert.ok(labels.includes('12:00'));
        assert.ok(labels.includes('14:00'));
    });

    it('redacts private residential address, email, phone, and respects verified status', () => {
        const pub = sanitizePublicProvider(
            {
                _id: '507f1f77bcf86cd799439011',
                name: 'Ravi Kumar',
                email: 'ravi@private.example',
                phone: '9999999999',
                address: { street: 'House 12 Private Lane', locality: 'Gomti Nagar', city: 'Lucknow' },
                providerDetails: { isApproved: false, verificationStatus: 'pending', experienceYears: 5 },
            },
            { startingHourlyRateInPaise: 35000, rating: 4.8, reviewCount: 12 }
        );
        assert.equal(pub.email, undefined);
        assert.equal(pub.phone, undefined);
        assert.equal(pub.street, undefined);
        assert.equal(pub.locality, 'Gomti Nagar');
        assert.equal(pub.isVerified, false);
        assert.equal(pub.startingHourlyRate, 350);
    });
});
