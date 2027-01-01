import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDateTime,
  formatHoursMinutes,
  computeElapsedDuration,
  getServiceTimingState,
} from '../src/utils/bookingTime.js';

describe('client bookingTime minute-boundary duration & IST display', () => {
  it('shows 28 minutes for 8:36:45 PM -> 9:04:10 PM IST while preserving exact elapsed metrics', () => {
    const startIso = '2026-12-29T15:06:45.000Z';
    const endIso = '2026-12-29T15:34:10.000Z';

    assert.equal(formatDateTime(startIso), '29 Dec 2026, 8:36 PM');
    assert.equal(formatDateTime(endIso), '29 Dec 2026, 9:04 PM');

    const elapsed = computeElapsedDuration(startIso, endIso);
    assert.equal(elapsed.totalMinutes, 28);
    assert.equal(elapsed.hours, 0);
    assert.equal(elapsed.minutes, 28);
    assert.equal(elapsed.label, '28 minutes');
    assert.equal(elapsed.sameDay, true);
    assert.equal(elapsed.exactElapsedSeconds, 1645);
    assert.equal(elapsed.rawElapsedMinutes, 27);
  });

  it('matches all required formatting examples and edge cases', () => {
    assert.equal(
      computeElapsedDuration('2026-12-29T00:00:50.000Z', '2026-12-29T05:00:05.000Z').label,
      '5 hours'
    );
    assert.equal(
      computeElapsedDuration('2026-12-29T00:00:00.000Z', '2026-12-29T05:10:00.000Z').label,
      '5 hours 10 minutes'
    );
    const overnight = computeElapsedDuration('2026-12-29T18:20:55.000Z', '2026-12-29T18:40:05.000Z');
    assert.equal(overnight.label, '20 minutes');
    assert.equal(overnight.sameDay, false);

    assert.equal(formatHoursMinutes(61), '1 hour 1 minute');
    assert.equal(formatHoursMinutes(1), '1 minute');
    assert.equal(
      computeElapsedDuration('2026-12-29T00:00:00.000Z', '2026-12-29T00:00:59.000Z').label,
      '< 1 minute'
    );
  });

  it('returns proper Not started, live in_progress, and invalid timing states', () => {
    const unstarted = getServiceTimingState({ status: 'confirmed' });
    assert.equal(unstarted.state, 'not_started');
    assert.equal(unstarted.durationLabel, 'Not started');

    const ongoing = getServiceTimingState(
      { status: 'in_progress', startedAt: '2026-12-29T15:06:45.000Z' },
      new Date('2026-12-29T15:34:10.000Z').getTime()
    );
    assert.equal(ongoing.state, 'in_progress');
    assert.equal(ongoing.durationLabel, '28 minutes');
    assert.equal(ongoing.completedAt, null);

    assert.equal(computeElapsedDuration('2026-12-29T15:34:10.000Z', '2026-12-29T15:06:45.000Z'), null);
    assert.equal(computeElapsedDuration('bad-date', '2026-12-29T15:06:45.000Z'), null);
  });
});
