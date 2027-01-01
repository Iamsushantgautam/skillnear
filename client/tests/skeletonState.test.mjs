import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSkeletonState,
  getSkeletonAriaProps,
} from '../src/utils/skeletonState.js';

test('resolveSkeletonState shows skeleton only when loading with no data and no error', () => {
  assert.deepEqual(
    resolveSkeletonState({ loading: true, hasData: false, error: null }),
    { mode: 'skeleton', refreshing: false }
  );
});

test('resolveSkeletonState keeps stale content visible during background refresh', () => {
  assert.deepEqual(
    resolveSkeletonState({ loading: true, hasData: true, error: null }),
    { mode: 'ready', refreshing: true }
  );
});

test('resolveSkeletonState never masks errors with skeletons when data is absent', () => {
  assert.deepEqual(
    resolveSkeletonState({ loading: true, hasData: false, error: 'Network error' }),
    { mode: 'error', refreshing: false }
  );
  assert.deepEqual(
    resolveSkeletonState({ loading: false, hasData: false, error: 'Server error' }),
    { mode: 'error', refreshing: false }
  );
});

test('resolveSkeletonState returns empty when idle with no data and no error', () => {
  assert.deepEqual(
    resolveSkeletonState({ loading: false, hasData: false, error: null }),
    { mode: 'empty', refreshing: false }
  );
});

test('getSkeletonAriaProps exposes aria-busy strictly while loading', () => {
  assert.deepEqual(getSkeletonAriaProps(true, 'Loading services'), {
    'aria-busy': 'true',
    'aria-label': 'Loading services',
  });
  assert.deepEqual(getSkeletonAriaProps(false, 'Loading services'), {});
});
