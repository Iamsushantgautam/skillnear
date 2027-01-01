import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Filter, MoreVertical } from 'lucide-react';
import Button from './Button';
import './AdminDataTable.css';

// Derive mobile card labels from the table headings, including conditional columns.
// Expanded detail rows remain full-width and keep their original content.
function childElements(nodes) {
  return React.Children.toArray(nodes).flatMap(node =>
    React.isValidElement(node) && node.type === React.Fragment
      ? childElements(node.props.children)
      : [node]
  );
}

function headingText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (React.isValidElement(node)) return headingText(node.props.children);
  if (Array.isArray(node)) return node.map(headingText).join('');
  return '';
}

function labelRows(nodes, labels) {
  return React.Children.map(nodes, node => {
    if (!React.isValidElement(node)) return node;
    if (node.type === 'tr') {
      let column = 0;
      return React.cloneElement(node, {}, React.Children.map(node.props.children, cell => {
        if (!React.isValidElement(cell) || !['td', 'th'].includes(cell.type)) return cell;
        const span = Number(cell.props.colSpan || 1);
        const heading = labels[column] || '';
        column += span;
        return React.cloneElement(cell, {
          'data-label': heading || cell.props['data-label'] || '',
          'data-table-span': span > 1 ? 'multiple' : undefined,
        });
      }));
    }
    if (node.type === React.Fragment || node.type === 'tbody' || node.type === 'tfoot') {
      return React.cloneElement(node, {}, labelRows(node.props.children, labels));
    }
    return node;
  });
}

export default function AdminDataTable({ children, label = 'Data table' }) {
  const elements = childElements(children);
  const head = elements.find(el => React.isValidElement(el) && el.type === 'thead');
  const headingRow = head && childElements(head.props.children).find(el => React.isValidElement(el) && el.type === 'tr');
  const labels = headingRow ? childElements(headingRow.props.children)
    .filter(el => React.isValidElement(el) && el.type === 'th')
    .flatMap(el => Array(Number(el.props.colSpan || 1)).fill(headingText(el.props.children).trim() || el.props['aria-label'] || '')) : [];
  return <div className="table-wrap admin-data-table" role="region" aria-label={label} tabIndex={0}>
    <table className="ledger-table admin-data-table__table">{labelRows(children, labels)}</table>
  </div>;
}

export function AdminTableFilter({ children, active, onClear }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="admin-table-filter">
    <Button variant="outline" size="sm" icon={<Filter size={15} />} active={active}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>Filter{active ? ' (active)' : ''}</Button>
    {open && <div id={id} className="admin-table-filter__panel">
      {children}
      {active && onClear && <Button size="sm" variant="ghost" onClick={onClear}>Clear filters</Button>}
      <Button size="sm" onClick={() => setOpen(false)}>Done</Button>
    </div>}
  </div>;
}

export function AdminRowActions({ items = [], label = 'Row actions' }) {
  const [position, setPosition] = useState(null);
  const trigger = useRef(null);
  const menu = useRef(null);
  const id = useId();
  const visible = items.filter(Boolean);
  const isOpen = Boolean(position);
  const calculatePosition = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return null;
    const width = Math.min(236, window.innerWidth - 16);
    const h = Math.min(visible.length * 42 + 12, 300);
    const above = r.bottom + h + 8 > window.innerHeight && r.top > window.innerHeight - r.bottom;
    return { width, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      ...(above ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(48, r.top - 12) } :
      { top: r.bottom + 4, maxHeight: Math.max(48, window.innerHeight - r.bottom - 12) }) };
  };
  useEffect(() => {
    if (!isOpen) return;
    menu.current?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    const outside = e => { if (!trigger.current?.contains(e.target) && !menu.current?.contains(e.target)) setPosition(null); };
    const scroll = e => { if (!menu.current?.contains(e.target)) setPosition(calculatePosition()); };
    const resize = () => setPosition(null);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', resize); };
  }, [isOpen, visible.length]);
  const toggle = e => {
    e.stopPropagation();
    if (position) return setPosition(null);
    setPosition(calculatePosition());
  };
  if (!visible.length) return null;
  return <span className="admin-row-actions" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
    <button ref={trigger} type="button" className="sn-btn sn-btn--icon" aria-label={label} title={label}
      aria-expanded={Boolean(position)} aria-controls={position ? id : undefined} onClick={toggle}><MoreVertical size={19} /></button>
    {position && createPortal(<div id={id} ref={menu} className="admin-row-menu" style={position} aria-label={label}
      onClick={e => e.stopPropagation()} onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); setPosition(null); trigger.current?.focus({ preventScroll: true }); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const buttons = Array.from(menu.current.querySelectorAll('button:not(:disabled)'));
          const i = buttons.indexOf(document.activeElement);
          if (buttons.length) buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
        }
      }}>
      {visible.map(item => <button key={item.label} type="button" disabled={item.disabled}
        className={item.danger ? 'admin-row-menu__danger' : ''} onPointerDown={e => e.preventDefault()} onClick={e => {
          e.stopPropagation(); item.onClick?.(); setPosition(null); trigger.current?.focus({ preventScroll: true });
        }}>{item.icon}{item.label}</button>)}
    </div>, document.body)}
  </span>;
}
