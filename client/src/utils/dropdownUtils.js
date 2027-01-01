/**
 * Pure helpers for the shared Dropdown component (single/multi-select,
 * search filtering, keyboard navigation, and viewport-safe positioning).
 */

export const normalizeDropdownOption = (opt) => {
  if (opt === null || opt === undefined) {
    return { value: '', label: '', disabled: false, hint: '', group: '' };
  }
  if (typeof opt === 'string' || typeof opt === 'number') {
    const str = String(opt);
    return { value: str, label: str, disabled: false, hint: '', group: '' };
  }
  return {
    value: opt.value !== undefined && opt.value !== null ? String(opt.value) : '',
    label: opt.label !== undefined && opt.label !== null ? String(opt.label) : String(opt.value ?? ''),
    disabled: Boolean(opt.disabled),
    hint: opt.hint ? String(opt.hint) : '',
    group: opt.group ? String(opt.group) : '',
  };
};

export const filterDropdownOptions = (options = [], query = '') => {
  const clean = String(query || '').trim().toLowerCase();
  if (!clean) return options;
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(clean) ||
      opt.hint.toLowerCase().includes(clean) ||
      opt.value.toLowerCase().includes(clean)
  );
};

export const getNextEnabledIndex = (options = [], currentIndex = -1, step = 1) => {
  const len = options.length;
  if (len === 0) return -1;
  let idx = currentIndex;
  for (let i = 0; i < len; i += 1) {
    idx = (idx + step + len) % len;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
};

export const getBoundaryEnabledIndex = (options = [], fromEnd = false) => {
  if (options.length === 0) return -1;
  if (!fromEnd) {
    return options.findIndex((o) => !o.disabled);
  }
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i].disabled) return i;
  }
  return -1;
};

export const toggleMultiValue = (currentValues = [], targetValue) => {
  const list = Array.isArray(currentValues) ? currentValues.map(String) : [];
  const val = String(targetValue);
  return list.includes(val) ? list.filter((v) => v !== val) : [...list, val];
};

export const computeDropdownPosition = ({
  triggerRect,
  viewportWidth = 1280,
  viewportHeight = 720,
  preferredMaxHeight = 260,
  minPanelWidth = 0,
  margin = 8,
  gap = 6,
}) => {
  const spaceBelow = Math.max(0, viewportHeight - triggerRect.bottom - gap - margin);
  const spaceAbove = Math.max(0, triggerRect.top - gap - margin);
  const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(120, Math.min(preferredMaxHeight, openAbove ? spaceAbove : spaceBelow));

  const width = Math.max(triggerRect.width, minPanelWidth);
  const clampedWidth = Math.min(width, Math.max(140, viewportWidth - margin * 2));
  let left = triggerRect.left;
  if (left + clampedWidth > viewportWidth - margin) {
    left = viewportWidth - margin - clampedWidth;
  }
  left = Math.max(margin, left);

  return {
    left,
    width: clampedWidth,
    maxHeight,
    openAbove,
    top: openAbove ? undefined : triggerRect.bottom + gap,
    bottom: openAbove ? viewportHeight - triggerRect.top + gap : undefined,
  };
};
