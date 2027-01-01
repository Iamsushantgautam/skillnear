import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, Loader2 } from 'lucide-react';

const normalizeOption = (opt) => {
  if (opt === null || opt === undefined) {
    return { value: '', label: '', disabled: false, hint: '' };
  }
  if (typeof opt === 'string' || typeof opt === 'number') {
    const str = String(opt);
    return { value: str, label: str, disabled: false, hint: '' };
  }
  return {
    value: opt.value !== undefined && opt.value !== null ? String(opt.value) : '',
    label: opt.label !== undefined && opt.label !== null ? String(opt.label) : String(opt.value ?? ''),
    disabled: Boolean(opt.disabled),
    hint: opt.hint ? String(opt.hint) : '',
  };
};

const getNextEnabled = (list, current, step) => {
  if (list.length === 0) return -1;
  let idx = current;
  for (let i = 0; i < list.length; i += 1) {
    idx = (idx + step + list.length) % list.length;
    if (!list[idx]?.disabled) return idx;
  }
  return -1;
};

const Dropdown = ({
  id,
  name,
  options = [],
  value,
  onChange,
  placeholder = 'Select an option',
  multiple = false,
  searchable,
  searchPlaceholder = 'Search options…',
  disabled = false,
  loading = false,
  error = '',
  invalid = false,
  ariaDescribedBy,
  emptyMessage = 'No options found',
  ariaLabel,
  ariaLabelledBy,
  size = 'md',
  className = '',
  triggerClassName = '',
  menuMaxHeight = 260,
}) => {
  const autoId = useId();
  const triggerId = id || `sn-dd-${autoId}`;
  const listboxId = `${triggerId}-listbox`;
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState(null);

  const normalized = useMemo(
    () => (Array.isArray(options) ? options.map(normalizeOption) : []),
    [options]
  );

  const isSearchable = searchable !== undefined ? Boolean(searchable) : normalized.length >= 10;

  const filtered = useMemo(() => {
    if (!isSearchable) return normalized;
    const clean = query.trim().toLowerCase();
    if (!clean) return normalized;
    return normalized.filter(
      (opt) =>
        opt.label.toLowerCase().includes(clean) ||
        opt.hint.toLowerCase().includes(clean) ||
        opt.value.toLowerCase().includes(clean)
    );
  }, [normalized, isSearchable, query]);

  const selectedValues = useMemo(() => {
    if (multiple) return Array.isArray(value) ? value.map(String) : [];
    return value === undefined || value === null ? [] : [String(value)];
  }, [multiple, value]);

  const selectedLabel = useMemo(() => {
    if (selectedValues.length === 0) return '';
    if (multiple) {
      const labels = selectedValues
        .map((val) => normalized.find((o) => o.value === val)?.label || val)
        .filter(Boolean);
      return labels.length <= 2 ? labels.join(', ') : `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
    }
    return normalized.find((o) => o.value === selectedValues[0])?.label || '';
  }, [multiple, normalized, selectedValues]);

  const updatePos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);
    const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(menuMaxHeight, openAbove ? spaceAbove : spaceBelow));
    const width = Math.min(
      Math.max(rect.width, isSearchable ? 220 : 160),
      Math.max(140, window.innerWidth - margin * 2)
    );
    let left = rect.left;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
    left = Math.max(margin, left);
    setPos({
      left,
      width,
      maxHeight,
      openAbove,
      top: openAbove ? undefined : rect.bottom + gap,
      bottom: openAbove ? window.innerHeight - rect.top + gap : undefined,
    });
  };

  const openMenu = () => {
    if (disabled || loading) return;
    updatePos();
    setQuery('');
    const idx = normalized.findIndex((o) => !o.disabled && selectedValues.includes(o.value));
    setActiveIndex(idx >= 0 ? idx : getNextEnabled(normalized, -1, 1));
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  useEffect(() => {
    if (!open) return undefined;
    const raf = window.requestAnimationFrame(() => {
      if (isSearchable) searchRef.current?.focus();
    });
    const onPointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      closeMenu(false);
    };
    const onScrollOrResize = (e) => {
      if (menuRef.current && e.target && menuRef.current.contains(e.target)) return;
      updatePos();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu(true);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isSearchable]);

  const handleSelect = (opt) => {
    if (!opt || opt.disabled) return;
    if (multiple) {
      const next = selectedValues.includes(opt.value)
        ? selectedValues.filter((v) => v !== opt.value)
        : [...selectedValues, opt.value];
      onChange?.(next);
      return;
    }
    onChange?.(opt.value);
    closeMenu(true);
  };

  const handleKeyDown = (e) => {
    if (disabled || loading) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => getNextEnabled(filtered, prev, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => getNextEnabled(filtered, prev, -1));
    } else if (e.key === 'Enter' || (e.key === ' ' && !isSearchable)) {
      e.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex]) handleSelect(filtered[activeIndex]);
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  return (
    <div className={['sn-dd', className].filter(Boolean).join(' ')}>
      {name && !multiple && <input type="hidden" name={name} value={selectedValues[0] ?? ''} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={[
          'sn-dd__trigger',
          size === 'sm' ? 'sn-dd__trigger--sm' : '',
          open ? 'is-open' : '',
          error || invalid ? 'has-error is-invalid' : '',
          !selectedLabel ? 'is-placeholder' : '',
          triggerClassName,
        ].filter(Boolean).join(' ')}
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={error || invalid ? 'true' : undefined}
        aria-describedby={ariaDescribedBy || (error ? `${triggerId}-err` : undefined)}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="sn-dd__value">{loading ? 'Loading…' : selectedLabel || placeholder}</span>
        {loading ? (
          <Loader2 size={14} className="sn-dd__chev spin" aria-hidden="true" />
        ) : (
          <ChevronDown
            size={15}
            strokeWidth={1.9}
            className={`sn-dd__chev${open ? ' is-open' : ''}`}
            aria-hidden="true"
          />
        )}
      </button>

      {error && <span id={`${triggerId}-err`} className="sn-dd__error" role="alert">{error}</span>}

      {open && pos && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="sn-dd__menu"
            style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
            onKeyDown={handleKeyDown}
          >
            {isSearchable && (
              <div className="sn-dd__search">
                <Search size={14} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  className="sn-dd__search-input"
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                />
              </div>
            )}
            <ul id={listboxId} role="listbox" className="sn-dd__list" style={{ maxHeight: pos.maxHeight }}>
              {filtered.length === 0 ? (
                <li className="sn-dd__empty" role="presentation">{emptyMessage}</li>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = selectedValues.includes(opt.value);
                  return (
                    <li
                      key={`${opt.value}-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      className={[
                        'sn-dd__option',
                        isSelected ? 'is-selected' : '',
                        idx === activeIndex ? 'is-active' : '',
                        opt.disabled ? 'is-disabled' : '',
                      ].filter(Boolean).join(' ')}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => handleSelect(opt)}
                    >
                      <span className="sn-dd__option-copy">
                        <span className="sn-dd__option-label">{opt.label}</span>
                        {opt.hint && <span className="sn-dd__option-hint">{opt.hint}</span>}
                      </span>
                      {isSelected && <Check size={14} strokeWidth={2.2} className="sn-dd__check" aria-hidden="true" />}
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body
        )}
    </div>
  );
};

export default Dropdown;
