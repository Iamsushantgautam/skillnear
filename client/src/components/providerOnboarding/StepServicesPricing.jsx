import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Lock,
  Trash2,
  X,
  Pencil,
  ArrowLeft,
  Stethoscope,
} from 'lucide-react';
import toast from 'react-hot-toast';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import ConsultationEditorModal from './ConsultationEditorModal';
import { resolveCategoryConsultMeta } from '../../utils/consultationHelpers';
import { formatMoney } from '../../utils/serviceOptions';
import { normalizeItemImageFields } from '../../utils/serviceImages';
import ServiceItemImage from '../ui/ServiceItemImage';
import { filterProviderRoleCatalog } from '../../utils/providerRoleCatalog';

const toServiceImageSource = (srv) => {
  if (!srv || typeof srv !== 'object') return null;
  return normalizeItemImageFields(srv);
};

const makeKey = (serviceGroupId, subServiceId = '', variantId = 'base') =>
  `${serviceGroupId}::${subServiceId || ''}::${variantId || 'base'}`;

const normalizeSlug = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const getCatKeys = (cat) => ({
  id: String(cat?._id || ''),
  slug: String(cat?.slug || normalizeSlug(cat?.title || cat?.name || '')).toLowerCase(),
  name: String(cat?.title || cat?.name || '').trim().toLowerCase(),
});

const getServiceCatKeys = (srv) => {
  const ref = srv?.categoryId;
  const objId = ref && typeof ref === 'object' ? String(ref._id || '') : String(ref || '');
  const slug =
    ref && typeof ref === 'object' && ref.slug
      ? String(ref.slug).toLowerCase()
      : normalizeSlug(srv?.category || '');
  const name =
    (ref && typeof ref === 'object' && (ref.name || ref.title)) ||
    srv?.category ||
    '';
  return {
    id: /^[a-f0-9]{24}$/i.test(objId) ? objId : '',
    slug,
    name: String(name).trim().toLowerCase(),
  };
};

const getServiceGroupMeta = (srv) => {
  const rawSubs = Array.isArray(srv?.subServices) ? srv.subServices : [];
  const rawFlatVars = Array.isArray(srv?.variants) ? srv.variants : [];
  const groupImg = srv?.image || (Array.isArray(srv?.images) ? srv.images[0] || '' : '');

  if (rawSubs.length > 0) {
    const subs = [];
    for (const sub of rawSubs) {
      if (!sub || sub.isActive === false || sub.isAvailable === false) continue;
      const rawVars = Array.isArray(sub.variants) ? sub.variants : [];
      const activeVars = rawVars.filter((v) => v && v.isActive !== false && v.isAvailable !== false);
      // Never show sub-service whose variants are all inactive or fall back to base
      if (rawVars.length > 0 && activeVars.length === 0) continue;
      subs.push({ ...sub, variants: activeVars });
    }
    if (subs.length === 0) {
      return { kind: 'empty', countLabel: '', groupImg, subs: [], flatVars: [] };
    }
    const totalOptions = subs.reduce(
      (sum, sub) => sum + (sub.variants.length > 0 ? sub.variants.length : 1),
      0
    );
    return {
      kind: 'subs',
      countLabel: `${subs.length} ${subs.length === 1 ? 'sub-service' : 'sub-services'}${
        totalOptions > subs.length ? ` · ${totalOptions} options` : ''
      }`,
      groupImg,
      subs,
      flatVars: [],
    };
  }

  if (rawFlatVars.length > 0) {
    const flatVars = rawFlatVars.filter((v) => v && v.isAvailable !== false && v.isActive !== false);
    if (flatVars.length === 0) {
      return { kind: 'empty', countLabel: '', groupImg, subs: [], flatVars: [] };
    }
    return {
      kind: 'flatVars',
      countLabel: `${flatVars.length} ${flatVars.length === 1 ? 'variant' : 'variants'}`,
      groupImg,
      subs: [],
      flatVars,
    };
  }

  return { kind: 'single', countLabel: '1 service', groupImg, subs: [], flatVars: [] };
};

const formatModeLabel = (bookingMode) => {
  if (bookingMode === 'FIXED_PRICE') return 'Fixed only';
  if (bookingMode === 'HOURLY_PROVIDER') return 'Hourly only';
  return 'Fixed + Hourly';
};

