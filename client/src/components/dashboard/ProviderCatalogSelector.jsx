import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ArrowLeft, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { useProviderProfessionsSync } from '../../store/useProviderProfessionsStore';
import Button from '../ui/Button';
import StatusBadge from './shared/StatusBadge';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import SubServiceRow from '../catalog/SubServiceRow';
import StepServicesPricing from '../providerOnboarding/StepServicesPricing';
import ConsultationEditorModal from '../providerOnboarding/ConsultationEditorModal';
import { resolveCategoryConsultMeta } from '../../utils/consultationHelpers';
import '../../styles/CategoryCatalog.css';
import '../../styles/ProviderOnboarding.css';
import '../../provider-app/ProviderServicesPricing.css';

const toPaise = (item) => {
  const p = Number(item?.priceInPaise);
  if (Number.isFinite(p) && p > 0) return Math.round(p);
  const inr = Number(item?.price);
  return Number.isFinite(inr) && inr > 0 ? Math.round(inr * 100) : 0;
};

const normSlug = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const matchSub = (sub, key) => {
  const k = String(key || '').trim();
  return Boolean(k) && (String(sub?._id || '') === k || String(sub?.slug || '') === k);
};

const matchVar = (v, key) => {
  const k = String(key || '').trim();
  return (
    Boolean(k) &&
    (String(v?._id || '') === k ||
      String(v?.variantId || '') === k ||
      String(v?.slug || '') === k)
  );
};

/**
 * Hydrates StepServicesPricing selectedOfferings[] from an existing provider
 * category card (handling modern, composite `sub::var`, and legacy option IDs)
 * and enriches pricing/mode/localities from ProviderOffering records.
 */
