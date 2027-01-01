import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDropdownOption,
  filterDropdownOptions,
  getNextEnabledIndex,
  getBoundaryEnabledIndex,
  toggleMultiValue,
  computeDropdownPosition,
} from '../src/utils/dropdownUtils.js';

test('normalizeDropdownOption handles strings, numbers, and objects consistently', () => {
  assert.deepEqual(normalizeDropdownOption('UPI'), {
    value: 'UPI',
    label: 'UPI',
    disabled: false,
    hint: '',
    group: '',
  });
  assert.deepEqual(
    normalizeDropdownOption({ value: 60, label: '1 hour', disabled: true, hint: 'Min' }),
    { value: '60', label: '1 hour', disabled: true, hint: 'Min', group: '' }
  );
});

test('filterDropdownOptions matches label, hint, and value case-insensitively', () => {
  const opts = [
    normalizeDropdownOption({ value: '226010', label: 'Gomti Nagar', hint: 'East Lucknow' }),
    normalizeDropdownOption({ value: '226001', label: 'Hazratganj', hint: 'Central' }),
  ];
  assert.equal(filterDropdownOptions(opts, 'gomti').length, 1);
  assert.equal(filterDropdownOptions(opts, '226001')[0].label, 'Hazratganj');
  assert.equal(filterDropdownOptions(opts, 'central')[0].value, '226001');
  assert.equal(filterDropdownOptions(opts, '').length, 2);
});

test('keyboard navigation helpers skip disabled options cleanly', () => {
  const opts = [
    normalizeDropdownOption({ value: 'a', label: 'A', disabled: true }),
    normalizeDropdownOption({ value: 'b', label: 'B' }),
    normalizeDropdownOption({ value: 'c', label: 'C', disabled: true }),
    normalizeDropdownOption({ value: 'd', label: 'D' }),
  ];
  assert.equal(getBoundaryEnabledIndex(opts, false), 1);
  assert.equal(getBoundaryEnabledIndex(opts, true), 3);
  assert.equal(getNextEnabledIndex(opts, 1, 1), 3);
  assert.equal(getNextEnabledIndex(opts, 3, 1), 1);
  assert.equal(getNextEnabledIndex(opts, 1, -1), 3);
});

test('toggleMultiValue adds and removes values without mutating input', () => {
  const initial = ['a', 'b'];
  assert.deepEqual(toggleMultiValue(initial, 'c'), ['a', 'b', 'c']);
  assert.deepEqual(toggleMultiValue(initial, 'a'), ['b']);
  assert.deepEqual(initial, ['a', 'b']);
});

test('computeDropdownPosition flips above near bottom edge and clamps horizontally', () => {
  const bottomPos = computeDropdownPosition({
    triggerRect: { top: 640, bottom: 680, left: 1200, width: 200 },
    viewportWidth: 1280,
    viewportHeight: 720,
    preferredMaxHeight: 260,
  });
  assert.equal(bottomPos.openAbove, true);
  assert.equal(typeof bottomPos.bottom, 'number');
  assert.equal(bottomPos.top, undefined);
  assert.equal(bottomPos.left + bottomPos.width <= 1272, true);

  const topPos = computeDropdownPosition({
    triggerRect: { top: 80, bottom: 120, left: 20, width: 200 },
    viewportWidth: 1280,
    viewportHeight: 720,
    preferredMaxHeight: 260,
  });
  assert.equal(topPos.openAbove, false);
  assert.equal(topPos.top, 126);
});