const StepServicesPricing = ({
  professions = [],
  selectedProfessionIds = [],
  setSelectedProfessionIds = () => {},
  categories = [],
  services = [],
  serviceLocations = [],
  selectedOfferings = [],
  setSelectedOfferings,
  categoryConsultations = [],
  setCategoryConsultations,
  showProfessionSelector = true,
  allowRemoveCategory = true,
  allowMultipleCategories = true,
  showConsultation = true,
  approvedProfessions = null,
  requireConsultationProfession = false,
  initialSelectedCategorySlug = '',
  highlightTarget = null,
}) => {
  const [showPicker, setShowPicker] = useState(false);
  const [chosenCategoryKey, setChosenCategoryKey] = useState(() => {
    if (!initialSelectedCategorySlug) return '';
    const targetSlug = String(initialSelectedCategorySlug).trim().toLowerCase();
    const matched = categories.find((cat) => getCatKeys(cat).slug === targetSlug);
    if (!matched) return '';
    const cKeys = getCatKeys(matched);
    return cKeys.id || cKeys.slug;
  });
  const handledHighlightRef = useRef('');

  // Consultation modal (one-time add / edit per category)
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [consultError, setConsultError] = useState('');
  const [consultFeeError, setConsultFeeError] = useState('');
  const [consultDraft, setConsultDraft] = useState({
    feeInr: '99',
    description: 'On-site inspection & estimate',
    professionId: '',
  });

  // Service group picker modal: null | { step: 'list' } | { step: 'detail', serviceGroupId, isEdit }
  const [serviceModal, setServiceModal] = useState(null);
  const [draftOfferingsMap, setDraftOfferingsMap] = useState(() => new Map());

  const anyModalOpen = consultModalOpen || Boolean(serviceModal);

  useEffect(() => {
    if (!anyModalOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setConsultModalOpen(false);
        setServiceModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [anyModalOpen]);

  const consultationMap = useMemo(() => {
    const m = new Map();
    for (const c of categoryConsultations) {
      const key = String(c.categoryId || c.categorySlug || '');
      if (key) m.set(key, c);
      if (c.categorySlug) m.set(String(c.categorySlug).toLowerCase(), c);
    }
    return m;
  }, [categoryConsultations]);

  const eligibleCatalogServices = useMemo(() => filterProviderRoleCatalog(services, Array.isArray(approvedProfessions) ? approvedProfessions.filter((p) => p?.isActive !== false) : selectedProfessionIds), [services, approvedProfessions, selectedProfessionIds]);

  // Match services to each category reliably by ObjectId, slug, or category name
  const groupedByCategory = useMemo(() => {
    const result = new Map();

    for (const cat of categories) {
      const cKeys = getCatKeys(cat);
      const mapKey = cKeys.id || cKeys.slug;
      const matches = [];
      let hasConsultation = false;

      for (const srv of eligibleCatalogServices) {
        if (srv.isActive === false) continue;
        const sKeys = getServiceCatKeys(srv);
        const belongsToCat =
          (cKeys.id && sKeys.id && cKeys.id === sKeys.id) ||
          (cKeys.slug && sKeys.slug && cKeys.slug === sKeys.slug) ||
          (cKeys.name && sKeys.name && cKeys.name === sKeys.name);

        if (!belongsToCat) continue;
        if (srv.isConsultation === true) {
          hasConsultation = true;
          continue;
        }
        if (getServiceGroupMeta(srv).kind === 'empty') continue;
        matches.push(srv);
      }

      const subCount = matches.reduce((sum, srv) => sum + getServiceGroupMeta(srv).subs.length, 0);

      result.set(mapKey, { services: matches, subCount, hasConsultation, resolvedCatId: cKeys.id });
    }

    return result;
  }, [categories, eligibleCatalogServices]);

  // Derive the single locked category from existing selections or freshly added picker choice
  const derivedCategoryKey = useMemo(() => {
    if (allowMultipleCategories && chosenCategoryKey) return chosenCategoryKey;
    const firstOff = selectedOfferings[0];
    if (firstOff) {
      const matched = categories.find((cat) => {
        const cKeys = getCatKeys(cat);
        return (
          (firstOff.categoryId && cKeys.id === String(firstOff.categoryId)) ||
          (firstOff.categorySlug && cKeys.slug === String(firstOff.categorySlug).toLowerCase())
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
          (firstConsult.categorySlug && cKeys.slug === String(firstConsult.categorySlug).toLowerCase())
        );
      });
      if (matched) {
        const cKeys = getCatKeys(matched);
        return cKeys.id || cKeys.slug;
      }
    }
    return chosenCategoryKey;
  }, [selectedOfferings, categoryConsultations, categories, chosenCategoryKey, allowMultipleCategories]);

  const activeCategory = useMemo(() => {
    if (!derivedCategoryKey) return null;
    return (
      categories.find((cat) => {
        const cKeys = getCatKeys(cat);
        return (cKeys.id || cKeys.slug) === derivedCategoryKey;
      }) || null
    );
  }, [categories, derivedCategoryKey]);

  const isAddLocked = !allowMultipleCategories && Boolean(activeCategory);

  const activeKeys = useMemo(
    () => (activeCategory ? getCatKeys(activeCategory) : null),
    [activeCategory]
  );
  const activeMapKey = activeKeys ? activeKeys.id || activeKeys.slug : '';
  const activeCatName = activeCategory ? activeCategory.title || activeCategory.name || '' : '';
  const activeCatData = activeMapKey
    ? groupedByCategory.get(activeMapKey) || { services: [], subCount: 0 }
    : { services: [], subCount: 0 };
  const selectedProfSet = useMemo(
    () => new Set((Array.isArray(selectedProfessionIds) ? selectedProfessionIds : []).map(String)),
    [selectedProfessionIds]
  );
  const activeGroupList = activeCatData.services;

  const activeServiceById = useMemo(() => {
    const m = new Map();
    for (const srv of activeGroupList) {
      m.set(String(srv._id), srv);
    }
    return m;
  }, [activeGroupList]);

  const offeringsByGroup = useMemo(() => {
    const map = new Map();
    for (const off of selectedOfferings) {
      const gId = String(off.serviceGroupId || '');
      if (!gId) continue;
      if (!map.has(gId)) map.set(gId, []);
      map.get(gId).push(off);
    }
    return map;
  }, [selectedOfferings]);

  const activeConsult = activeKeys
    ? consultationMap.get(activeKeys.id) || consultationMap.get(activeKeys.slug) || null
    : null;
  const hasConsult = Boolean(activeConsult && activeConsult.enabled !== false);

  // Determine active eligible professions for the selected category's consultation
  const candidateConsultProfessions = useMemo(() => {
    if (Array.isArray(approvedProfessions)) {
      return approvedProfessions.filter((p) => p && p.isActive !== false);
    }
    return professions.filter(
      (p) => p && p.isActive !== false && selectedProfSet.has(String(p._id))
    );
  }, [approvedProfessions, professions, selectedProfSet]);

  const { eligibleProfessions: eligibleConsultProfessions } = useMemo(
    () =>
      activeKeys
        ? resolveCategoryConsultMeta({
            categoryId: activeKeys.id,
            categorySlug: activeKeys.slug,
            categoryName: activeCatName,
            services,
            candidateProfessions: candidateConsultProfessions,
          })
        : { eligibleProfessions: [] },
    [activeKeys, activeCatName, services, candidateConsultProfessions]
  );

  const consultProfById = useMemo(
    () => new Map(eligibleConsultProfessions.map((p) => [String(p._id), p])),
    [eligibleConsultProfessions]
  );

  const handleSelectCategory = (mapKey) => {
    setChosenCategoryKey(mapKey);
    setShowPicker(false);
  };

  const handleRemoveCategory = () => {
    setChosenCategoryKey('');
    const isOtherCategory = (item) => !((activeKeys?.id && String(item.categoryId) === activeKeys.id) || (activeKeys?.slug && String(item.categorySlug || "").toLowerCase() === activeKeys.slug));
    setSelectedOfferings(allowMultipleCategories ? selectedOfferings.filter(isOtherCategory) : []);
    if (setCategoryConsultations) setCategoryConsultations(allowMultipleCategories ? categoryConsultations.filter(isOtherCategory) : []);
    setShowPicker(false);
    setConsultModalOpen(false);
    setServiceModal(null);
    toast.success('Category removed. You can add a different service category.');
  };

  /* ---------------- Consultation modal handlers ---------------- */
  const openConsultModal = () => {
    const existing = hasConsult ? activeConsult : null;
    const rawProfId = existing?.professionId?._id || existing?.professionId || '';
    const existingProfId = rawProfId ? String(rawProfId) : '';
    setConsultError('');
    setConsultFeeError('');
    setConsultDraft({
      feeInr:
        existing && existing.feeInPaise !== undefined
          ? String(Math.round(Number(existing.feeInPaise) / 100))
          : '99',
      description: existing?.description || 'On-site inspection & estimate',
      professionId: existingProfId,
    });
    setConsultModalOpen(true);
  };

  const handleSaveConsult = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!activeCategory || !activeKeys || !setCategoryConsultations) return;
    const selectedProfId = String(consultDraft.professionId || '').trim();
    if (eligibleConsultProfessions.length === 0) {
      if (requireConsultationProfession || !selectedProfId) {
        setConsultError(
          'Profession verification or consultation role mapping is required before offering this consultation.'
        );
        return;
      }
    }
    if (!selectedProfId || !consultProfById.has(selectedProfId)) {
      setConsultError('Select an eligible verified profession for this consultation.');
      return;
    }
    const rawFee = consultDraft.feeInr === '' ? 0 : Number(consultDraft.feeInr);
    if (!Number.isFinite(rawFee) || rawFee < 0 || rawFee > 50000) {
      setConsultFeeError('Consultation fee must be between ₹0 and ₹50,000.');
      return;
    }
    const feeInPaise = Math.round(rawFee * 100);
    const description = String(consultDraft.description || '').trim();
    const chosenProf = consultProfById.get(selectedProfId);

    setCategoryConsultations((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      const idx = list.findIndex(
        (c) =>
          (activeKeys.id && String(c.categoryId || '') === activeKeys.id) ||
          (activeKeys.slug && String(c.categorySlug || '').toLowerCase() === activeKeys.slug)
      );
      const entry = {
        categoryId: activeKeys.id,
        categorySlug: activeKeys.slug,
        categoryName: activeCatName,
        professionId: selectedProfId,
        professionName: chosenProf?.name || '',
        enabled: true,
        feeInPaise,
        description,
      };
      if (idx === -1) return [...list, entry];
      const next = [...list];
      next[idx] = { ...next[idx], ...entry };
      return next;
    });

    setConsultError('');
    setConsultFeeError('');
    setConsultModalOpen(false);
  };

  const handleRemoveConsult = () => {
    if (!activeKeys || !setCategoryConsultations) return;
    setCategoryConsultations((prev) =>
      prev.filter(
        (item) =>
          !(
            (activeKeys.id && String(item.categoryId) === activeKeys.id) ||
            (activeKeys.slug && String(item.categorySlug || '').toLowerCase() === activeKeys.slug)
          )
      )
    );
  };

  /* ---------------- Service group modal handlers ---------------- */
  const seedDraftForGroup = (serviceGroupId) => {
    const existing = offeringsByGroup.get(String(serviceGroupId)) || [];
    const next = new Map();
    for (const off of existing) {
      const key = makeKey(off.serviceGroupId, off.subServiceId, off.variantId);
      next.set(key, { ...off });
    }
    setDraftOfferingsMap(next);
    return existing.length > 0;
  };

  const openAddServiceModal = () => {
    setDraftOfferingsMap(new Map());
    setServiceModal({ step: 'list' });
  };

  const openEditServiceGroupModal = (serviceGroupId) => {
    const hasExisting = seedDraftForGroup(serviceGroupId);
    setServiceModal({
      step: 'detail',
      serviceGroupId: String(serviceGroupId),
      isEdit: hasExisting,
    });
  };

  const handleChooseServiceGroup = (srvId) => {
    const hasExisting = seedDraftForGroup(srvId);
    setServiceModal({
      step: 'detail',
      serviceGroupId: String(srvId),
      isEdit: hasExisting,
    });
  };

  const toggleDraftOffering = (entry) => {
    const key = makeKey(entry.serviceGroupId, entry.subServiceId, entry.variantId);
    setDraftOfferingsMap((prev) => {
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
        localityIds: serviceLocations.map((l) => l.localityId),
      });
      return next;
    });
  };

  const updateDraftField = (key, patch) => {
    setDraftOfferingsMap((prev) => {
      const curr = prev.get(key);
      if (!curr) return prev;
      const next = new Map(prev);
      next.set(key, { ...curr, ...patch });
      return next;
    });
  };

  const toggleDraftLocality = (key, locId) => {
    setDraftOfferingsMap((prev) => {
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
    const groupId = String(serviceModal.serviceGroupId);
    const items = Array.from(draftOfferingsMap.values());

    if (!serviceModal.isEdit && items.length === 0) {
      toast.error('Select at least one sub-service or variant.');
      return;
    }

    for (const off of items) {
      const mode = off.bookingMode || 'BOTH';
      if (
        (mode === 'HOURLY_PROVIDER' || mode === 'BOTH') &&
        Number(off.hourlyRateInPaise || 0) < 5000
      ) {
        const label = off.variantTitle || off.subServiceTitle || off.serviceGroupTitle;
        toast.error(`Set an hourly rate of at least ₹50/hr for ${label}.`);
        return;
      }
    }

    setSelectedOfferings((prev) => {
      const others = prev.filter((o) => String(o.serviceGroupId) !== groupId);
      return [...others, ...items];
    });
    setServiceModal(null);
  };

  const handleRemoveServiceGroup = (serviceGroupId) => {
    const targetId = String(serviceGroupId);
    setSelectedOfferings((prev) =>
      prev.filter((o) => String(o.serviceGroupId) !== targetId)
    );
  };

  const isHighlightedEntry = (entry) => {
    if (!highlightTarget?.serviceId) return false;
    if (String(entry.serviceGroupId || '') !== String(highlightTarget.serviceId)) return false;
    const hSub = String(highlightTarget.subServiceId || '').trim();
    const hVar = String(highlightTarget.variantId || '').trim();
    if (hSub && String(entry.subServiceId || '') !== hSub) return false;
    if (hVar && hVar !== 'base' && String(entry.variantId || '') !== hVar) return false;
    return true;
  };

  useEffect(() => {
    if (!highlightTarget?.serviceId || activeGroupList.length === 0) return undefined;
    const targetId = String(highlightTarget.serviceId);
    const hKey = `${targetId}::${highlightTarget.subServiceId || ''}::${highlightTarget.variantId || ''}`;
    if (handledHighlightRef.current === hKey) return undefined;
    const srv = activeServiceById.get(targetId);
    if (!srv) return undefined;
    handledHighlightRef.current = hKey;

    const existing = offeringsByGroup.get(targetId) || [];
    const next = new Map();
    for (const off of existing) {
      const key = makeKey(off.serviceGroupId, off.subServiceId, off.variantId);
      next.set(key, { ...off });
    }

    let scrollTimer = null;
    const raf = window.requestAnimationFrame(() => {
      setDraftOfferingsMap(next);
      setServiceModal({
        step: 'detail',
        serviceGroupId: targetId,
        isEdit: existing.length > 0,
      });
      scrollTimer = window.setTimeout(() => {
        document
          .querySelector('.po-item-row.is-highlighted')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    });

    return () => {
      window.cancelAnimationFrame(raf);
      if (scrollTimer) window.clearTimeout(scrollTimer);
    };
  }, [highlightTarget, activeGroupList, activeServiceById, offeringsByGroup]);

  const renderDraftRow = (entry) => {
    const key = makeKey(entry.serviceGroupId, entry.subServiceId, entry.variantId);
    const selected = draftOfferingsMap.get(key);
    const isHighlighted = isHighlightedEntry(entry);
    const catalogInr = Number(entry.fixedPriceInPaise || 0) / 100;
    const myPricePaise = selected
      ? selected.proposedFixedPriceInPaise ?? selected.fixedPriceInPaise ?? 0
      : entry.fixedPriceInPaise || 0;
    const myPriceInr = myPricePaise > 0 ? myPricePaise / 100 : '';
    const hourlyInr = selected ? Number(selected.hourlyRateInPaise || 0) / 100 : '';
    const displayTitle = entry.variantTitle || entry.subServiceTitle || entry.serviceGroupTitle;

    return (
      <div
        key={key}
        className={`po-item-row${selected ? ' is-selected' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
      >
        <div className="po-item-row__top">
          <label className="po-item-check">
            <input
              type="checkbox"
              checked={Boolean(selected)}
              onChange={() => toggleDraftOffering(entry)}
            />
            <ServiceItemImage item={entry} className="po-item-thumb" />
            <span className="po-item-meta">
              <span className="po-item-title">
                {displayTitle}
                {isHighlighted && <span className="po-new-tag">New</span>}
              </span>
              {entry.description && (
                <span className="po-item-desc">{entry.description}</span>
              )}
            </span>
          </label>
          <span className="po-item-catalog">
            {catalogInr > 0 ? formatMoney(catalogInr, 'INR') : 'Custom'}
          </span>
        </div>

        {selected && (
          <div className="po-item-editor">
            <div className="po-inline-pricing">
              <div className="dash-field">
                <label htmlFor={`draft-price-${key}`} className="po-mini-label">
                  Fixed price (₹)
                </label>
                <input
                  id={`draft-price-${key}`}
                  type="number"
                  min="0"
                  max="500000"
                  step="1"
                  className="dash-input po-mini-input"
                  value={myPriceInr}
                  placeholder={catalogInr > 0 ? String(catalogInr) : 'e.g. 249'}
                  onChange={(e) => {
                    const val =
                      e.target.value === '' ? 0 : Math.round(Number(e.target.value) * 100);
                    updateDraftField(key, { proposedFixedPriceInPaise: Math.max(0, val) });
                  }}
                />
              </div>

              <div className="dash-field">
                <label htmlFor={`draft-mode-${key}`} className="po-mini-label">
                  Booking mode
                </label>
                <Dropdown
                  id={`draft-mode-${key}`}
                  size="sm"
                  triggerClassName="po-mini-input"
                  value={selected.bookingMode || 'BOTH'}
                  onChange={(val) => updateDraftField(key, { bookingMode: val })}
                  options={[
                    { value: 'BOTH', label: 'Fixed + Hourly' },
                    { value: 'FIXED_PRICE', label: 'Fixed only' },
                    { value: 'HOURLY_PROVIDER', label: 'Hourly only' },
                  ]}
                />
              </div>

              <div className="dash-field">
                <label htmlFor={`draft-rate-${key}`} className="po-mini-label">
                  Hourly rate (₹/hr)
                </label>
                <input
                  id={`draft-rate-${key}`}
                  type="number"
                  min="50"
                  max="50000"
                  step="10"
                  className="dash-input po-mini-input"
                  disabled={selected.bookingMode === 'FIXED_PRICE'}
                  value={selected.bookingMode === 'FIXED_PRICE' ? '' : hourlyInr || ''}
                  placeholder={selected.bookingMode === 'FIXED_PRICE' ? 'Not used' : 'e.g. 350'}
                  onChange={(e) => {
                    const val =
                      e.target.value === '' ? 0 : Math.round(Number(e.target.value) * 100);
                    updateDraftField(key, { hourlyRateInPaise: Math.max(0, val) });
                  }}
                />
              </div>
            </div>

            {serviceLocations.length > 0 && (
              <div className="po-loc-chips" aria-label="Supported localities for this service">
                {serviceLocations.map((loc) => {
                  const active = (selected.localityIds || []).includes(loc.localityId);
                  return (
                    <button
                      key={loc.localityId}
                      type="button"
                      className={`po-loc-chip${active ? ' is-active' : ''}`}
                      aria-pressed={active}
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

  const renderDetailServiceGroup = (srv) => {
    if (!srv || !activeKeys) return null;
    const srvId = String(srv._id);
    const resolvedCatId = activeKeys.id || getServiceCatKeys(srv).id;
    const meta = getServiceGroupMeta(srv);
    if (meta.kind === 'empty') return null;

    if (meta.kind === 'single') {
      const basePaise =
        Number(srv.priceInPaise || 0) || Math.round(Number(srv.price || 0) * 100);
      const srvImg = toServiceImageSource(srv);
      return (
        <div className="po-modal-group-list">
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
            image: srvImg?.image || '',
            secondaryImage: srvImg?.secondaryImage || '',
            description: srv.description || '',
            fixedPriceInPaise: basePaise,
          })}
        </div>
      );
    }

    if (meta.kind === 'flatVars') {
      return (
        <div className="po-modal-group-list">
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
              image: v.image || '',
              secondaryImage: v.secondaryImage || '',
              description: v.description || '',
              fixedPriceInPaise: varPaise,
            });
          })}
        </div>
      );
    }

    return (
      <div className="po-modal-group-list">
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
              image: sub.image || '',
              secondaryImage: sub.secondaryImage || '',
              description: sub.description || '',
              fixedPriceInPaise: subPaise,
            });
          }

          return (
            <div key={`${srvId}-${subId}`} className="po-sub-group">
              <div className="po-sub-group__title">
                <ServiceItemImage item={sub} className="po-sub-thumb" />
                <span>{sub.title}</span>
                <span className="po-sub-group__count">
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
                  image: v.image || '',
                  secondaryImage: v.secondaryImage || '',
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

  const addedGroupEntries = Array.from(offeringsByGroup.entries()).filter(([,items]) => items.some((o) => (activeKeys?.id && String(o.categoryId) === activeKeys.id) || (activeKeys?.slug && String(o.categorySlug || "").toLowerCase() === activeKeys.slug)));
  const selectedInActiveCat = activeKeys
    ? selectedOfferings.filter(
        (o) =>
          (activeKeys.id && String(o.categoryId) === activeKeys.id) ||
          (activeKeys.slug && String(o.categorySlug || '').toLowerCase() === activeKeys.slug)
      ).length
    : 0;

  const modalDetailService =
    serviceModal?.step === 'detail'
      ? activeServiceById.get(String(serviceModal.serviceGroupId)) || null
      : null;

  return (
    <div className="dash-stack" style={{ gap: 'var(--space-4)' }}>
      {showProfessionSelector && Array.isArray(professions) && professions.length > 0 && (
        <section className="po-section">
          <div className="po-section__head">
            <div>
              <h2 className="po-section__title">Your profession(s) *</h2>
              <p className="po-section__desc">
                Select one or more roles you are qualified for. Only services mapped to your selected professions are shown below. Admin verifies roles before jobs are dispatched.
              </p>
            </div>
          </div>
          <div style={{ maxWidth: 480 }}>
            <Dropdown
              id="po-professions"
              multiple
              ariaLabel="Select your professions"
              placeholder="Choose one or more professions"
              value={selectedProfessionIds}
              options={professions.map((p) => ({
                value: String(p._id),
                label: p.name,
                hint: p.description || '',
              }))}
              onChange={(vals) => {
                if (Array.isArray(vals) && new Set(vals.map(String)).size > 3) { toast.error("Select at most 3 professional roles."); return; }
                setSelectedProfessionIds(Array.isArray(vals) ? vals : []);
              }}
            />
          </div>
          {selectedProfessionIds.length === 0 && (
            <p className="po-section__desc" style={{ marginTop: 8, color: '#9a3412' }}>
              Select at least one profession above to view eligible services in your chosen category.
            </p>
          )}
        </section>
      )}

      <section className="po-section">
        <div className="po-section__head">
          <div>
            <h2 className="po-section__title">Services &amp; pricing *</h2>
            <p className="po-section__desc">
              Add <strong>one</strong> service category for your provider account, then add consultation and services.
            </p>
          </div>
          <Button
            variant={isAddLocked ? 'outline' : 'primary'}
            size="sm"
            disabled={isAddLocked}
            title={
              isAddLocked
                ? 'This form edits one category at a time.'
                : 'Add a service category'
            }
            icon={
              isAddLocked ? (
                <Lock size={14} aria-hidden="true" />
              ) : (
                <Plus size={15} aria-hidden="true" />
              )
            }
            onClick={() => setShowPicker(true)}
          >
            {isAddLocked ? 'Service added' : 'Add service'}
          </Button>
        </div>

        {/* One-category picker card shown only when Add service is clicked */}
        {!isAddLocked && showPicker && (
          <div
            className="po-cat-accordion"
            role="region"
            aria-label="Select one service category"
          >
            <div className="po-cat-accordion__head" style={{ cursor: 'default' }}>
              <div>
                <div className="po-cat-card-title">Choose a service category</div>
                <div className="po-cat-card-sub">
                  {allowMultipleCategories ? "Add or switch between service categories." : "Select the category for this request."}
                </div>
              </div>
              <Button
                variant="icon"
                size="sm"
                aria-label="Close category picker"
                icon={<X size={16} aria-hidden="true" />}
                onClick={() => setShowPicker(false)}
              />
            </div>

            <div className="po-cat-picker-grid">
              {(() => {
                const selectableCategories = categories.filter((cat) => {
                  const cKeys = getCatKeys(cat);
                  const mapKey = cKeys.id || cKeys.slug;
                  const catData = groupedByCategory.get(mapKey);
                  return Boolean(catData && (catData.services.length > 0 || (showConsultation && catData.hasConsultation)));
                });
                if (selectableCategories.length === 0) {
                  return (
                    <p className="po-section__desc" style={{ margin: 0 }}>
                      No active categories available right now.
                    </p>
                  );
                }
                return selectableCategories.map((cat) => {
                  const cKeys = getCatKeys(cat);
                  const mapKey = cKeys.id || cKeys.slug;
                  const catName = cat.title || cat.name || '';
                  const catData = groupedByCategory.get(mapKey) || { services: [], subCount: 0 };
                  return (
                    <button
                      key={mapKey}
                      type="button"
                      className="po-cat-picker-item"
                      onClick={() => handleSelectCategory(mapKey)}
                    >
                      {cat.image && (
                        <img src={cat.image} alt="" loading="lazy" className="po-cat-accordion__thumb" />
                      )}
                      <span className="po-cat-picker-item__meta">
                        <span className="po-cat-picker-item__name">{catName}</span>
                        <span className="po-cat-picker-item__count">
                          {catData.services.length}{' '}
                          {catData.services.length === 1 ? 'service' : 'services'}
                        </span>
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {allowMultipleCategories && (selectedOfferings.length > 0 || categoryConsultations.length > 0) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            {categories.filter((cat) => { const keys = getCatKeys(cat); return [...selectedOfferings, ...categoryConsultations].some((o) => (keys.id && String(o.categoryId) === keys.id) || (keys.slug && String(o.categorySlug || "").toLowerCase() === keys.slug)); }).map((cat) => { const keys = getCatKeys(cat); const key = keys.id || keys.slug; return <Button key={key} type="button" size="sm" variant={derivedCategoryKey === key ? "primary" : "outline"} onClick={() => handleSelectCategory(key)}>{cat.title || cat.name}</Button>; })}
          </div>
        )}
        {/* Empty prompt before a category is added */}
        {!activeCategory && !showPicker && (
          <p className="po-notice" style={{ margin: 0 }}>
            No service category added yet. Click <strong>Add service</strong> to choose one category.
          </p>
        )}

        {/* Single added category card */}
        {activeCategory && activeKeys && (
          <div className="po-cat-accordion">
            <div className="po-cat-accordion__head" style={{ cursor: 'default' }}>
              <div className="po-cat-head-info">
                {activeCategory.image && (
                  <img
                    src={activeCategory.image}
                    alt=""
                    loading="lazy"
                    className="po-cat-accordion__thumb"
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <div className="po-cat-card-title">{activeCatName}</div>
                  <div className="po-cat-card-sub">
                    {addedGroupEntries.length}{' '}
                    {addedGroupEntries.length === 1 ? 'service card' : 'service cards'}
                    {selectedInActiveCat > 0 ? ` · ${selectedInActiveCat} items` : ''}
                    {showConsultation && hasConsult ? ' · Consultation added' : ''}
                  </div>
                </div>
              </div>
              {allowRemoveCategory && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<Trash2 size={14} aria-hidden="true" />}
                  onClick={handleRemoveCategory}
                >
                  Remove
                </Button>
              )}
            </div>

            <div className="po-cat-panel">
              {/* Primary action buttons inside category */}
              <div className="po-cat-toolbar">
                {showConsultation && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={hasConsult}
                    title={
                      hasConsult
                        ? 'Consultation is a one-time add per category. Use Edit on the consultation card below.'
                        : `Add consultation for ${activeCatName}`
                    }
                    icon={
                      hasConsult ? (
                        <Lock size={13} aria-hidden="true" />
                      ) : (
                        <Stethoscope size={14} aria-hidden="true" />
                      )
                    }
                    onClick={openConsultModal}
                  >
                    {hasConsult ? 'Consultation Added' : 'Add Consultation'}
                  </Button>
                )}

                <Button
                  variant="primary"
                  size="sm"
                  disabled={activeGroupList.length === 0}
                  title={
                    activeGroupList.length === 0
                      ? 'No published services in this category yet.'
                      : `Add a service from ${activeCatName}`
                  }
                  icon={<Plus size={15} aria-hidden="true" />}
                  onClick={openAddServiceModal}
                >
                  Add Service
                </Button>
              </div>

              {/* Empty state when neither consultation nor service cards added */}
              {!(showConsultation && hasConsult) && addedGroupEntries.length === 0 && (
                <p className="po-notice" style={{ margin: 0 }}>
                  {activeGroupList.length === 0
                    ? showConsultation
                      ? 'No published services under this category yet. Click Add Consultation to offer an inspection visit.'
                      : 'No published services under this category yet.'
                    : showConsultation
                      ? 'No services added yet. Click Add Consultation or Add Service to select services, sub-services, and variants.'
                      : 'No services added yet. Click Add Service to select services, sub-services, and variants.'}
                </p>
              )}

              {/* Consultation card + Added service cards */}
              {((showConsultation && hasConsult) || addedGroupEntries.length > 0) && (
                <div className="po-added-stack">
                  {showConsultation && hasConsult && activeConsult && (
                    <article className="po-added-card" aria-label="Consultation service">
                      <div className="po-added-card__head">
                        <div className="po-added-card__identity">
                          <span className="po-added-card__icon" aria-hidden="true">
                            <Stethoscope size={16} />
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="po-added-card__title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span>Consultation &amp; Inspection</span>
                              {activeConsult.professionId ? (
                                <span
                                  style={{
                                    padding: '1px 8px',
                                    borderRadius: 999,
                                    background: '#f0f1f3',
                                    color: '#202020',
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                >
                                  {consultProfById.get(String(activeConsult.professionId))?.name ||
                                    activeConsult.professionName ||
                                    'Mapped'}
                                </span>
                              ) : (
                                <span
                                  style={{
                                    padding: '1px 8px',
                                    borderRadius: 999,
                                    background: '#ffedd5',
                                    color: '#9a3412',
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                >
                                  Unmapped
                                </span>
                              )}
                            </div>
                            <div className="po-added-card__sub">
                              {activeConsult.description || `On-site visit & estimate for ${activeCatName}`}
                            </div>
                          </div>
                        </div>

                        <div className="po-added-card__actions">
                          <div className="po-summary-price">
                            <div className="po-summary-price__primary">
                              {Number(activeConsult.feeInPaise || 0) > 0
                                ? formatMoney(Number(activeConsult.feeInPaise) / 100, 'INR')
                                : 'Free'}
                            </div>
                            <div className="po-summary-price__secondary">per visit</div>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<Pencil size={13} aria-hidden="true" />}
                            onClick={openConsultModal}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="icon"
                            size="sm"
                            aria-label="Remove consultation"
                            icon={<Trash2 size={15} aria-hidden="true" />}
                            onClick={handleRemoveConsult}
                          />
                        </div>
                      </div>
                    </article>
                  )}

                  {addedGroupEntries.map(([groupId, items]) => {
                    const catalogSrv = activeServiceById.get(groupId) || null;
                    const groupTitle = catalogSrv?.title || items[0]?.serviceGroupTitle || 'Service';
                    const groupImgSource = toServiceImageSource(catalogSrv);

                    return (
                      <article
                        key={groupId}
                        className="po-added-card"
                        aria-label={`${groupTitle} service card`}
                      >
                        <div className="po-added-card__head">
                          <div className="po-added-card__identity">
                            <ServiceItemImage
                              item={groupImgSource}
                              className="po-group-thumb"
                            />
                            <div style={{ minWidth: 0 }}>
                              <div className="po-added-card__title">{groupTitle}</div>
                              <div className="po-added-card__sub">
                                {items.length} {items.length === 1 ? 'selected item' : 'selected items'}
                              </div>
                            </div>
                          </div>

                          <div className="po-added-card__actions">
                            {catalogSrv && (
                              <Button
                                variant="outline"
                                size="sm"
                                icon={<Pencil size={13} aria-hidden="true" />}
                                onClick={() => openEditServiceGroupModal(groupId)}
                              >
                                Edit
                              </Button>
                            )}
                            <Button
                              variant="icon"
                              size="sm"
                              aria-label={`Remove ${groupTitle}`}
                              icon={<Trash2 size={15} aria-hidden="true" />}
                              onClick={() => handleRemoveServiceGroup(groupId)}
                            />
                          </div>
                        </div>

                        <div className="po-added-card__grid">
                          {items.map((off) => {
                            const key = makeKey(off.serviceGroupId, off.subServiceId, off.variantId);
                            const title =
                              [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
                              off.serviceGroupTitle;
                            const fixedPaise =
                              off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0;
                            const mode = off.bookingMode || 'BOTH';

                            return (
                              <div key={key} className="po-added-mini-card">
                                <ServiceItemImage
                                  item={off}
                                  className="po-cat-accordion__thumb"
                                />
                                <div className="po-added-mini-card__body">
                                  <div className="po-added-mini-card__title">{title}</div>
                                  <div className="po-added-mini-card__price-row">
                                    {mode !== 'HOURLY_PROVIDER' && fixedPaise > 0 && (
                                      <span className="po-added-mini-card__price">
                                        {formatMoney(fixedPaise / 100, 'INR')}
                                      </span>
                                    )}
                                    {mode !== 'FIXED_PRICE' &&
                                      Number(off.hourlyRateInPaise || 0) > 0 && (
                                        <span
                                          className={
                                            mode === 'HOURLY_PROVIDER' || fixedPaise <= 0
                                              ? 'po-added-mini-card__price'
                                              : 'po-added-mini-card__rate'
                                          }
                                        >
                                          {formatMoney(Number(off.hourlyRateInPaise) / 100, 'INR')}/hr
                                        </span>
                                      )}
                                  </div>
                                  <div className="po-added-mini-card__mode">
                                    {formatModeLabel(mode)}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Shared Consultation Modal (portaled outside parent form — zero nested form markup) */}
      {showConsultation && activeCategory && (
        <ConsultationEditorModal
          open={consultModalOpen}
          isEdit={hasConsult}
          categoryName={activeCatName}
          eligibleProfessions={eligibleConsultProfessions}
          draft={consultDraft}
          setDraft={setConsultDraft}
          professionError={consultError}
          feeError={consultFeeError}
          onClearProfessionError={() => setConsultError('')}
          onClearFeeError={() => setConsultFeeError('')}
          onClose={() => setConsultModalOpen(false)}
          onSave={handleSaveConsult}
        />
      )}

      {/* Service Picker & Sub-service/Variant Modal (portaled outside parent form) */}
      {serviceModal &&
        activeCategory &&
        (typeof document !== 'undefined' ? createPortal : (node) => node)(
          <div
            className="po-modal-overlay"
            role="presentation"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setServiceModal(null);
            }}
          >
            <div
              className="po-modal po-modal--lg"
              role="dialog"
              aria-modal="true"
              aria-labelledby="po-service-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              {serviceModal.step === 'list' ? (
                <>
                  <div className="po-modal__head">
                    <div>
                      <h3 id="po-service-modal-title" className="po-modal__title">
                        Select a service
                      </h3>
                      <p className="po-modal__sub">
                        Choose one service from {activeCatName} to select its sub-services and variants.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="icon"
                      size="sm"
                      aria-label="Close service picker"
                      icon={<X size={16} aria-hidden="true" />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setServiceModal(null);
                      }}
                    />
                  </div>

                  <div className="po-modal__body">
                    <div className="po-picker-grid">
                      {activeGroupList.map((srv) => {
                        const srvId = String(srv._id);
                        const meta = getServiceGroupMeta(srv);
                        const addedCount = (offeringsByGroup.get(srvId) || []).length;
                        return (
                          <button
                            key={srvId}
                            type="button"
                            className={`po-cat-picker-item${addedCount > 0 ? ' is-added' : ''}`}
                            onClick={() => handleChooseServiceGroup(srvId)}
                          >
                            <ServiceItemImage
                              item={toServiceImageSource(srv)}
                              className="po-cat-accordion__thumb"
                            />
                            <span className="po-cat-picker-item__meta">
                              <span className="po-cat-picker-item__name">{srv.title}</span>
                              <span className="po-cat-picker-item__count">
                                {meta.countLabel}
                                {addedCount > 0 ? ` · ${addedCount} added` : ''}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="po-modal__foot">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setServiceModal(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="po-modal__head">
                    <div className="po-modal__head-left">
                      <Button
                        type="button"
                        variant="icon"
                        size="sm"
                        aria-label="Back to all services"
                        icon={<ArrowLeft size={16} aria-hidden="true" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          setServiceModal({ step: 'list' });
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <h3 id="po-service-modal-title" className="po-modal__title">
                          {modalDetailService?.title || 'Service details'}
                        </h3>
                        <p className="po-modal__sub">
                          Select sub-services &amp; variants and set your pricing.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="icon"
                      size="sm"
                      aria-label="Close service editor"
                      icon={<X size={16} aria-hidden="true" />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setServiceModal(null);
                      }}
                    />
                  </div>

                  <div className="po-modal__body">
                    {modalDetailService ? (
                      renderDetailServiceGroup(modalDetailService)
                    ) : (
                      <p className="po-notice" style={{ margin: 0 }}>
                        This service is no longer available in the active catalog.
                      </p>
                    )}
                  </div>

                  <div className="po-modal__foot po-modal__foot--split">
                    <span className="po-modal__count">
                      {draftOfferingsMap.size}{' '}
                      {draftOfferingsMap.size === 1 ? 'item selected' : 'items selected'}
                    </span>
                    <div className="po-modal__foot-actions">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setServiceModal(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={!serviceModal.isEdit && draftOfferingsMap.size === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSaveServiceGroup();
                        }}
                      >
                        {serviceModal.isEdit ? 'Save Changes' : 'Done'}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default StepServicesPricing;