const hydrateOfferingsFromCard = (
  card,
  fullServices = [],
  fullCategories = [],
  existingOfferings = [],
  serviceLocations = []
) => {
  if (!card) return [];
  const srvById = new Map(fullServices.map((s) => [String(s._id), s]));
  const catSlug = String(card.categorySlug || '').toLowerCase();
  const catDoc = fullCategories.find(
    (c) =>
      String(c.slug || normSlug(c.title || c.name)).toLowerCase() === catSlug ||
      (card.categoryId && String(c._id) === String(card.categoryId))
  );
  const resolvedCatId = String(catDoc?._id || card.categoryId || '');
  const resolvedCatName = catDoc?.title || catDoc?.name || card.categoryName || '';

  const offByExact = new Map();
  const offByGroupVar = new Map();
  for (const off of existingOfferings) {
    const gId = String(off?.serviceGroupId?._id || off?.serviceGroupId || '');
    const sId = String(off?.subServiceId || '');
    const vId = String(off?.variantId || 'base');
    if (!gId) continue;
    offByExact.set(`${gId}::${sId}::${vId}`, off);
    offByGroupVar.set(`${gId}::${vId}`, off);
  }

  const defaultLocalities = serviceLocations.map((l) => l.localityId).filter(Boolean);
  const resolved = [];
  const seenKeys = new Set();
  const leafServiceIds = new Set();
  const variantSubIds = new Set();

  for (const opt of Array.isArray(card.selectedOptions) ? card.selectedOptions : []) {
    const sid = String(opt?.serviceId || opt?.service || '').trim();
    const srv = srvById.get(sid);
    if (!srv) continue;

    let subId = String(opt?.subServiceId || '').trim();
    let varId = String(opt?.variantId || 'base').trim() || 'base';
    let subTitle = '';
    let varTitle = '';
    let image = '';
    let secondaryImage = '';
    let description = srv.description || '';
    let fixedPriceInPaise = toPaise(srv);
    let isLeaf = false;
    let isParentSubWithVariants = false;

    const subs = Array.isArray(srv.subServices) ? srv.subServices : [];
    const flatVars = Array.isArray(srv.variants) ? srv.variants : [];

    if (subs.length > 0) {
      if (!subId && varId.includes('::')) {
        const [left, right] = varId.split('::');
        subId = left || '';
        varId = right || 'base';
      }

      let matchedSub = subId ? subs.find((s) => matchSub(s, subId)) : null;
      let matchedVar = null;

      if (!matchedSub && varId !== 'base') {
        matchedSub = subs.find((s) => matchSub(s, varId)) || null;
        if (!matchedSub) {
          for (const s of subs) {
            const foundV = Array.isArray(s.variants)
              ? s.variants.find((x) => matchVar(x, varId))
              : null;
            if (foundV) {
              matchedSub = s;
              matchedVar = foundV;
              break;
            }
          }
        }
      } else if (matchedSub && varId !== 'base' && Array.isArray(matchedSub.variants)) {
        matchedVar = matchedSub.variants.find((x) => matchVar(x, varId)) || null;
      }

      if (matchedSub) {
        subId = String(matchedSub._id || matchedSub.slug || '');
        subTitle = matchedSub.title || '';
        const subVars = Array.isArray(matchedSub.variants) ? matchedSub.variants : [];
        if (matchedVar) {
          varId = String(matchedVar._id || matchedVar.variantId || matchedVar.slug || 'base');
          varTitle = matchedVar.title || matchedVar.name || '';
          // Strict per-item image fields — never fall back to parent sub-service or service cover
          image = String(matchedVar.image || '').trim();
          secondaryImage = String(matchedVar.secondaryImage || '').trim();
          description = matchedVar.description || description;
          fixedPriceInPaise = toPaise(matchedVar) || toPaise(matchedSub) || fixedPriceInPaise;
          isLeaf = true;
          variantSubIds.add(`${sid}::${subId}`);
        } else {
          varId = 'base';
          // Strict per-item image fields — never fall back to parent service cover
          image = String(matchedSub.image || '').trim();
          secondaryImage = String(matchedSub.secondaryImage || '').trim();
          description = matchedSub.description || description;
          fixedPriceInPaise = toPaise(matchedSub) || fixedPriceInPaise;
          isParentSubWithVariants = subVars.length > 0;
          isLeaf = subVars.length === 0;
        }
      }
    } else if (varId !== 'base' && flatVars.length > 0) {
      const matchedVar = flatVars.find((x) => matchVar(x, varId));
      if (matchedVar) {
        varId = String(matchedVar._id || matchedVar.variantId || matchedVar.slug || 'base');
        varTitle = matchedVar.title || matchedVar.name || '';
        // Strict per-item image fields — never fall back to parent service cover
        image = String(matchedVar.image || '').trim();
        secondaryImage = String(matchedVar.secondaryImage || '').trim();
        description = matchedVar.description || description;
        fixedPriceInPaise = toPaise(matchedVar) || fixedPriceInPaise;
        isLeaf = true;
      }
    } else if (subs.length === 0 && flatVars.length === 0) {
      image = String(srv.image || (Array.isArray(srv.images) ? srv.images[0] || '' : '')).trim();
      secondaryImage = String(
        srv.secondaryImage || (Array.isArray(srv.images) ? srv.images[1] || '' : '')
      ).trim();
      isLeaf = true;
    }

    if (isLeaf) leafServiceIds.add(sid);
    const dedupeKey = `${sid}::${subId}::${varId}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const existingOff =
      offByExact.get(dedupeKey) || offByGroupVar.get(`${sid}::${varId}`) || null;
    const bookingMode = existingOff?.bookingMode || 'BOTH';
    const hourlyRateInPaise = Number(existingOff?.hourlyRateInPaise || 0) ||
      (fixedPriceInPaise >= 5000 ? fixedPriceInPaise : 30000);
    const proposedFixedPriceInPaise =
      existingOff?.proposedFixedPriceInPaise ?? existingOff?.fixedPriceInPaise ?? fixedPriceInPaise;
    const localityIds =
      Array.isArray(existingOff?.localityIds) && existingOff.localityIds.length > 0
        ? existingOff.localityIds
        : defaultLocalities;

    resolved.push({
      isLeaf,
      isParentSubWithVariants,
      offering: {
        categoryId: resolvedCatId,
        categorySlug: catSlug,
        categoryName: resolvedCatName,
        serviceGroupId: sid,
        serviceGroupTitle: srv.title || '',
        subServiceId: subId,
        subServiceTitle: subTitle,
        variantId: varId,
        variantTitle: varTitle,
        image,
        secondaryImage,
        description,
        fixedPriceInPaise,
        proposedFixedPriceInPaise,
        bookingMode,
        hourlyRateInPaise,
        localityIds,
      },
    });
  }

  return resolved
    .filter((entry) => {
      const { offering } = entry;
      if (
        !entry.isLeaf &&
        !entry.isParentSubWithVariants &&
        leafServiceIds.has(offering.serviceGroupId)
      ) {
        return false;
      }
      if (
        entry.isParentSubWithVariants &&
        variantSubIds.has(`${offering.serviceGroupId}::${offering.subServiceId}`)
      ) {
        return false;
      }
      return true;
    })
    .map((entry) => entry.offering);
};

const ProviderCatalogSelector = ({
  user,
  compact = false,
  embedded = false,
  onBack = null,
  onSubmitted = null,
  highlightTarget = null,
}) => {
  const updateUserInfo = useAuthStore((s) => s.updateUserInfo);
  const { approvedProfessions } = useProviderProfessionsSync(
    user,
    Boolean(user?._id && user?.role === 'provider')
  );
  const catalogCacheRef = useRef(null);
  const handledHighlightRef = useRef('');

  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busySlug, setBusySlug] = useState('');
  const [confirmRemoveSlug, setConfirmRemoveSlug] = useState('');
  const [expandedSlugs, setExpandedSlugs] = useState(() => new Set());

  // Shared StepServicesPricing form state
  const [formOpen, setFormOpen] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [editingSlug, setEditingSlug] = useState('');
  const [catalogCategories, setCatalogCategories] = useState([]);
  const [catalogServices, setCatalogServices] = useState([]);
  const [selectedOfferings, setSelectedOfferings] = useState([]);
  const [categoryConsultations, setCategoryConsultations] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const categoryConsultationsRef = useRef([]);
  const selectedOfferingsRef = useRef([]);

  // Standalone Consultation section state (profession-based multiple consultations via /api/provider/consultations)
  const [consultations, setConsultations] = useState([]);
  const [consultEligibleProfs, setConsultEligibleProfs] = useState([]);
  const [consultLimit, setConsultLimit] = useState(0);
  const [consultCount, setConsultCount] = useState(0);
  const [consultLoading, setConsultLoading] = useState(false);
  const [consultLoadError, setConsultLoadError] = useState('');
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [editingConsultation, setEditingConsultation] = useState(null);
  const [consultDraft, setConsultDraft] = useState({
    professionId: '',
    categoryId: '',
    feeInr: '99',
    description: 'On-site inspection & estimate',
    enabled: true,
  });
  const [consultProfError, setConsultProfError] = useState('');
  const [consultCatError, setConsultCatError] = useState('');
  const [consultFeeError, setConsultFeeError] = useState('');
  const [consultSubmitError, setConsultSubmitError] = useState('');
  const [savingConsult, setSavingConsult] = useState(false);

  useEffect(() => {
    categoryConsultationsRef.current = categoryConsultations;
  }, [categoryConsultations]);

  useEffect(() => {
    selectedOfferingsRef.current = selectedOfferings;
  }, [selectedOfferings]);

  const serviceLocations = useMemo(
    () =>
      Array.isArray(user?.providerDetails?.serviceLocations)
        ? user.providerDetails.serviceLocations
        : [],
    [user?.providerDetails?.serviceLocations]
  );

  const loadCardsOnly = useCallback(async () => {
    const reqRes = await api.get('/api/users/provider/category-requests');
    setCards(Array.isArray(reqRes.data?.requests) ? reqRes.data.requests : []);
  }, []);

  const applyConsultOverview = useCallback((data) => {
    setConsultations(Array.isArray(data?.consultations) ? data.consultations : []);
    setConsultEligibleProfs(
      Array.isArray(data?.eligibleProfessions) ? data.eligibleProfessions : []
    );
    setConsultLimit(Number(data?.limit || 0));
    setConsultCount(Number(data?.count || 0));
    setConsultLoadError('');
  }, []);

  const loadConsultations = useCallback(async () => {
    setConsultLoading(true);
    try {
      const { data } = await api.get('/api/provider/consultations');
      applyConsultOverview(data);
    } catch (err) {
      setConsultLoadError(
        err?.response?.data?.message || 'Could not load profession consultations.'
      );
    } finally {
      setConsultLoading(false);
    }
  }, [applyConsultOverview]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await Promise.all([loadCardsOnly(), loadConsultations()]);
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not load service categories.');
    } finally {
      setLoading(false);
    }
  }, [loadCardsOnly, loadConsultations]);

  // Refresh consultation eligibility automatically whenever approved professions change
  useEffect(() => {
    if (!user?.token) return;
    loadConsultations();
  }, [user?.token, approvedProfessions.length, loadConsultations]);

  useEffect(() => {
    if (user?.token) loadData();
  }, [user?.token, loadData]);

  const ensureOnboardingCatalog = useCallback(async ({ forceFresh = false } = {}) => {
    if (!forceFresh && catalogCacheRef.current) return catalogCacheRef.current;
    const { data } = await api.get('/api/provider-applications/catalog', {
      params: { _ts: Date.now() },
    });
    const payload = {
      categories: Array.isArray(data?.categories) ? data.categories : [],
      services: Array.isArray(data?.services) ? data.services : [],
    };
    catalogCacheRef.current = payload;
    return payload;
  }, []);

  // Hydrate catalog consultation metadata once category cards load so the reused
  // customer SubServiceRow displays real consultation images, duration & feeCovers.
  useEffect(() => {
    if (!user?.token || cards.length === 0 || catalogServices.length > 0) return;
    let active = true;
    ensureOnboardingCatalog()
      .then((catalog) => {
        if (!active) return;
        setCatalogCategories(catalog.categories);
        setCatalogServices(catalog.services);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.token, cards.length, catalogServices.length, ensureOnboardingCatalog]);

  const toggleExpandCard = (slug) => {
    setExpandedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  // Verified professions selectable inside ConsultationEditorModal:
  // ONLY verified professions that do NOT already have a consultation (plus the edited row's own profession).
  const modalEligibleProfessions = useMemo(() => {
    const currentId = editingConsultation?.professionId
      ? String(editingConsultation.professionId)
      : '';
    return consultEligibleProfs.filter((p) => !p.hasConsultation || String(p._id) === currentId);
  }, [consultEligibleProfs, editingConsultation]);

  const modalCategoryOptions = useMemo(() => {
    const profId = String(consultDraft.professionId || '').trim();
    if (!profId) return [];
    const matched = consultEligibleProfs.find((p) => String(p._id) === profId);
    return Array.isArray(matched?.eligibleCategories) ? matched.eligibleCategories : [];
  }, [consultEligibleProfs, consultDraft.professionId]);

  const availableSlotCount = useMemo(
    () => consultEligibleProfs.filter((p) => !p.hasConsultation).length,
    [consultEligibleProfs]
  );

  const canAddConsultation = consultLimit > 0 && availableSlotCount > 0;
  const addConsultBlockedReason =
    consultLimit === 0
      ? 'Get at least one profession verified by admin to add consultations.'
      : availableSlotCount === 0
        ? `All ${consultLimit} verified ${consultLimit === 1 ? 'profession already has' : 'professions already have'} a consultation.`
        : '';

  const openConsultModal = useCallback(
    async (existingConsult = null) => {
      setEditingConsultation(existingConsult);
      setConsultProfError('');
      setConsultCatError('');
      setConsultFeeError('');
      setConsultSubmitError('');
      const preselectedProf = existingConsult?.professionId
        ? String(existingConsult.professionId)
        : availableSlotCount === 1
          ? String(consultEligibleProfs.find((p) => !p.hasConsultation)?._id || '')
          : '';
      setConsultDraft({
        professionId: preselectedProf,
        categoryId: existingConsult?.categoryId ? String(existingConsult.categoryId) : '',
        feeInr:
          existingConsult && existingConsult.feeInPaise !== undefined
            ? String(Math.round(Number(existingConsult.feeInPaise) / 100))
            : '99',
        description: existingConsult?.description || 'On-site inspection & estimate',
        enabled: existingConsult ? existingConsult.enabled !== false : true,
      });
      setConsultModalOpen(true);
      if (catalogServices.length === 0) {
        try {
          const catalog = await ensureOnboardingCatalog();
          setCatalogCategories(catalog.categories);
          setCatalogServices(catalog.services);
        } catch {
          // Leave modal open; user can still submit or retry
        }
      }
    },
    [availableSlotCount, consultEligibleProfs, catalogServices.length, ensureOnboardingCatalog]
  );

  const handleSaveStandaloneConsult = async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (savingConsult) return;

    const selectedProfId = String(consultDraft.professionId || '').trim();
    const eligibleById = new Map(modalEligibleProfessions.map((p) => [String(p._id), p]));

    if (modalEligibleProfessions.length === 0) {
      setConsultProfError(
        'No eligible verified professions without a consultation are available.'
      );
      return;
    }
    if (!selectedProfId || !eligibleById.has(selectedProfId)) {
      setConsultProfError('Select an eligible verified profession for this consultation.');
      return;
    }

    const catOptions = Array.isArray(eligibleById.get(selectedProfId)?.eligibleCategories)
      ? eligibleById.get(selectedProfId).eligibleCategories
      : [];
    const chosenCatId =
      catOptions.length === 1
        ? String(catOptions[0]._id)
        : String(consultDraft.categoryId || '').trim();
    if (catOptions.length > 1 && !chosenCatId) {
      setConsultCatError('Select a category for this consultation.');
      return;
    }

    const rawFee = consultDraft.feeInr === '' ? 0 : Number(consultDraft.feeInr);
    if (!Number.isFinite(rawFee) || rawFee < 0 || rawFee > 50000) {
      setConsultFeeError('Consultation fee must be between ₹0 and ₹50,000.');
      return;
    }

    const feeInPaise = Math.round(rawFee * 100);
    const description = String(consultDraft.description || '').trim();
    const payload = {
      professionId: selectedProfId,
      ...(chosenCatId ? { categoryId: chosenCatId } : {}),
      feeInPaise,
      description,
      enabled: consultDraft.enabled !== false,
    };

    setSavingConsult(true);
    setConsultSubmitError('');
    try {
      const { data } = editingConsultation?._id
        ? await api.put(
            `/api/provider/consultations/${encodeURIComponent(editingConsultation._id)}`,
            payload
          )
        : await api.post('/api/provider/consultations', payload);
      applyConsultOverview(data);
      toast.success(
        editingConsultation?._id ? 'Consultation updated.' : 'Consultation added.'
      );
      setConsultModalOpen(false);
      setEditingConsultation(null);
      if (onSubmitted) onSubmitted();
    } catch (err) {
      const fieldErrs = err?.response?.data?.errors || {};
      if (fieldErrs.professionId) setConsultProfError(fieldErrs.professionId);
      if (fieldErrs.categoryId) setConsultCatError(fieldErrs.categoryId);
      if (fieldErrs.feeInr) setConsultFeeError(fieldErrs.feeInr);
      const msg =
        err?.response?.data?.message || 'Could not save consultation. Please try again.';
      setConsultSubmitError(msg);
      toast.error(msg);
    } finally {
      setSavingConsult(false);
    }
  };

  // Build SubServiceRow-compatible objects reusing exact customer Consultation Card design
  const consultationCardItems = useMemo(() => {
    return consultations.map((item) => {
      const meta = resolveCategoryConsultMeta({
        categoryId: item.categoryId,
        categorySlug: item.categorySlug,
        categoryName: item.categoryName,
        services: catalogServices,
        candidateProfessions: Array.isArray(approvedProfessions) ? approvedProfessions : [],
      });
      const catSrv = meta.consultService;
      const feeInr = Math.round(Number(item.feeInPaise || 0)) / 100;
      const title = item.professionName
        ? `${item.professionName} Consultation`
        : catSrv?.title || `${item.categoryName || 'Service'} Consultation`;
      const serviceGroup = {
        serviceGroupId: String(catSrv?._id || `consult-${item._id}`),
        title: 'Book a consultation',
        isConsultation: true,
        consultationFeeCovers: catSrv?.consultationFeeCovers || '',
      };
      const subService = {
        subServiceId: 'base',
        title,
        price: feeInr,
        currency: 'INR',
        duration: catSrv?.duration || '',
        description:
          item.description || catSrv?.description || 'On-site inspection & estimate',
        isConsultation: true,
        consultationFeeCovers: catSrv?.consultationFeeCovers || '',
        image: catSrv?.image || '',
        images: Array.isArray(catSrv?.images) ? catSrv.images : [],
        secondaryImage: catSrv?.secondaryImage || '',
        rating: catSrv?.rating ?? 0,
        numReviews: catSrv?.numReviews ?? 0,
        hasVariants: false,
        isAvailable: item.isEligible !== false,
      };
      return { item, serviceGroup, subService };
    });
  }, [consultations, catalogServices, approvedProfessions]);

  const openAddForm = useCallback(async () => {
    setEditingSlug('');
    setConfirmRemoveSlug('');
    setSubmitError('');
    setSelectedOfferings([]);
    setCategoryConsultations([]);
    categoryConsultationsRef.current = [];
    selectedOfferingsRef.current = [];
    setFormOpen(true);
    setFormLoading(true);
    try {
      const catalog = await ensureOnboardingCatalog({ forceFresh: true });
      setCatalogCategories(catalog.categories);
      setCatalogServices(catalog.services);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not load published catalog.');
      setFormOpen(false);
    } finally {
      setFormLoading(false);
    }
  }, [ensureOnboardingCatalog]);

  const openEditForm = useCallback(async (card) => {
    setEditingSlug(card.categorySlug);
    setConfirmRemoveSlug('');
    setFormOpen(true);
    setFormLoading(true);
    try {
      const [catalog, offeringsRes] = await Promise.all([
        ensureOnboardingCatalog({ forceFresh: true }),
        api.get('/api/provider/offerings').catch(() => ({ data: { offerings: [] } })),
      ]);
      const existingOfferings = Array.isArray(offeringsRes.data?.offerings)
        ? offeringsRes.data.offerings
        : [];
      setCatalogCategories(catalog.categories);
      setCatalogServices(catalog.services);
      setSelectedOfferings(
        hydrateOfferingsFromCard(
          card,
          catalog.services,
          catalog.categories,
          existingOfferings,
          serviceLocations
        )
      );

      const normalizeConsultList = (list = []) =>
        list
          .filter((c) => c && c.enabled !== false)
          .map((c) => ({
            ...c,
            categoryId: c.categoryId ? String(c.categoryId._id || c.categoryId) : '',
            categorySlug: String(c.categorySlug || card.categorySlug || '').toLowerCase(),
            professionId: c.professionId ? String(c.professionId._id || c.professionId) : '',
            professionName: String(c.professionName || '').trim(),
            enabled: true,
          }));
      const cardConsults = Array.isArray(card.categoryConsultations)
        ? normalizeConsultList(card.categoryConsultations)
        : [];
      const fallbackConsults = Array.isArray(user?.providerDetails?.categoryConsultations)
        ? normalizeConsultList(
            user.providerDetails.categoryConsultations.filter(
              (c) =>
                c &&
                c.enabled !== false &&
                String(c.categorySlug || '').toLowerCase() ===
                  String(card.categorySlug || '').toLowerCase()
            )
          )
        : [];
      const nextConsults = cardConsults.length > 0 ? cardConsults : fallbackConsults;
      setSubmitError('');
      setCategoryConsultations(nextConsults);
      categoryConsultationsRef.current = nextConsults;
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not load category services.');
      setFormOpen(false);
    } finally {
      setFormLoading(false);
    }
  }, [ensureOnboardingCatalog, serviceLocations, user?.providerDetails?.categoryConsultations]);

  useEffect(() => {
    if (loading || !highlightTarget?.serviceId) return;
    const hKey = `${highlightTarget.categorySlug || ''}::${highlightTarget.serviceId}::${highlightTarget.subServiceId || ''}::${highlightTarget.variantId || ''}`;
    if (handledHighlightRef.current === hKey) return;
    handledHighlightRef.current = hKey;

    const targetSlug = String(highlightTarget.categorySlug || '').toLowerCase();
    const matchedCard = targetSlug
      ? cards.find((c) => String(c.categorySlug || '').toLowerCase() === targetSlug)
      : cards[0];
    if (matchedCard) {
      openEditForm(matchedCard);
    } else {
      openAddForm();
    }
  }, [loading, highlightTarget, cards, openEditForm, openAddForm]);

  const handleSubmitCategory = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setSubmitError('');

    const latestOfferings = Array.isArray(selectedOfferingsRef.current)
      ? selectedOfferingsRef.current
      : selectedOfferings;
    const latestConsultations = Array.isArray(categoryConsultationsRef.current)
      ? categoryConsultationsRef.current
      : categoryConsultations;

    const targetSlug =
      latestOfferings[0]?.categorySlug ||
      latestConsultations.find((c) => c?.enabled !== false)?.categorySlug ||
      editingSlug;

    if (!targetSlug) {
      const msg = 'Choose a service category first.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    const activeConsults = latestConsultations.filter((c) => c?.enabled !== false);
    if (latestOfferings.length === 0 && activeConsults.length === 0) {
      const msg = 'Add at least one service or variant before submitting.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    const missingConsultProf = activeConsults.some(
      (c) => !String(c?.professionId?._id || c?.professionId || '').trim()
    );
    if (missingConsultProf && activeConsults.length > 0 && latestOfferings.length === 0) {
      const msg = 'Select an eligible verified profession for your consultation first.';
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    const selectedOptions = latestOfferings.map((o) => ({
      serviceId: o.serviceGroupId,
      subServiceId: o.subServiceId || '',
      variantId: o.variantId || 'base',
      variantName: o.variantTitle || o.subServiceTitle || o.serviceGroupTitle || '',
    }));

    setSubmitting(true);
    try {
      const { data } = await api.post('/api/users/provider/category-requests', {
        categorySlug: targetSlug,
        selectedOptions,
        categoryConsultations: activeConsults
          .filter((c) => Boolean(String(c?.professionId?._id || c?.professionId || '').trim()))
          .map((c) => ({
            categoryId: c.categoryId ? String(c.categoryId._id || c.categoryId) : '',
            categorySlug: c.categorySlug || targetSlug,
            categoryName: c.categoryName || '',
            professionId: String(c.professionId?._id || c.professionId || '').trim(),
            professionName: c.professionName || '',
            enabled: true,
            feeInPaise: Number(c.feeInPaise || 0),
            description: c.description || '',
          })),
      });
      if (data?.providerDetails && user) {
        updateUserInfo({ ...user, providerDetails: data.providerDetails });
      }
      toast.success(data?.message || 'Category sent to admin for approval.');
      setSubmitError('');
      setFormOpen(false);
      await loadCardsOnly();
      if (onSubmitted) {
        onSubmitted();
      }
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not submit category request.';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteCard = async (card) => {
    setBusySlug(card.categorySlug);
    try {
      const { data } = await api.delete(
        `/api/users/provider/category-requests/${encodeURIComponent(card.categorySlug)}`
      );
      if (data?.providerDetails && user) {
        updateUserInfo({ ...user, providerDetails: data.providerDetails });
      }
      setCards((prev) => prev.filter((c) => c.categorySlug !== card.categorySlug));
      setConfirmRemoveSlug('');
      toast.success(`Removed ${card.categoryName}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not remove category.');
    } finally {
      setBusySlug('');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: compact ? '28px 16px' : '48px 24px', textAlign: 'center' }}>
        <Loader2 size={22} className="spin" style={{ color: 'var(--color-accent, #0f0f0f)' }} aria-hidden="true" />
        <p className="dash-section-desc" style={{ marginTop: 8 }}>Loading your categories…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: compact ? 4 : 24 }}>
        <ErrorState title="Unable to load categories" message={error} onRetry={loadData} />
      </div>
    );
  }

  if (formOpen) {
    const usedSlugs = new Set(cards.map((c) => String(c.categorySlug || '').toLowerCase()));
    const visibleCategories = editingSlug
      ? catalogCategories.filter(
          (c) =>
            String(c.slug || normSlug(c.title || c.name)).toLowerCase() ===
            String(editingSlug).toLowerCase()
        )
      : catalogCategories.filter(
          (c) => !usedSlugs.has(String(c.slug || normSlug(c.title || c.name)).toLowerCase())
        );

    const activeCategory =
      catalogCategories.find(
        (c) =>
          String(c.slug || normSlug(c.title || c.name)).toLowerCase() ===
          String(
            editingSlug ||
              selectedOfferings[0]?.categorySlug ||
              categoryConsultations[0]?.categorySlug ||
              ''
          ).toLowerCase()
      ) || null;
    const activeConsultCount = categoryConsultations.filter((c) => c?.enabled !== false).length;
    const totalCount = selectedOfferings.length + activeConsultCount;

    return (
      <form
        onSubmit={handleSubmitCategory}
        className={`psp-scope${compact || embedded ? ' psp-scope--compact' : ''} dash-stack`}
        style={{ paddingBottom: embedded ? 12 : 32 }}
      >
        <header className="dash-page-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Button
              variant="icon"
              aria-label="Back to category cards"
              onClick={() => setFormOpen(false)}
              icon={<ArrowLeft size={20} aria-hidden="true" />}
            />
            <div style={{ minWidth: 0 }}>
              {!embedded && <p className="dash-eyebrow">Service Categories</p>}
              <h2 className="dash-title" style={{ fontSize: embedded ? 17 : 'var(--text-xl)' }}>
                {editingSlug
                  ? `Update ${activeCategory?.title || activeCategory?.name || 'category'}`
                  : 'Add a service category'}
              </h2>
              <p className="dash-subtitle">
                Pick one category and its services/variants. Admin verifies changes before publishing.
              </p>
            </div>
          </div>
        </header>

        {formLoading ? (
          <div style={{ padding: '32px 16px', textAlign: 'center' }}>
            <Loader2 size={20} className="spin" style={{ color: 'var(--color-accent, #0f0f0f)' }} aria-hidden="true" />
            <p className="dash-section-desc" style={{ marginTop: 8 }}>Loading published services…</p>
          </div>
        ) : (
          <StepServicesPricing
            showProfessionSelector={false}
              allowMultipleCategories={false}
            allowRemoveCategory={!editingSlug}
            showConsultation={false}
            professions={[]}
            approvedProfessions={approvedProfessions}
            requireConsultationProfession
            categories={visibleCategories}
            services={catalogServices}
            serviceLocations={serviceLocations}
            selectedOfferings={selectedOfferings}
            setSelectedOfferings={(updater) => {
              setSubmitError('');
              setSelectedOfferings((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                selectedOfferingsRef.current = next;
                return next;
              });
            }}
            categoryConsultations={categoryConsultations}
            setCategoryConsultations={(updater) => {
              setSubmitError('');
              setCategoryConsultations((prev) => {
                const next = typeof updater === 'function' ? updater(prev) : updater;
                categoryConsultationsRef.current = next;
                return next;
              });
            }}
            initialSelectedCategorySlug={highlightTarget?.categorySlug || ''}
            highlightTarget={highlightTarget}
          />
        )}

        {submitError && (
          <div className="dash-revision-note" role="alert" style={{ marginTop: 4 }}>
            {submitError}
          </div>
        )}

        <div className="psp-form-footer">
          <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            loading={submitting}
            disabled={formLoading || totalCount === 0}
          >
            {embedded
              ? `Submit for approval (${totalCount})`
              : `Submit & open profile (${totalCount})`}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={`psp-scope${compact || embedded ? ' psp-scope--compact' : ''} dash-stack`}
      style={{ paddingBottom: embedded ? 16 : 32, gap: 20 }}
    >
      {/* Categories Section */}
      <section className="dash-stack" style={{ gap: 12 }} aria-label="Categories">
        <div className="psp-section-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {onBack && (
              <Button
                type="button"
                variant="icon"
                aria-label="Back to overview"
                onClick={onBack}
                icon={<ArrowLeft size={20} aria-hidden="true" />}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <h3 className="psp-section-heading">Categories</h3>
              <p className="psp-section-sub">
                Each category is verified by admin before appearing publicly.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            title="Add a service category"
            icon={<Plus size={15} aria-hidden="true" />}
            onClick={openAddForm}
          >
            Add Category
          </Button>
        </div>

        {cards.length === 0 ? (
          <EmptyState
            title="No categories added yet"
            description="Tap Add Category to pick a category, its services, and variants."
            action={
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={<Plus size={15} />}
                onClick={openAddForm}
              >
                Add Category
              </Button>
            }
          />
        ) : (
          <div className="dash-grid-2">
            {cards.map((card) => {
              const statusTone =
                card.status === 'approved'
                  ? 'approved'
                  : card.status === 'rejected'
                  ? 'rejected'
                  : 'pending';
              const statusLabel =
                card.status === 'approved'
                  ? 'Verified'
                  : card.status === 'rejected'
                  ? 'Rejected'
                  : 'Pending Review';
              const isConfirming = confirmRemoveSlug === card.categorySlug;
              const isExpanded = expandedSlugs.has(card.categorySlug);
              const totalOpts = Array.isArray(card.selectedOptions) ? card.selectedOptions.length : 0;
              const visibleOpts = isExpanded
                ? card.selectedOptions
                : (card.selectedOptions || []).slice(0, 6);
              const hiddenCount = Math.max(0, totalOpts - 6);

              return (
                <article key={card.categorySlug} className="dash-section dash-section--bordered">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        minWidth: 0,
                        flex: '1 1 auto',
                      }}
                    >
                      {card.categoryImage ? (
                        <img
                          src={card.categoryImage}
                          alt=""
                          width="44"
                          height="44"
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 10,
                            objectFit: 'contain',
                            background: '#f7f7f7',
                            padding: 4,
                            border: '1px solid #e5e7eb',
                            flexShrink: 0,
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 10,
                            background: '#f4f4f5',
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <h4 className="dash-section-title">{card.categoryName}</h4>
                        <p className="dash-section-desc">
                          {totalOpts} {totalOpts === 1 ? 'service' : 'services'} selected
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={statusTone} label={statusLabel} />
                  </div>

                  {totalOpts > 0 && (
                    <div className="pm-pill-row">
                      {visibleOpts.map((opt, idx) => (
                        <span key={`${opt.variantId}-${idx}`} className="pm-pill">
                          {opt.variantName}
                        </span>
                      ))}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          className="psp-chip-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpandCard(card.categorySlug)}
                        >
                          {isExpanded ? 'Show less' : `+${hiddenCount} more`}
                        </button>
                      )}
                    </div>
                  )}

                  {card.status === 'rejected' && card.rejectionReason && (
                    <div className="dash-revision-note">{card.rejectionReason}</div>
                  )}

                  {isConfirming ? (
                    <div className="psp-confirm-bar" role="alert">
                      <span>Remove “{card.categoryName}”?</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmRemoveSlug('')}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          loading={busySlug === card.categorySlug}
                          onClick={() => handleConfirmDeleteCard(card)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        gap: 8,
                        paddingTop: 10,
                        borderTop: '1px solid #f0f0f2',
                        marginTop: 'auto',
                      }}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        icon={<Pencil size={13} />}
                        onClick={() => openEditForm(card)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        loading={busySlug === card.categorySlug}
                        icon={<Trash2 size={13} />}
                        onClick={() => setConfirmRemoveSlug(card.categorySlug)}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Dedicated Consultation Section — one per admin-verified profession, reusing SubServiceRow */}
      <section className="dash-stack" style={{ gap: 12 }} aria-label="Consultations">
        <div className="psp-section-head">
          <div style={{ minWidth: 0 }}>
            <h3 className="psp-section-heading">Consultations</h3>
            <p className="psp-section-sub">
              {consultLimit > 0
                ? `${consultCount} of ${consultLimit} consultations added (1 per verified profession).`
                : 'Add one consultation per admin-verified profession.'}
            </p>
            {addConsultBlockedReason && (
              <p
                className="psp-section-sub"
                style={{ marginTop: 2, color: '#666970' }}
                role="status"
              >
                {addConsultBlockedReason}
              </p>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canAddConsultation || consultLoading}
            title={addConsultBlockedReason || 'Add a consultation for a verified profession'}
            icon={<Plus size={14} aria-hidden="true" />}
            onClick={() => openConsultModal(null)}
          >
            Add Consultation
          </Button>
        </div>

        {consultLoadError && (
          <div className="dash-revision-note" role="alert">
            {consultLoadError}
          </div>
        )}

        {consultationCardItems.length > 0 ? (
          <div className="dash-grid-2">
            {consultationCardItems.map(({ item, serviceGroup, subService }) => (
              <div key={item._id} className="psp-consult-card-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="psp-consult-meta" style={{ flexWrap: 'wrap' }}>
                  <StatusBadge
                    status={
                      item.needsProfessionMapping
                        ? 'pending'
                        : item.isEligible
                          ? 'approved'
                          : 'rejected'
                    }
                    label={
                      item.needsProfessionMapping
                        ? 'Needs profession mapping'
                        : item.professionName || 'Role mapped'
                    }
                  />
                  {!item.enabled && <span>Paused</span>}
                  {item.enabled && !item.isEligible && item.unavailableMessage && (
                    <span style={{ color: '#b42318' }}>{item.unavailableMessage}</span>
                  )}
                </div>
                <SubServiceRow
                  serviceGroup={serviceGroup}
                  subService={subService}
                  hideAddButton
                  actionSlot={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      icon={<Pencil size={13} aria-hidden="true" />}
                      onClick={(e) => {
                        e.stopPropagation();
                        openConsultModal(item);
                      }}
                    >
                      Edit
                    </Button>
                  }
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="dash-section dash-section--bordered" style={{ padding: '16px 14px' }}>
            <p className="dash-section-desc" style={{ margin: 0 }}>
              {consultLimit > 0
                ? 'No consultations added yet. Click Add Consultation to configure a visit fee for each verified profession.'
                : 'Once admin verifies at least one profession on your account, you can add a consultation for it here.'}
            </p>
          </div>
        )}
      </section>

      {/* Independent Consultation Editor Modal (portaled outside any form) */}
      <ConsultationEditorModal
        open={consultModalOpen}
        isEdit={Boolean(editingConsultation?._id)}
        eligibleProfessions={modalEligibleProfessions}
        categoryOptions={modalCategoryOptions}
        draft={consultDraft}
        setDraft={setConsultDraft}
        professionError={consultProfError}
        categoryError={consultCatError}
        feeError={consultFeeError}
        submitError={consultSubmitError}
        saving={savingConsult}
        onClearProfessionError={() => {
          setConsultProfError('');
          setConsultCatError('');
          setConsultSubmitError('');
        }}
        onClearCategoryError={() => {
          setConsultCatError('');
          setConsultSubmitError('');
        }}
        onClearFeeError={() => {
          setConsultFeeError('');
          setConsultSubmitError('');
        }}
        onClose={() => {
          setConsultModalOpen(false);
          setEditingConsultation(null);
        }}
        onSave={handleSaveStandaloneConsult}
      />
    </div>
  );
};

export default ProviderCatalogSelector;
