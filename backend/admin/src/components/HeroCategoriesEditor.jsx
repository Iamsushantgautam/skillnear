import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Image as ImageIcon,
  Save,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import Button from './Button';
import Dropdown from './Dropdown';
import { LoadingState, ErrorBanner, NoticeBanner } from './Feedback';

const normalizeThumb = (value = '') => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trimmed;
  return `/${trimmed}`;
};

const slotKey = (item) => [item.categoryId || '', item.serviceId || '', item.subServiceId || ''].join(':');
const toSlot = (item) => ({ categoryId: String(item.categoryId), ...(item.serviceId ? { serviceId: String(item.serviceId) } : {}), ...(item.subServiceId ? { subServiceId: String(item.subServiceId) } : {}), label: item.label && item.label !== item.name ? item.label : '' });

const HeroSlotColumn = ({
  title,
  hint,
  items,
  catalogItems,
  itemByKey,
  onAdd,
  onMove,
  onRemove,
  onLabelChange,
  selectId,
  extraHeader = null,
}) => {
  const [selectedId, setSelectedId] = useState('');
  const usedIds = useMemo(() => new Set(items.map(slotKey)), [items]);
  const available = useMemo(
    () => catalogItems.filter((c) => !usedIds.has(slotKey(c))),
    [catalogItems, usedIds]
  );

  const handleAdd = () => {
    const pick = available.find(c => slotKey(c) === selectedId) || available[0];
    if (!pick) return;
    onAdd(toSlot(pick));
    setSelectedId('');
  };

  return (
    <section className="hc-hero-col" aria-label={title}>
      <div className="hc-hero-col__head">
        <div>
          <h2 className="cat-editor__section-title">
            {title} <span className="num text-muted">({items.length})</span>
          </h2>
          <p className="cat-editor__section-desc">{hint}</p>
        </div>
      </div>

      {extraHeader}

      {items.length === 0 ? (
        <div className="sub-empty">No hero items selected.</div>
      ) : (
        <div className="hc-slot-list">
          {items.map((slot, idx) => {
            const cat = itemByKey.get(slotKey(slot));
            const thumb = normalizeThumb(cat?.primaryImage || '');

            return (
              <div key={slotKey(slot)} className="hc-slot-row">
                <span className="hc-order-index num">{idx + 1}</span>
                <span className="sub-accordion__thumb" aria-hidden="true">
                  {thumb ? (
                    <img src={thumb} alt="" width="38" height="38" />
                  ) : (
                    <ImageIcon size={14} strokeWidth={1.5} />
                  )}
                </span>
                <div className="hc-slot-row__main">
                  <div className="hc-card-item__title-line">
                    <span className="sub-accordion__title">{cat?.title || 'Category'}</span>
                    {cat?.itemType !== 'category' && cat?.crumb && <span className="hc-type-pill">{cat.crumb}</span>}
                    {cat?.isActive === false && <span className="hc-type-pill">Hidden</span>}
                  </div>
                  <input
                    className="input-field hc-slot-label-input"
                    placeholder={`Short label (${cat?.title || 'default'})`}
                    aria-label={`Custom hero label for ${cat?.title || 'category'}`}
                    value={slot.label || ''}
                    onChange={(e) => onLabelChange(idx, e.target.value)}
                  />
                </div>
                <div className="hc-slot-row__actions">
                  <Button
                    variant="icon"
                    title="Move up"
                    disabled={idx === 0}
                    onClick={() => onMove(idx, -1)}
                    icon={<ArrowUp size={13} strokeWidth={1.7} />}
                  />
                  <Button
                    variant="icon"
                    title="Move down"
                    disabled={idx === items.length - 1}
                    onClick={() => onMove(idx, 1)}
                    icon={<ArrowDown size={13} strokeWidth={1.7} />}
                  />
                  <Button
                    variant="icon"
                    className="sn-btn--icon-danger"
                    title="Remove from hero"
                    onClick={() => onRemove(idx)}
                    icon={<Trash2 size={14} strokeWidth={1.5} />}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {available.length > 0 && (
        <div className="hc-slot-add">
          <Dropdown
            id={selectId}
            ariaLabel={`Add category or service to ${title}`}
            searchable
            value={available.some(c => slotKey(c) === selectedId) ? selectedId : slotKey(available[0])}
            onChange={(val) => setSelectedId(val)}
            options={available.map((cat) => ({
              value: slotKey(cat),
              label: `${cat.title}${cat.itemType !== 'category' ? ' — ' + cat.crumb : ''}${cat.isActive === false ? ' (hidden)' : ''}`,
            }))}
          />
          <Button
            size="sm"
            variant="outline"
            icon={<Plus size={14} strokeWidth={1.75} />}
            onClick={handleAdd}
          >
            Add
          </Button>
        </div>
      )}
    </section>
  );
};

const HeroCategoriesEditor = ({ catalogItems: allItems = [], manual = false }) => {
  const endpoint = manual ? '/api/admin/manual-pickup-config' : '/api/admin/hero-config';
  const [primaryTitle,setPrimaryTitle] = useState('Browse by category');
  const [mobileTitle,setMobileTitle] = useState('Popular Services');
  const [primarySubtitle,setPrimarySubtitle] = useState('Pick a trade to compare professionals charging per hour');
  const [primary, setPrimary] = useState([]);
  const [secondaryTitle, setSecondaryTitle] = useState('Smart Home Services');
  const [secondary, setSecondary] = useState([]);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const catalogItems = useMemo(() => allItems.filter(c => (!manual || !c.isConsultation) && c.itemType !== 'variant' && c.categoryId && (!c.subServiceId || /^[a-f0-9]{24}$/i.test(c.subServiceId))), [allItems, manual]);
  const itemByKey = useMemo(() => new Map(catalogItems.map(c => [slotKey(c), c])), [catalogItems]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(endpoint);
      setConfigured(Boolean(data?.configured));
      setPrimaryTitle(data?.primaryTitle ?? 'Browse by category');
      setMobileTitle(data?.mobileTitle ?? 'Popular Services');
      setPrimarySubtitle(data?.primarySubtitle ?? 'Pick a trade to compare professionals charging per hour');
      setSecondaryTitle(data?.secondaryTitle ?? 'Smart Home Services');
      setPrimary(
        Array.isArray(data?.primary)
          ? data.primary.map(toSlot)
          : []
      );
      setSecondary(
        Array.isArray(data?.secondary)
          ? data.secondary.map(toSlot)
          : []
      );
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load hero categories.'));
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const moveItem = (setter, idx, dir) => {
    setter((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(nextIdx, 0, moved);
      return next;
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(endpoint, {
        ...(manual ? { primaryTitle, mobileTitle, primarySubtitle } : {}),
        primaryCategories: primary.map((item, idx) => ({
          categoryId: item.categoryId,
          ...(item.serviceId ? { serviceId: item.serviceId } : {}),
          ...(item.subServiceId ? { subServiceId: item.subServiceId } : {}),
          label: String(item.label || '').trim(),
          displayOrder: idx,
        })),
        secondaryTitle: secondaryTitle.trim(),
        secondaryCategories: secondary.map((item, idx) => ({
          categoryId: item.categoryId,
          ...(item.serviceId ? { serviceId: item.serviceId } : {}),
          ...(item.subServiceId ? { subServiceId: item.subServiceId } : {}),
          label: String(item.label || '').trim(),
          displayOrder: idx,
        })),
      });
      setConfigured(Boolean(data?.configured));
      setNotice(manual ? 'Manual Pickup layout saved.' : 'Hero categories saved.');
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not save hero categories.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading hero categories…" />;
  }

  return (
    <div className="hc-hero-editor">
      {error && <ErrorBanner message={error} onRetry={loadConfig} />}
      {notice && <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />}

      <div className="hc-hero-grid" style={manual ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}>
        <HeroSlotColumn
          title={manual ? "Browse by category" : "Primary grid"}
          hint={manual ? "Choose and reorder Manual Pickup tiles for desktop and mobile." : "3 columns per row at the top of the hero panel."}
          extraHeader={manual ? <div className="form-field"><label className="form-label">Desktop heading<input className="input-field" value={primaryTitle} onChange={e=>setPrimaryTitle(e.target.value)} /></label><label className="form-label">Mobile heading<input className="input-field" value={mobileTitle} onChange={e=>setMobileTitle(e.target.value)} /></label><label className="form-label">Description<input className="input-field" value={primarySubtitle} onChange={e=>setPrimarySubtitle(e.target.value)} /></label></div> : null}
          items={primary}
          catalogItems={catalogItems}
          itemByKey={itemByKey}
          selectId="hero-primary-select"
          onAdd={(item) => setPrimary((prev) => [...prev, item])}
          onMove={(idx, dir) => moveItem(setPrimary, idx, dir)}
          onRemove={(idx) => setPrimary((prev) => prev.filter((_, i) => i !== idx))}
          onLabelChange={(idx, val) =>
            setPrimary((prev) =>
              prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
            )
          }
        />

        {!manual && <HeroSlotColumn
          title="Secondary row"
          hint="Shown below the primary grid. Hidden if empty."
          items={secondary}
          catalogItems={catalogItems}
          itemByKey={itemByKey}
          selectId="hero-secondary-select"
          onAdd={(item) => setSecondary((prev) => [...prev, item])}
          onMove={(idx, dir) => moveItem(setSecondary, idx, dir)}
          onRemove={(idx) => setSecondary((prev) => prev.filter((_, i) => i !== idx))}
          onLabelChange={(idx, val) =>
            setSecondary((prev) =>
              prev.map((item, i) => (i === idx ? { ...item, label: val } : item))
            )
          }
          extraHeader={
            <div className="form-field">
              <label htmlFor="hero-secondary-title" className="form-label">
                Section heading
              </label>
              <input
                id="hero-secondary-title"
                className="input-field"
                placeholder="Smart Home Services"
                value={secondaryTitle}
                onChange={(e) => setSecondaryTitle(e.target.value)}
              />
            </div>
          }
        />}
      </div>

      <div className="cat-editor__bar">
        <span className="cat-editor__bar-meta">
          {primary.length} primary · {secondary.length} secondary
          {!configured ? ' · Default order until saved' : ''} · Uses catalog primary images
        </span>
        <div className="cat-editor__bar-actions">
          <Button
            variant="primary"
            loading={saving}
            icon={<Save size={14} strokeWidth={1.75} />}
            onClick={handleSave}
          >
            {manual ? 'Save Manual Pickup layout' : 'Save hero categories'}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default HeroCategoriesEditor;
