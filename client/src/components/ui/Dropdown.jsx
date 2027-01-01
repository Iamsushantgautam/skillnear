import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Search, Loader2 } from 'lucide-react';
import {
  normalizeDropdownOption,
  filterDropdownOptions,
  getNextEnabledIndex,
  getBoundaryEnabledIndex,
  toggleMultiValue,
  computeDropdownPosition,
} from '../../utils/dropdownUtils';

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
  required = false,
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
    () => (Array.isArray(options) ? options.map(normalizeDropdownOption) : []),
    [options]
  );

  const isSearchable = searchable !== undefined ? Boolean(searchable) : normalized.length >= 10;

  const filtered = useMemo(
    () => (isSearchable ? filterDropdownOptions(normalized, query) : normalized),
    [normalized, isSearchable, query]
  );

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
      if (labels.length <= 2) return labels.join(', ');
      return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`;
    }
    const found = normalized.find((o) => o.value === selectedValues[0]);
    return found ? found.label : '';
  }, [multiple, normalized, selectedValues]);

  const updateMenuPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    setPos(
      computeDropdownPosition({
        triggerRect: el.getBoundingClientRect(),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        preferredMaxHeight: menuMaxHeight,
        minPanelWidth: isSearchable ? 220 : 160,
      })
    );
  };

  const openMenu = () => {
    if (disabled || loading) return;
    updateMenuPosition();
    setQuery('');
    const currentSelectedIdx = normalized.findIndex(
      (o) => !o.disabled && selectedValues.includes(o.value)
    );
    setActiveIndex(
      currentSelectedIdx >= 0 ? currentSelectedIdx : getBoundaryEnabledIndex(normalized, false)
    );
    setOpen(true);
  };

  const closeMenu = ({ restoreFocus = false } = {}) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const raf = window.requestAnimationFrame(() => {
      if (isSearchable) {
        searchRef.current?.focus();
      }
    });

    const handlePointerDown = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      closeMenu({ restoreFocus: false });
    };

    const handleScrollOrResize = (e) => {
      if (menuRef.current && e.target && menuRef.current.contains(e.target)) {
        return;
      }
      updateMenuPosition();
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu({ restoreFocus: true });
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isSearchable]);

  const handleSelectOption = (opt) => {
    if (!opt || opt.disabled) return;
    if (multiple) {
      onChange?.(toggleMultiValue(selectedValues, opt.value));
      return;
    }
    onChange?.(opt.value);
    closeMenu({ restoreFocus: true });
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
      setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => getNextEnabledIndex(filtered, prev, -1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(getBoundaryEnabledIndex(filtered, false));
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(getBoundaryEnabledIndex(filtered, true));
    } else if (e.key === 'Enter' || (e.key === ' ' && !isSearchable)) {
      e.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex]) {
        handleSelectOption(filtered[activeIndex]);
      }
    } else if (e.key === 'Tab') {
      closeMenu({ restoreFocus: false });
    }
  };

  const isInvalid = Boolean(error || invalid);
  const errorId = `${triggerId}-err`;
  const triggerClasses = [
    'sn-dd__trigger',
    size === 'sm' ? 'sn-dd__trigger--sm' : '',
    open ? 'is-open' : '',
    isInvalid ? 'has-error is-invalid' : '',
    !selectedLabel ? 'is-placeholder' : '',
    triggerClassName,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={['sn-dd', className].filter(Boolean).join(' ')}>
      {name && !multiple && (
        <input type="hidden" name={name} value={selectedValues[0] ?? ''} required={required} />
      )}
      {name && multiple && selectedValues.map((v) => (
        <input key={v} type="hidden" name={name} value={v} />
      ))}

      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={triggerClasses}
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-invalid={isInvalid ? 'true' : undefined}
        aria-describedby={ariaDescribedBy || (error ? errorId : undefined)}
        onClick={() => (open ? closeMenu({ restoreFocus: false }) : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="sn-dd__value">{loading ? 'Loading…' : selectedLabel || placeholder}</span>
        {loading ? (
          <Loader2 size={15} className="sn-dd__chev spin" aria-hidden="true" />
        ) : (
          <ChevronDown
            size={16}
            strokeWidth={1.9}
            className={`sn-dd__chev${open ? ' is-open' : ''}`}
            aria-hidden="true"
          />
        )}
      </button>

      {error && (
        <span id={errorId} className="sn-dd__error" role="alert">
          {error}
        </span>
      )}

      {open && pos && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className={`sn-dd__menu${pos.openAbove ? ' is-above' : ''}`}
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.top,
              bottom: pos.bottom,
            }}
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

            <ul
              id={listboxId}
              role="listbox"
              aria-multiselectable={multiple || undefined}
              className="sn-dd__list"
              style={{ maxHeight: pos.maxHeight }}
            >
              {filtered.length === 0 ? (
                <li className="sn-dd__empty" role="presentation">
                  {emptyMessage}
                </li>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = selectedValues.includes(opt.value);
                  const isActive = idx === activeIndex;
                  return (
                    <li
                      key={`${opt.value}-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      className={[
                        'sn-dd__option',
                        isSelected ? 'is-selected' : '',
                        isActive ? 'is-active' : '',
                        opt.disabled ? 'is-disabled' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => handleSelectOption(opt)}
                    >
                      <span className="sn-dd__option-copy">
                        <span className="sn-dd__option-label">{opt.label}</span>
                        {opt.hint && <span className="sn-dd__option-hint">{opt.hint}</span>}
                      </span>
                      {isSelected && (
                        <Check size={15} strokeWidth={2.2} className="sn-dd__check" aria-hidden="true" />
                      )}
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
