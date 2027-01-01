import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Lock,
  Trash2,
  Pencil,
  Stethoscope,
  ArrowLeft,
  Save,
  X,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import Button from './Button';
import Dropdown from './Dropdown';
import Modal from './Modal';
import { showToast } from './DialogProvider';
import { EmptyState, ErrorBanner } from './Feedback';
import './ProviderServicesEditor.css';

const makeKey = (serviceGroupId, subServiceId = '', variantId = 'base') =>
  `${String(serviceGroupId || '')}::${String(subServiceId || '')}::${String(variantId || 'base')}`;

const normalizeSlug = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const formatInr = (paise) => {
  const inr = Math.max(0, Number(paise || 0)) / 100;
  return `₹${inr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const formatModeLabel = (mode) => {
  if (mode === 'FIXED_PRICE') return 'Fixed only';
  if (mode === 'HOURLY_PROVIDER') return 'Hourly only';
  return 'Fixed + Hourly';
};

const getCatKeys = (cat) => ({
  id: String(cat?._id || ''),
  slug: String(cat?.slug || normalizeSlug(cat?.name || cat?.title || '')).toLowerCase(),
  name: String(cat?.name || cat?.title || '').trim().toLowerCase(),
});

const getServiceCatKeys = (srv) => {
  const ref = srv?.categoryId;
  const objId = ref && typeof ref === 'object' ? String(ref._id || '') : String(ref || '');
  const slug =
    ref && typeof ref === 'object' && ref.slug
      ? String(ref.slug).toLowerCase()
      : normalizeSlug(srv?.category || '');
  const name =
    (ref && typeof ref === 'object' && (ref.name || ref.title)) || srv?.category || '';
  return {
    id: /^[a-f0-9]{24}$/i.test(objId) ? objId : '',
    slug,
    name: String(name).trim().toLowerCase(),
  };
};

const getServiceGroupMeta = (srv) => {
  const subs = Array.isArray(srv?.subServices)
    ? srv.subServices.filter((s) => s.isActive !== false)
    : [];
  const flatVars = Array.isArray(srv?.variants)
    ? srv.variants.filter((v) => v.isAvailable !== false && v.isActive !== false)
    : [];
  const groupImg = srv?.image || (Array.isArray(srv?.images) ? srv.images[0] || '' : '');
  if (subs.length === 0 && flatVars.length === 0) {
    return { kind: 'single', countLabel: '1 service', groupImg, subs: [], flatVars: [] };
  }
  if (subs.length === 0) {
    return {
      kind: 'flatVars',
      countLabel: `${flatVars.length} ${flatVars.length === 1 ? 'variant' : 'variants'}`,
      groupImg,
      subs: [],
      flatVars,
    };
  }
  const totalOptions = subs.reduce((sum, sub) => {
    const vars = Array.isArray(sub.variants)
      ? sub.variants.filter((v) => v.isActive !== false && v.isAvailable !== false)
      : [];
    return sum + (vars.length > 0 ? vars.length : 1);
  }, 0);
  return {
    kind: 'subs',
    countLabel: `${subs.length} ${subs.length === 1 ? 'sub-service' : 'sub-services'}${
      totalOptions > subs.length ? ` · ${totalOptions} options` : ''
    }`,
    groupImg,
    subs,
    flatVars: [],
  };
};

const cloneArray = (arr) => (Array.isArray(arr) ? arr.map((item) => ({ ...item })) : []);

const ProviderServicesEditor = ({
  userId,
  initialOfferings = [],
  initialConsultations = [],
  serviceLocations = [],
  applicationStatus = '',
  onSaved,
}) => {
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  const [selectedOfferings, setSelectedOfferings] = useState(() => cloneArray(initialOfferings));
  const [categoryConsultations, setCategoryConsultations] = useState(() =>
    cloneArray(initialConsultations)
  );
  const [chosenCategoryKey, setChosenCategoryKey] = useState('');
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Consultation modal
  const [consultOpen, setConsultOpen] = useState(false);
  const [consultDraft, setConsultDraft] = useState({
    feeInr: '99',
    description: 'On-site inspection & estimate',
  });

  // Service picker modal: null | { step: 'list' } | { step: 'detail', serviceGroupId, isEdit }
  const [serviceModal, setServiceModal] = useState(null);
  const [draftMap, setDraftMap] = useState(() => new Map());

  useEffect(() => {
    setSelectedOfferings(cloneArray(initialOfferings));
    setCategoryConsultations(cloneArray(initialConsultations));
    setIsDirty(false);
    setSaveError('');
  }, [initialOfferings, initialConsultations]);

  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError('');
    Promise.all([
      api.get('/api/admin/catalog/categories'),
      api.get('/api/admin/catalog/services'),
    ])
      .then(([catRes, srvRes]) => {
        if (cancelled) return;
        const cats = Array.isArray(catRes.data?.categories)
          ? catRes.data.categories.filter((c) => c.isActive !== false)
          : Array.isArray(catRes.data)
            ? catRes.data.filter((c) => c.isActive !== false)
            : [];
        const srvs = Array.isArray(srvRes.data?.services)
          ? srvRes.data.services.filter((s) => s.isActive !== false && s.isApproved !== false)
          : Array.isArray(srvRes.data)
            ? srvRes.data.filter((s) => s.isActive !== false && s.isApproved !== false)
            : [];
        setCategories(cats);
        setServices(srvs);
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(formatAdminApiError(err, 'Could not load catalog.'));
        }
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const groupedByCategory = useMemo(() => {
    const result = new Map();
    for (const cat of categories) {
      const cKeys = getCatKeys(cat);
      const mapKey = cKeys.id || cKeys.slug;
      const matches = [];
      for (const srv of services) {
        if (srv.isActive === false || srv.isApproved === false || srv.isConsultation === true) continue;
        const sKeys = getServiceCatKeys(srv);
        if (
          (cKeys.id && sKeys.id && cKeys.id === sKeys.id) ||
          (cKeys.slug && sKeys.slug && cKeys.slug === sKeys.slug) ||
          (cKeys.name && sKeys.name && cKeys.name === sKeys.name)
        ) {
          matches.push(srv);
        }
      }
      result.set(mapKey, matches);
    }
    return result;
  }, [categories, services]);

  const derivedCategoryKey = useMemo(() => {
    if (chosenCategoryKey) return chosenCategoryKey;
    const firstOff = selectedOfferings[0];
    if (firstOff) {
      const matched = categories.find((cat) => {
        const cKeys = getCatKeys(cat);
        return (
          (firstOff.categoryId && cKeys.id === String(firstOff.categoryId)) ||
          (firstOff.categorySlug && cKeys.slug === String(firstOff.categorySlug).toLowerCase()) ||
          (firstOff.categoryName && cKeys.name === String(firstOff.categoryName).trim().toLowerCase())
        );
      });
      if (matched) {
        const cKeys = getCatKeys(matched);
        return cKeys.id || cKeys.slug;
      }
    }
    const firstConsult = categoryConsultations.find((c) => c?.enabled !== false);
    if (firstConsult) {
      const matched = categories.find((cat) => {
        const cKeys = getCatKeys(cat);
        return (
          (firstConsult.categoryId && cKeys.id === String(firstConsult.categoryId)) ||
          (firstConsult.categorySlug &&
            cKeys.slug === String(firstConsult.categorySlug).toLowerCase())
        );
      });
      if (matched) {
        const cKeys = getCatKeys(matched);
        return cKeys.id || cKeys.slug;
      }
    }
    return chosenCategoryKey;
  }, [selectedOfferings, categoryConsultations, categories, chosenCategoryKey]);

  const activeCategory = useMemo(() => {
    if (!derivedCategoryKey) return null;
    return (
      categories.find((cat) => {
        const cKeys = getCatKeys(cat);
        return (cKeys.id || cKeys.slug) === derivedCategoryKey;
      }) || null
    );
  }, [categories, derivedCategoryKey]);

  const activeKeys = useMemo(
    () => (activeCategory ? getCatKeys(activeCategory) : null),
    [activeCategory]
  );
  const activeCatName = activeCategory
    ? activeCategory.name || activeCategory.title || ''
    : selectedOfferings[0]?.categoryName || categoryConsultations[0]?.categoryName || '';
  const activeGroupList = useMemo(
    () =>
      activeKeys ? groupedByCategory.get(activeKeys.id || activeKeys.slug) || [] : [],
    [activeKeys, groupedByCategory]
  );
  const activeServiceById = useMemo(() => {
    const m = new Map();
    for (const srv of activeGroupList) m.set(String(srv._id), srv);
    return m;
  }, [activeGroupList]);

  const offeringsByGroup = useMemo(() => {
    const m = new Map();
    for (const off of selectedOfferings) {
      const gId = String(off.serviceGroupId || '');
      if (!gId) continue;
      if (!m.has(gId)) m.set(gId, []);
      m.get(gId).push(off);
    }
    return m;
  }, [selectedOfferings]);

  const belongsToActive = (item) => Boolean((activeKeys?.id && String(item.categoryId) === activeKeys.id) || (activeKeys?.slug && String(item.categorySlug || '').toLowerCase() === activeKeys.slug));
  const activeConsult = categoryConsultations.find((c) => c?.enabled !== false && belongsToActive(c)) || null;
  const hasConsult = Boolean(activeConsult);
  const hasCategory = Boolean(activeCategory || activeCatName);
  const addedGroupEntries = Array.from(offeringsByGroup.entries()).filter(([, items]) => items.some(belongsToActive));

  const handleSelectCategory = (mapKey) => {
    setChosenCategoryKey(mapKey);
    setShowCatPicker(false);
  };

  const handleRemoveCategory = () => {
    setChosenCategoryKey('');
    setSelectedOfferings((prev) => prev.filter((o) => !belongsToActive(o)));
    setCategoryConsultations((prev) => prev.filter((c) => !belongsToActive(c)));
    setShowCatPicker(false);
    setIsDirty(true);
  };

  const handleDiscard = () => {
    setSelectedOfferings(cloneArray(initialOfferings));
    setCategoryConsultations(cloneArray(initialConsultations));
    setChosenCategoryKey('');
    setShowCatPicker(false);
    setIsDirty(false);
    setSaveError('');
  };

  const handleSaveAll = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const payload = {
        selectedOfferings: selectedOfferings.map((o) => ({
          categoryId: o.categoryId,
          categorySlug: o.categorySlug,
          serviceGroupId: o.serviceGroupId,
          subServiceId: o.subServiceId || '',
          variantId: o.variantId || 'base',
          bookingMode: o.bookingMode || 'BOTH',
          fixedPriceInPaise: o.fixedPriceInPaise,
          proposedFixedPriceInPaise: o.proposedFixedPriceInPaise ?? o.fixedPriceInPaise ?? 0,
          hourlyRateInPaise: o.bookingMode === 'FIXED_PRICE' ? 0 : o.hourlyRateInPaise || 0,
          localityIds: Array.isArray(o.localityIds) ? o.localityIds : [],
        })),
        categoryConsultations: categoryConsultations
          .filter((c) => c?.enabled !== false)
          .map((c) => ({
            categoryId: c.categoryId,
            categorySlug: c.categorySlug,
            enabled: true,
            feeInPaise: Number(c.feeInPaise || 0),
            description: c.description || '',
          })),
      };
      const { data } = await api.put(`/api/admin/users/${userId}/provider-services`, payload);
      setSelectedOfferings(cloneArray(data?.selectedOfferings || []));
      setCategoryConsultations(cloneArray(data?.categoryConsultations || []));
      setIsDirty(false);
      showToast({ message: 'Provider services saved.', tone: 'success' });
      if (onSaved) await onSaved();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not save provider services.');
      setSaveError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- Consultation modal ---------------- */
  const openConsultModal = () => {
    setConsultDraft({
      feeInr:
        activeConsult && activeConsult.feeInPaise !== undefined
          ? String(Math.round(Number(activeConsult.feeInPaise) / 100))
          : '99',
      description: activeConsult?.description || 'On-site inspection & estimate',
    });
    setConsultOpen(true);
  };

  const handleSaveConsult = (e) => {
    e.preventDefault();
    if (!activeCategory || !activeKeys) return;
    const rawFee = consultDraft.feeInr === '' ? 0 : Number(consultDraft.feeInr);
    if (!Number.isFinite(rawFee) || rawFee < 0 || rawFee > 50000) {
      showToast({ message: 'Consultation fee must be between ₹0 and ₹50,000.', tone: 'error' });
      return;
    }
    setCategoryConsultations([
      ...categoryConsultations.filter((c) => !belongsToActive(c)),
      {
        categoryId: activeKeys.id,
        categorySlug: activeKeys.slug,
        categoryName: activeCatName,
        enabled: true,
        feeInPaise: Math.round(rawFee * 100),
        description: String(consultDraft.description || '').trim(),
      },
    ]);
    setConsultOpen(false);
    setIsDirty(true);
  };

  const handleRemoveConsult = () => {
    setCategoryConsultations((prev) => prev.filter((c) => !belongsToActive(c)));
    setIsDirty(true);
  };

  /* ---------------- Service modal ---------------- */
  const seedDraftForGroup = (srvId) => {
    const existing = offeringsByGroup.get(String(srvId)) || [];
    const next = new Map();
    for (const off of existing) {
      next.set(makeKey(off.serviceGroupId, off.subServiceId, off.variantId), { ...off });
    }
    setDraftMap(next);
    return existing.length > 0;
  };

  const openAddService = () => {
    setDraftMap(new Map());
    setServiceModal({ step: 'list' });
  };

  const openEditService = (srvId) => {
    const hasExisting = seedDraftForGroup(srvId);
    setServiceModal({ step: 'detail', serviceGroupId: String(srvId), isEdit: hasExisting });
  };

  const toggleDraftOffering = (entry) => {
    const key = makeKey(entry.serviceGroupId, entry.subServiceId, entry.variantId);
    setDraftMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) {
        next.delete(key);
        return next;
      }
      const catalogPaise = Math.max(0, Math.round(Number(entry.fixedPriceInPaise || 0)));
      next.set(key, {
        ...entry,
        bookingMode: 'BOTH',
        fixedPriceInPaise: catalogPaise,
        proposedFixedPriceInPaise: catalogPaise,
        hourlyRateInPaise: catalogPaise >= 5000 ? catalogPaise : 30000,
        localityIds: serviceLocations.map((l) => l.localityId).filter(Boolean),
      });
      return next;
    });
  };

  const updateDraftField = (key, patch) => {
    setDraftMap((prev) => {
      const curr = prev.get(key);
      if (!curr) return prev;
      const next = new Map(prev);
      next.set(key, { ...curr, ...patch });
      return next;
    });
  };

  const toggleDraftLocality = (key, locId) => {
    setDraftMap((prev) => {
      const curr = prev.get(key);
      if (!curr) return prev;
      const existingLocs = Array.isArray(curr.localityIds) ? curr.localityIds : [];
      const nextLocs = existingLocs.includes(locId)
        ? existingLocs.filter((id) => id !== locId)
        : [...existingLocs, locId];
      const next = new Map(prev);
      next.set(key, { ...curr, localityIds: nextLocs });
      return next;
    });
  };

  const handleSaveServiceGroup = () => {
    if (!serviceModal || serviceModal.step !== 'detail') return;
    const gId = String(serviceModal.serviceGroupId);
    const items = Array.from(draftMap.values());
    if (!serviceModal.isEdit && items.length === 0) {
      showToast({ message: 'Select at least one sub-service or variant.', tone: 'error' });
      return;
    }
    for (const off of items) {
      const mode = off.bookingMode || 'BOTH';
      if (
        (mode === 'HOURLY_PROVIDER' || mode === 'BOTH') &&
        Number(off.hourlyRateInPaise || 0) < 5000
      ) {
        const label = off.variantTitle || off.subServiceTitle || off.serviceGroupTitle;
        showToast({ message: `Hourly rate must be at least ₹50/hr for ${label}.`, tone: 'error' });
        return;
      }
    }
    setSelectedOfferings((prev) => [
      ...prev.filter((o) => String(o.serviceGroupId) !== gId),
      ...items,
    ]);
    setServiceModal(null);
    setIsDirty(true);
  };

  const handleRemoveServiceGroup = (srvId) => {
    const gId = String(srvId);
    setSelectedOfferings((prev) => prev.filter((o) => String(o.serviceGroupId) !== gId));
    setIsDirty(true);
  };

  const resolveItemImage = (off) => {
    if (off?.image) return off.image;
    const srv = activeServiceById.get(String(off?.serviceGroupId || ''));
    if (!srv) return '';
    const srvImg = srv.image || (Array.isArray(srv.images) ? srv.images[0] : '') || '';
    const sub = (srv.subServices || []).find(
      (s) => String(s._id || '') === String(off.subServiceId || '')
    );
    const v = (sub?.variants || srv.variants || []).find(
      (entry) => String(entry._id || '') === String(off.variantId || '')
    );
    return v?.image || sub?.image || srvImg;
  };

  const renderDraftRow = (entry) => {
    const key = makeKey(entry.serviceGroupId, entry.subServiceId, entry.variantId);
    const selected = draftMap.get(key);
    const catalogInr = Number(entry.fixedPriceInPaise || 0) / 100;
    const myPricePaise = selected
      ? selected.proposedFixedPriceInPaise ?? selected.fixedPriceInPaise ?? 0
      : entry.fixedPriceInPaise || 0;
    const myPriceInr = myPricePaise > 0 ? myPricePaise / 100 : '';
    const hourlyInr = selected ? Number(selected.hourlyRateInPaise || 0) / 100 : '';
    const displayTitle = entry.variantTitle || entry.subServiceTitle || entry.serviceGroupTitle;

    return (
      <div key={key} className={`pse-draft-row${selected ? ' is-selected' : ''}`}>
        <div className="pse-draft-row__top">
          <label className="pse-draft-check">
            <input
              type="checkbox"
              checked={Boolean(selected)}
              onChange={() => toggleDraftOffering(entry)}
            />
            {entry.image && <img src={entry.image} alt="" className="pse-thumb" />}
            <span style={{ minWidth: 0 }}>
              <span className="pse-picker-card__title" style={{ display: 'block' }}>
                {displayTitle}
              </span>
              {entry.description && (
                <span className="pse-picker-card__sub" style={{ display: 'block' }}>
                  {entry.description}
                </span>
              )}
            </span>
          </label>
          <span className="pse-price-primary">
            {catalogInr > 0 ? formatInr(entry.fixedPriceInPaise) : 'Custom'}
          </span>
        </div>

        {selected && (
          <div className="pse-draft-editor">
            <div className="pse-pricing-grid">
              <div className="form-field">
                <label className="form-label" htmlFor={`adm-price-${key}`}>
                  Fixed price (₹)
                </label>
                <input
                  id={`adm-price-${key}`}
                  type="number"
                  min="0"
                  max="500000"
                  step="1"
                  className="input-field num"
                  value={myPriceInr}
                  placeholder={catalogInr > 0 ? String(catalogInr) : '249'}
                  onChange={(e) => {
                    const val =
                      e.target.value === '' ? 0 : Math.round(Number(e.target.value) * 100);
                    updateDraftField(key, { proposedFixedPriceInPaise: Math.max(0, val) });
                  }}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor={`adm-mode-${key}`}>
                  Booking mode
                </label>
                <Dropdown
                  id={`adm-mode-${key}`}
                  value={selected.bookingMode || 'BOTH'}
                  onChange={(val) => updateDraftField(key, { bookingMode: val })}
                  options={[
                    { value: 'BOTH', label: 'Fixed + Hourly' },
                    { value: 'FIXED_PRICE', label: 'Fixed only' },
                    { value: 'HOURLY_PROVIDER', label: 'Hourly only' },
                  ]}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor={`adm-rate-${key}`}>
                  Hourly rate (₹/hr)
                </label>
                <input
                  id={`adm-rate-${key}`}
                  type="number"
                  min="50"
                  max="50000"
                  step="10"
                  className="input-field num"
                  disabled={selected.bookingMode === 'FIXED_PRICE'}
                  value={selected.bookingMode === 'FIXED_PRICE' ? '' : hourlyInr || ''}
                  placeholder={selected.bookingMode === 'FIXED_PRICE' ? 'Not used' : '350'}
                  onChange={(e) => {
                    const val =
                      e.target.value === '' ? 0 : Math.round(Number(e.target.value) * 100);
                    updateDraftField(key, { hourlyRateInPaise: Math.max(0, val) });
                  }}
                />
              </div>
            </div>

            {serviceLocations.length > 0 && (
              <div className="pse-loc-chips">
                {serviceLocations.map((loc) => {
                  const active = (selected.localityIds || []).includes(loc.localityId);
                  return (
                    <button
                      key={loc.localityId}
                      type="button"
                      className={`pse-loc-chip${active ? ' is-active' : ''}`}
                      onClick={() => toggleDraftLocality(key, loc.localityId)}
                    >
                      {loc.localityName}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderDetailGroup = (srv) => {
    if (!srv || !activeKeys) return null;
    const srvId = String(srv._id);
    const resolvedCatId = activeKeys.id || getServiceCatKeys(srv).id;
    const meta = getServiceGroupMeta(srv);

    if (meta.kind === 'single') {
      const basePaise =
        Number(srv.priceInPaise || srv.basePricePaise || 0) ||
        Math.round(Number(srv.price || 0) * 100);
      return (
        <div className="pse-modal-list">
          {renderDraftRow({
            categoryId: resolvedCatId,
            categorySlug: activeKeys.slug,
            categoryName: activeCatName,
            serviceGroupId: srvId,
            serviceGroupTitle: srv.title,
            subServiceId: '',
            subServiceTitle: '',
            variantId: 'base',
            variantTitle: '',
            image: meta.groupImg,
            description: srv.description || '',
            fixedPriceInPaise: basePaise,
          })}
        </div>
      );
    }

    if (meta.kind === 'flatVars') {
      return (
        <div className="pse-modal-list">
          {meta.flatVars.map((v) => {
            const varId = String(v._id || v.variantId || v.slug || v.name || v.title);
            const varPaise =
              Number(v.priceInPaise || 0) || Math.round(Number(v.price || 0) * 100);
            return renderDraftRow({
              categoryId: resolvedCatId,
              categorySlug: activeKeys.slug,
              categoryName: activeCatName,
              serviceGroupId: srvId,
              serviceGroupTitle: srv.title,
              subServiceId: '',
              subServiceTitle: '',
              variantId: varId,
              variantTitle: v.title || v.name,
              image: v.image || meta.groupImg,
              description: v.description || '',
              fixedPriceInPaise: varPaise,
            });
          })}
        </div>
      );
    }

    return (
      <div className="pse-modal-list">
        {meta.subs.map((sub) => {
          const subId = String(sub._id || sub.subServiceId || sub.slug || '');
          const vars = Array.isArray(sub.variants)
            ? sub.variants.filter((v) => v.isActive !== false && v.isAvailable !== false)
            : [];
          if (vars.length === 0) {
            const subPaise =
              Number(sub.priceInPaise || 0) || Math.round(Number(sub.price || 0) * 100);
            return renderDraftRow({
              categoryId: resolvedCatId,
              categorySlug: activeKeys.slug,
              categoryName: activeCatName,
              serviceGroupId: srvId,
              serviceGroupTitle: srv.title,
              subServiceId: subId,
              subServiceTitle: sub.title,
              variantId: 'base',
              variantTitle: '',
              image: sub.image || meta.groupImg,
              description: sub.description || '',
              fixedPriceInPaise: subPaise,
            });
          }
          return (
            <div key={`${srvId}-${subId}`} className="pse-modal-list">
              <div className="pse-sub-heading">
                {sub.image && <img src={sub.image} alt="" className="pse-sub-thumb" />}
                <span>{sub.title}</span>
                <span style={{ marginLeft: 'auto' }}>
                  {vars.length} {vars.length === 1 ? 'variant' : 'variants'}
                </span>
              </div>
              {vars.map((v) => {
                const varId = String(v._id || v.variantId || v.slug || v.title);
                const varPaise =
                  Number(v.priceInPaise || 0) || Math.round(Number(v.price || 0) * 100);
                return renderDraftRow({
                  categoryId: resolvedCatId,
                  categorySlug: activeKeys.slug,
                  categoryName: activeCatName,
                  serviceGroupId: srvId,
                  serviceGroupTitle: srv.title,
                  subServiceId: subId,
                  subServiceTitle: sub.title,
                  variantId: varId,
                  variantTitle: v.title || v.name,
                  image: v.image || sub.image || meta.groupImg,
                  description: v.description || '',
                  fixedPriceInPaise: varPaise,
                });
              })}
            </div>
          );
        })}
      </div>
    );
  };

  const modalDetailService =
    serviceModal?.step === 'detail'
      ? activeServiceById.get(String(serviceModal.serviceGroupId)) || null
      : null;

  return (
    <section className="section-block" aria-labelledby="selected-services-heading">
      <div className="section-heading">
        <div>
          <h2 id="selected-services-heading" className="section-heading__title">
            Selected services &amp; consultation
          </h2>
          <div className="section-heading__meta">
            {selectedOfferings.length}{' '}
            {selectedOfferings.length === 1 ? 'item' : 'items'}
            {hasConsult ? ' · Consultation added' : ''}
            {applicationStatus ? ` · ${applicationStatus.replace(/_/g, ' ')}` : ''}
          </div>
        </div>
        <Button
          variant='primary'
          size="sm"
          disabled={catalogLoading}
          icon={<Plus size={14} strokeWidth={1.6} aria-hidden="true" />}
          onClick={() => setShowCatPicker(true)}
        >
          Add service
        </Button>
      </div>

      <div className="pse-wrap">
        {catalogError && <ErrorBanner message={catalogError} />}
        {saveError && <ErrorBanner message={saveError} />}

        {isDirty && (
          <div className="pse-dirty-bar" role="status">
            <span>You have unsaved changes to this provider&apos;s services and consultation.</span>
            <div className="pse-group__actions">
              <Button variant="secondary" size="sm" onClick={handleDiscard} disabled={saving}>
                Discard
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saving}
                icon={<Save size={14} strokeWidth={1.6} aria-hidden="true" />}
                onClick={handleSaveAll}
              >
                Save changes
              </Button>
            </div>
          </div>
        )}

        {showCatPicker && (
          <div>
            <div className="pse-cat-head">
              <div>
                <div className="pse-cat-title">Choose a service category</div>
                <div className="pse-cat-sub">
                  Add or switch between categories.
                </div>
              </div>
              <Button
                variant="icon"
                title="Close category picker"
                icon={<X size={16} strokeWidth={1.6} />}
                onClick={() => setShowCatPicker(false)}
              />
            </div>
            <div className="pse-picker-grid">
              {categories.map((cat) => {
                const cKeys = getCatKeys(cat);
                const mapKey = cKeys.id || cKeys.slug;
                const count = (groupedByCategory.get(mapKey) || []).length;
                return (
                  <button
                    key={mapKey}
                    type="button"
                    className="pse-picker-card"
                    onClick={() => handleSelectCategory(mapKey)}
                  >
                    {cat.image && <img src={cat.image} alt="" className="pse-thumb" />}
                    <span className="pse-picker-card__meta">
                      <span className="pse-picker-card__title">{cat.name || cat.title}</span>
                      <span className="pse-picker-card__sub">
                        {count} {count === 1 ? 'service' : 'services'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(selectedOfferings.length > 0 || categoryConsultations.length > 0) && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>{categories.filter((cat) => { const k = getCatKeys(cat); return [...selectedOfferings, ...categoryConsultations].some((o) => (k.id && String(o.categoryId) === k.id) || (k.slug && String(o.categorySlug || "").toLowerCase() === k.slug)); }).map((cat) => { const k = getCatKeys(cat); const key = k.id || k.slug; return <Button key={key} size="sm" variant={derivedCategoryKey === key ? "primary" : "secondary"} onClick={() => handleSelectCategory(key)}>{cat.name || cat.title}</Button>; })}</div>}
        {!hasCategory && !showCatPicker && (
          <EmptyState
            title="No category selected"
            description="Click Add service to assign one category, consultation, and services to this provider."
          />
        )}

        {hasCategory && (
          <div>
            <div className="pse-cat-head">
              <div className="pse-cat-identity">
                {activeCategory?.image && (
                  <img src={activeCategory.image} alt="" className="pse-thumb" />
                )}
                <div>
                  <div className="pse-cat-title">{activeCatName || 'Category'}</div>
                  <div className="pse-cat-sub">
                    {addedGroupEntries.length}{' '}
                    {addedGroupEntries.length === 1 ? 'service group' : 'service groups'}
                    {selectedOfferings.length > 0 ? ` · ${selectedOfferings.length} items` : ''}
                    {hasConsult ? ' · Consultation added' : ''}
                  </div>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={<Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />}
                onClick={handleRemoveCategory}
              >
                Remove
              </Button>
            </div>

            <div className="pse-toolbar">
              <Button
                variant="secondary"
                size="sm"
                disabled={hasConsult || !activeCategory}
                icon={
                  hasConsult ? (
                    <Lock size={13} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <Stethoscope size={14} strokeWidth={1.6} aria-hidden="true" />
                  )
                }
                onClick={openConsultModal}
              >
                {hasConsult ? 'Consultation Added' : 'Add Consultation'}
              </Button>

              <Button
                variant="primary"
                size="sm"
                disabled={activeGroupList.length === 0 || catalogLoading}
                icon={<Plus size={14} strokeWidth={1.6} aria-hidden="true" />}
                onClick={openAddService}
              >
                Add Service
              </Button>
            </div>

            {!hasConsult && addedGroupEntries.length === 0 && (
              <p className="pse-empty-note" style={{ marginTop: 14 }}>
                No services added yet. Click Add Consultation or Add Service to configure this provider.
              </p>
            )}

            {(hasConsult || addedGroupEntries.length > 0) && (
              <div className="pse-groups" style={{ marginTop: 14 }}>
                {hasConsult && activeConsult && (
                  <div className="pse-group">
                    <div className="pse-group__head">
                      <div className="pse-group__identity">
                        <span className="pse-icon-box" aria-hidden="true">
                          <Stethoscope size={16} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="pse-cat-title">Consultation &amp; Inspection</div>
                          <div className="pse-cat-sub">
                            {activeConsult.description || `On-site visit & estimate for ${activeCatName}`}
                          </div>
                        </div>
                      </div>
                      <div className="pse-group__actions">
                        <div className="pse-price-stack">
                          <div className="pse-price-primary">
                            {Number(activeConsult.feeInPaise || 0) > 0
                              ? formatInr(activeConsult.feeInPaise)
                              : 'Free'}
                          </div>
                          <div className="pse-price-secondary">per visit</div>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!activeCategory}
                          icon={<Pencil size={13} strokeWidth={1.6} aria-hidden="true" />}
                          onClick={openConsultModal}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="icon"
                          title="Remove consultation"
                          icon={<Trash2 size={15} strokeWidth={1.6} />}
                          onClick={handleRemoveConsult}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {addedGroupEntries.map(([groupId, items]) => {
                  const catalogSrv = activeServiceById.get(groupId) || null;
                  const groupTitle =
                    catalogSrv?.title || items[0]?.serviceGroupTitle || 'Service';
                  const groupImg =
                    catalogSrv?.image ||
                    (Array.isArray(catalogSrv?.images) ? catalogSrv.images[0] : '') ||
                    '';

                  return (
                    <div key={groupId} className="pse-group">
                      <div className="pse-group__head">
                        <div className="pse-group__identity">
                          {groupImg && <img src={groupImg} alt="" className="pse-thumb" />}
                          <div style={{ minWidth: 0 }}>
                            <div className="pse-cat-title">{groupTitle}</div>
                            <div className="pse-cat-sub">
                              {items.length} {items.length === 1 ? 'selected item' : 'selected items'}
                            </div>
                          </div>
                        </div>
                        <div className="pse-group__actions">
                          {catalogSrv && (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Pencil size={13} strokeWidth={1.6} aria-hidden="true" />}
                              onClick={() => openEditService(groupId)}
                            >
                              Edit
                            </Button>
                          )}
                          <Button
                            variant="icon"
                            title={`Remove ${groupTitle}`}
                            icon={<Trash2 size={15} strokeWidth={1.6} />}
                            onClick={() => handleRemoveServiceGroup(groupId)}
                          />
                        </div>
                      </div>

                      <div className="pse-mini-grid">
                        {items.map((off) => {
                          const key = makeKey(off.serviceGroupId, off.subServiceId, off.variantId);
                          const title =
                            [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
                            off.serviceGroupTitle;
                          const fixedPaise =
                            off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0;
                          const mode = off.bookingMode || 'BOTH';
                          const img = resolveItemImage(off);

                          return (
                            <div key={key} className="pse-mini-card">
                              {img && <img src={img} alt="" className="pse-thumb" />}
                              <div className="pse-mini-card__body">
                                <div className="pse-mini-card__title">{title}</div>
                                <div className="pse-mini-card__prices">
                                  {mode !== 'HOURLY_PROVIDER' && fixedPaise > 0 && (
                                    <span className="pse-mini-card__price">
                                      {formatInr(fixedPaise)}
                                    </span>
                                  )}
                                  {mode !== 'FIXED_PRICE' &&
                                    Number(off.hourlyRateInPaise || 0) > 0 && (
                                      <span
                                        className={
                                          mode === 'HOURLY_PROVIDER' || fixedPaise <= 0
                                            ? 'pse-mini-card__price'
                                            : 'pse-mini-card__rate'
                                        }
                                      >
                                        {formatInr(off.hourlyRateInPaise)}/hr
                                      </span>
                                    )}
                                </div>
                                <div className="pse-mini-card__mode">
                                  {formatModeLabel(mode)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Consultation Modal */}
      {consultOpen && (
        <Modal
          title={hasConsult ? 'Edit Consultation' : 'Add Consultation'}
          onClose={() => setConsultOpen(false)}
          size="sm"
        >
          <form onSubmit={handleSaveConsult} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-field">
              <label htmlFor="adm-consult-fee" className="form-label">
                Consultation fee (₹)
              </label>
              <input
                id="adm-consult-fee"
                type="number"
                min="0"
                max="50000"
                step="1"
                className="input-field num"
                value={consultDraft.feeInr}
                placeholder="99"
                onChange={(e) =>
                  setConsultDraft((prev) => ({ ...prev, feeInr: e.target.value }))
                }
              />
            </div>
            <div className="form-field">
              <label htmlFor="adm-consult-desc" className="form-label">
                What&apos;s included (optional)
              </label>
              <input
                id="adm-consult-desc"
                type="text"
                maxLength={240}
                className="input-field"
                value={consultDraft.description}
                placeholder="On-site inspection & estimate"
                onChange={(e) =>
                  setConsultDraft((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </div>
            <div className="pse-modal-foot">
              <Button variant="secondary" size="sm" type="button" onClick={() => setConsultOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit">
                {hasConsult ? 'Save Changes' : 'Add Consultation'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Service Picker & Detail Modal */}
      {serviceModal && (
        <Modal
          title={
            serviceModal.step === 'list'
              ? `Select a service (${activeCatName})`
              : modalDetailService?.title || 'Service details'
          }
          onClose={() => setServiceModal(null)}
          size="lg"
        >
          {serviceModal.step === 'list' ? (
            <>
              <div className="pse-picker-grid" style={{ borderTop: 'none', paddingTop: 0 }}>
                {activeGroupList.map((srv) => {
                  const srvId = String(srv._id);
                  const meta = getServiceGroupMeta(srv);
                  const addedCount = (offeringsByGroup.get(srvId) || []).length;
                  return (
                    <button
                      key={srvId}
                      type="button"
                      className={`pse-picker-card${addedCount > 0 ? ' is-added' : ''}`}
                      onClick={() => openEditService(srvId)}
                    >
                      {meta.groupImg && <img src={meta.groupImg} alt="" className="pse-thumb" />}
                      <span className="pse-picker-card__meta">
                        <span className="pse-picker-card__title">{srv.title}</span>
                        <span className="pse-picker-card__sub">
                          {meta.countLabel}
                          {addedCount > 0 ? ` · ${addedCount} added` : ''}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="pse-modal-foot" style={{ justifyContent: 'flex-end' }}>
                <Button variant="secondary" size="sm" onClick={() => setServiceModal(null)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <div style={{ marginBottom: 10 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ArrowLeft size={14} strokeWidth={1.6} aria-hidden="true" />}
                  onClick={() => setServiceModal({ step: 'list' })}
                >
                  Back to services
                </Button>
              </div>
              {modalDetailService ? (
                renderDetailGroup(modalDetailService)
              ) : (
                <p className="pse-empty-note">This service is no longer active in the catalog.</p>
              )}
              <div className="pse-modal-foot">
                <span className="pse-cat-sub">
                  {draftMap.size} {draftMap.size === 1 ? 'item selected' : 'items selected'}
                </span>
                <div className="pse-group__actions">
                  <Button variant="secondary" size="sm" onClick={() => setServiceModal(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!serviceModal.isEdit && draftMap.size === 0}
                    onClick={handleSaveServiceGroup}
                  >
                    {serviceModal.isEdit ? 'Save Changes' : 'Done'}
                  </Button>
                </div>
              </div>
            </>
          )}
        </Modal>
      )}
    </section>
  );
};

export default ProviderServicesEditor;
