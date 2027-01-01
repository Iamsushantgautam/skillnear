import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCountdown,
  formatDurationLabel,
  getSearchTimerSnapshot,
  computeServerClockOffsetMs,
} from '../src/utils/bookingSearchTimer.js';
import { deriveLocalMatchState } from '../src/utils/bookingMatchState.js';

test('formatCountdown formats mm:ss and h:mm:ss cleanly without negatives', () => {
  assert.equal(formatCountdown(-5000), '00:00');
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(5000), '00:05');
  assert.equal(formatCountdown(165000), '02:45');
  assert.equal(formatCountdown(3900000), '1:05:00');
});

test('formatDurationLabel handles singular/plural minutes and seconds', () => {
  assert.equal(formatDurationLabel(60), '1 minute');
  assert.equal(formatDurationLabel(120), '2 minutes');
  assert.equal(formatDurationLabel(45), '45 seconds');
  assert.equal(formatDurationLabel(1), '1 second');
  assert.equal(formatDurationLabel(90), '1m 30s');
});

test('getSearchTimerSnapshot synchronizes SEARCHING and AWAITING_EXTENSION_DECISION timers', () => {
  const nowMs = Date.parse('2026-12-29T19:00:00Z');

  const searching = getSearchTimerSnapshot(
    {
      status: 'pending',
      matchState: 'SEARCHING',
      searchPhase: 'SEARCHING',
      searchExpiresAt: '2026-12-29T19:02:30Z',
      searchExtensionsUsed: 0,
      searchMaxExtensions: 2,
      searchExtensionDurationSeconds: 120,
    },
    nowMs
  );
  assert.equal(searching.mode, 'SEARCHING');
  assert.equal(searching.remainingLabel, '02:30');
  assert.equal(searching.deadlineReached, false);
  assert.equal(searching.extensionsRemaining, 2);
  assert.equal(searching.extensionDurationLabel, '2 minutes');
  assert.equal(searching.canExtend, true);

  const paused = getSearchTimerSnapshot(
    {
      status: 'pending',
      matchState: 'AWAITING_EXTENSION_DECISION',
      searchPhase: 'AWAITING_EXTENSION_DECISION',
      searchDecisionExpiresAt: '2026-12-29T19:00:45Z',
      searchExtensionsUsed: 1,
      searchMaxExtensions: 2,
      searchExtensionDurationSeconds: 120,
    },
    nowMs
  );
  assert.equal(paused.mode, 'AWAITING_EXTENSION_DECISION');
  assert.equal(paused.remainingLabel, '00:45');
  assert.equal(paused.extensionsRemaining, 1);
  assert.equal(deriveLocalMatchState({ status: 'pending', searchPhase: 'AWAITING_EXTENSION_DECISION' }), 'AWAITING_EXTENSION_DECISION');

  const elapsed = getSearchTimerSnapshot(
    {
      status: 'pending',
      matchState: 'SEARCHING',
      searchExpiresAt: '2026-12-29T18:59:50Z',
    },
    nowMs
  );
  assert.equal(elapsed.deadlineReached, true);
  assert.equal(elapsed.remainingLabel, '00:00');
});

test('computeServerClockOffsetMs safely handles valid and missing timestamps', () => {
  assert.equal(computeServerClockOffsetMs(null), 0);
  assert.equal(computeServerClockOffsetMs('not-a-date'), 0);
  const delta = computeServerClockOffsetMs(new Date(Date.now() + 5000).toISOString());
  assert.ok(delta > 3500 && delta < 6500);
});
