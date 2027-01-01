import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { confirmAction, showToast } from '../components/DialogProvider';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  FolderKanban,
  Layers,
} from 'lucide-react';
import api from '../utils/api';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Avatar from '../components/Avatar';
import StatusBadge from '../components/StatusBadge';
import { CategoryEditorPage, ServiceEditorPage } from '../components/catalog/CatalogEditors';
import ServiceDetailsEditor from '../components/catalog/ServiceDetailsEditor';
import { CatalogImageSlotPair } from '../components/catalog/CatalogMediaField';
import { LoadingState, EmptyState, ErrorBanner, NoticeBanner } from '../components/Feedback';
import {
  clearFieldError,
  extractApiFieldErrors,
  formatAdminApiError,
  focusFirstInvalidField,
} from '../components/FormField';
import { validateAdminImageUrl } from '../utils/mediaUrl';

const toSlug = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const emptyCategoryForm = () => ({
  _id: null,
  name: '',
  slug: '',
  description: '',
  image: '',
  secondaryImage: '',
  displayOrder: 0,
  isActive: true,
});

const emptyServiceForm = (defaultCategoryId = '') => ({
  _id: null,
  categoryId: defaultCategoryId,
  title: '',
  description: '',
  image: '',
  secondaryImage: '',
  price: '',
  priceType: 'fixed',
  unit: 'service',
  duration: '',
  displayOrder: 0,
  isActive: true,
  isConsultation: false,
  consultationFeeCovers: '',
  eligibleProfessionIds: [],
  requiredSkillKeys: [],
  subServices: [],
});

const CAT_FIELD_IDS = {
  name: 'cat-name',
  slug: 'cat-slug',
  displayOrder: 'cat-order',
  image: 'cat-img-primary',
  secondaryImage: 'cat-img-secondary',
};

const SRV_FIELD_IDS = {
  categoryId: 'srv-category',
  title: 'srv-title',
  description: 'srv-desc',
  price: 'srv-price',
  priceType: 'srv-price-type',
  displayOrder: 'srv-order',
  image: 'srv-img-primary',
  secondaryImage: 'srv-img-secondary',
  images: 'srv-img-primary',
  eligibleProfessionIds: 'srv-consult-professions',
};

const resolveServiceFieldId = (key = '') => {
  if (SRV_FIELD_IDS[key]) return SRV_FIELD_IDS[key];
  const subVar = /^subServices\.(\d+)\.variants\.(\d+)\.(.+)$/.exec(key);
  if (subVar) {
    const [, sIdx, vIdx, prop] = subVar;
    if (prop === 'image') return `sub-${sIdx}-var-${vIdx}-img-primary`;
    if (prop === 'secondaryImage') return `sub-${sIdx}-var-${vIdx}-img-secondary`;
    return `sub-${sIdx}-var-${vIdx}-${prop}`;
  }
  const sub = /^subServices\.(\d+)\.(.+)$/.exec(key);
  if (sub) {
    const [, sIdx, prop] = sub;
    if (prop === 'image') return `sub-${sIdx}-img-primary`;
    if (prop === 'secondaryImage') return `sub-${sIdx}-img-secondary`;
    return `sub-${sIdx}-${prop}`;
  }
  return key;
};

const buildServiceFieldIdMap = (errors = {}) => {
  const map = { ...SRV_FIELD_IDS };
  for (const key of Object.keys(errors || {})) {
    map[key] = resolveServiceFieldId(key);
  }
  return map;
};

const uploadImageFile = async (file, { onProgress } = {}) => {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post('/api/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (evt) => {
      if (!onProgress) return;
      if (evt && evt.total && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      } else {
        onProgress(null);
      }
    },
  });
  return data?.url || '';
};

const formatInr = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

const CatalogManager = () => {
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState('categories');

  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [professions, setProfessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  // Filters
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryStatus, setCategoryStatus] = useState('all');
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceCategoryFilter, setServiceCategoryFilter] = useState('all');
  const [serviceStatus, setServiceStatus] = useState('all');

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState(emptyCategoryForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [catSaving, setCatSaving] = useState(false);
  const [catFormError, setCatFormError] = useState('');
  const [catFieldErrors, setCatFieldErrors] = useState({});

  // Service modal state
  const [srvModalOpen, setSrvModalOpen] = useState(false);
  const [srvForm, setSrvForm] = useState(emptyServiceForm);
  const [detailsTarget, setDetailsTarget] = useState(null);
  const [srvSaving, setSrvSaving] = useState(false);
  const [srvFormError, setSrvFormError] = useState('');
  const [srvFieldErrors, setSrvFieldErrors] = useState({});

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [catRes, srvRes, profRes] = await Promise.all([
        api.get('/api/admin/catalog/categories'),
        api.get('/api/admin/catalog/services'),
        api.get('/api/admin/professions').catch((profErr) => {
          setActionError(
            formatAdminApiError(
              profErr,
              'Could not load provider professions. Mapping dropdowns may be incomplete.'
            )
          );
          return { data: { professions: [] } };
        }),
      ]);
      setCategories(Array.isArray(catRes.data?.categories) ? catRes.data.categories : []);
      setServices(Array.isArray(srvRes.data?.services) ? srvRes.data.services : []);
      setProfessions(Array.isArray(profRes.data?.professions) ? profRes.data.professions : []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load catalog data.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) loadCatalog();
  }, [user, loadCatalog]);

  const showNotice = (message) => {
    setActionError('');
    setNotice(message);
  };

  // Filtered lists
  const filteredCategories = useMemo(() => {
    let list = categories;
    if (categoryStatus === 'active') list = list.filter((c) => c.isActive !== false);
    if (categoryStatus === 'disabled') list = list.filter((c) => c.isActive === false);
    if (categorySearch.trim()) {
      const q = categorySearch.toLowerCase();
      list = list.filter(
        (c) =>
          c.name?.toLowerCase().includes(q) ||
          c.slug?.toLowerCase().includes(q) ||
          c.description?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [categories, categoryStatus, categorySearch]);

  const filteredServices = useMemo(() => {
    let list = services;
    if (serviceCategoryFilter !== 'all') {
      list = list.filter(
        (s) => String(s.categoryId?._id || s.categoryId || '') === serviceCategoryFilter
      );
    }
    if (serviceStatus === 'active') list = list.filter((s) => s.isActive && s.isApproved);
    if (serviceStatus === 'inactive') list = list.filter((s) => !s.isActive || !s.isApproved);
    if (serviceSearch.trim()) {
      const q = serviceSearch.toLowerCase();
      list = list.filter(
        (s) =>
          s.title?.toLowerCase().includes(q) ||
          s.category?.toLowerCase().includes(q) ||
          s.description?.toLowerCase().includes(q) ||
          s.variants?.some((v) => v.name?.toLowerCase().includes(q))
      );
    }
    return list;
  }, [services, serviceCategoryFilter, serviceStatus, serviceSearch]);

  const activeCategoryCount = categories.filter((c) => c.isActive !== false).length;
  const inactiveServiceCount = services.filter((s) => !s.isActive || !s.isApproved).length;
  const canReorderCategories = categoryStatus === 'all' && !categorySearch.trim();
  const canReorderServices = serviceStatus === 'all' && !serviceSearch.trim();

  const scrollTopSmooth = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Category handlers
  const openCreateCategory = () => {
    setCatForm({ ...emptyCategoryForm(), displayOrder: categories.length });
    setSlugTouched(false);
    setCatFormError('');
    setCatFieldErrors({});
    setCatModalOpen(true);
    scrollTopSmooth();
  };

  const openEditCategory = (cat) => {
    setCatForm({
      _id: cat._id,
      name: cat.name || '',
      slug: cat.slug || '',
      description: cat.description || '',
      image: cat.image || '',
      secondaryImage: cat.secondaryImage || '',
      displayOrder: cat.displayOrder ?? 0,
      isActive: cat.isActive !== false,
    });
    setSlugTouched(true);
    setCatFormError('');
    setCatFieldErrors({});
    setCatModalOpen(true);
    scrollTopSmooth();
  };

  const handleSaveCategory = async (event) => {
    event.preventDefault();
    if (catSaving) return;
    const cleanName = catForm.name.trim();
    const cleanSlug = (catForm.slug || toSlug(catForm.name)).trim();
    const primaryImg = catForm.image.trim();
    const secondaryImg = catForm.secondaryImage.trim();
    const nextErrors = {};
    if (cleanName.length < 2) nextErrors.name = 'Category name must be at least 2 characters.';
    if (!cleanSlug || cleanSlug.length < 2) nextErrors.slug = 'Enter a valid unique slug.';
    if (catForm.displayOrder !== '' && !Number.isFinite(Number(catForm.displayOrder))) {
      nextErrors.displayOrder = 'Display order must be a valid number.';
    }
    if (primaryImg) {
      const check = validateAdminImageUrl(primaryImg);
      if (!check.valid) nextErrors.image = check.error;
    }
    if (secondaryImg) {
      const check = validateAdminImageUrl(secondaryImg);
      if (!check.valid) nextErrors.secondaryImage = check.error;
    }
    if (Object.keys(nextErrors).length > 0) {
      setCatFieldErrors(nextErrors);
      setCatFormError('');
      focusFirstInvalidField(nextErrors, CAT_FIELD_IDS);
      return;
    }
    setCatFieldErrors({});
    setCatSaving(true);
    setCatFormError('');
    try {
      const payload = {
        name: cleanName,
        slug: cleanSlug,
        description: catForm.description.trim(),
        image: primaryImg,
        secondaryImage: secondaryImg,
        displayOrder: Number(catForm.displayOrder) || 0,
        isActive: Boolean(catForm.isActive),
      };
      if (catForm._id) {
        await api.put(`/api/admin/catalog/categories/${catForm._id}`, payload);
        showNotice(`Updated category "${payload.name}".`);
      } else {
        await api.post('/api/admin/catalog/categories', payload);
        showNotice(`Created category "${payload.name}".`);
      }
      setCatModalOpen(false);
      await loadCatalog();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not save category.',
        messageMatchers: [
          { field: 'slug', pattern: /slug/i },
          { field: 'name', pattern: /category name|name already|duplicate/i },
          { field: 'image', pattern: /primary image|image path|asset/i },
          { field: 'secondaryImage', pattern: /secondary/i },
        ],
        fieldLabels: {
          name: 'Category name',
          slug: 'Unique slug',
          displayOrder: 'Display order',
          image: 'Primary image',
          secondaryImage: 'Secondary cover image',
        },
      });
      setCatFieldErrors(mapped.fieldErrors);
      setCatFormError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, CAT_FIELD_IDS);
      }
    } finally {
      setCatSaving(false);
    }
  };

  const handleToggleCategory = async (cat) => {
    const nextActive = cat.isActive === false;
    setBusyKey(`cat_status_${cat._id}`);
    setActionError('');
    try {
      await api.put(`/api/admin/catalog/categories/${cat._id}/status`, { isActive: nextActive });
      showNotice(`${cat.name} ${nextActive ? 'enabled' : 'disabled'}.`);
      await loadCatalog();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not update category status.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteCategory = async (cat) => {
    await confirmAction({
      title: 'Delete category',
      message: 'Only empty categories with no linked services can be deleted.',
      targetLabel: cat.name,
      consequences: 'This permanently removes the category from the catalog.',
      tone: 'danger',
      confirmLabel: 'Delete category',
      onConfirm: async () => {
        setBusyKey(`cat_del_${cat._id}`);
        setActionError('');
        try {
          await api.delete(`/api/admin/catalog/categories/${cat._id}`);
          showNotice(`Deleted category "${cat.name}".`);
          showToast({ message: `Deleted category "${cat.name}".`, tone: 'success' });
          await loadCatalog();
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleMoveCategory = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const reordered = [...categories];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const items = reordered.map((cat, idx) => ({ id: cat._id, displayOrder: idx }));
    setBusyKey('cat_reorder');
    setActionError('');
    try {
      await api.put('/api/admin/catalog/categories/reorder', { items });
      setCategories(reordered.map((cat, idx) => ({ ...cat, displayOrder: idx })));
      showNotice('Category order saved.');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Failed to reorder categories.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  // Service handlers
  const getDefaultServiceCategoryId = () =>
    serviceCategoryFilter !== 'all'
      ? serviceCategoryFilter
      : categories[0]?._id || '';

  const selectedCategoryConsultation = useMemo(() => {
    if (serviceCategoryFilter === 'all') return null;
    return (
      services.find(
        (s) =>
          s.isConsultation &&
          String(s.categoryId?._id || s.categoryId || '') === String(serviceCategoryFilter)
      ) || null
    );
  }, [services, serviceCategoryFilter]);

  const openCreateService = () => {
    const defaultCat = getDefaultServiceCategoryId();
    setSrvForm({
      ...emptyServiceForm(defaultCat),
      isConsultation: false,
      displayOrder: services.length,
    });
    setSrvFormError('');
    setSrvFieldErrors({});
    setSrvModalOpen(true);
    scrollTopSmooth();
  };

  const openCreateConsultation = () => {
    if (selectedCategoryConsultation) {
      openEditService(selectedCategoryConsultation);
      return;
    }
    const defaultCat = getDefaultServiceCategoryId();
    setSrvForm({
      ...emptyServiceForm(defaultCat),
      isConsultation: true,
      unit: 'visit',
      priceType: 'fixed',
      displayOrder: services.length,
    });
    setSrvFormError('');
    setSrvFieldErrors({});
    setSrvModalOpen(true);
    scrollTopSmooth();
  };

  const openEditService = (srv) => {
    const catId = srv.categoryId?._id || srv.categoryId || '';
    setSrvForm({
      _id: srv._id,
      categoryId: String(catId),
      title: srv.title || '',
      description: srv.description || '',
      image: srv.images?.[0] || '',
      secondaryImage: srv.secondaryImage || srv.images?.[1] || '',
      price: srv.price !== undefined && srv.price !== null ? String(srv.price) : '',
      priceType: srv.priceType || 'fixed',
      unit: srv.unit || 'service',
      duration: srv.duration || '',
      displayOrder: srv.displayOrder ?? 0,
      isActive: srv.isActive !== false && srv.isApproved !== false,
      isConsultation: Boolean(srv.isConsultation),
      consultationFeeCovers: srv.consultationFeeCovers || '',
      eligibleProfessionIds: Array.isArray(srv.eligibleProfessionIds)
        ? srv.eligibleProfessionIds.map((p) => String(p?._id || p))
        : [],
      requiredSkillKeys: Array.isArray(srv.requiredSkillKeys) ? srv.requiredSkillKeys : [],
      subServices: Array.isArray(srv.subServices)
        ? srv.subServices.map((s) => ({
            _id: s._id,
            title: s.title || '',
            slug: s.slug || '',
            description: s.description || '',
            image: s.image || '',
            secondaryImage: s.secondaryImage || '',
            price: s.price !== undefined && s.price !== null ? String(s.price) : '',
            duration: s.duration || '',
            isActive: s.isActive !== false,
            isAvailable: s.isAvailable !== false,
            professionOverride: Boolean(s.professionOverride),
            eligibleProfessionIds: Array.isArray(s.eligibleProfessionIds)
              ? s.eligibleProfessionIds.map((p) => String(p?._id || p))
              : [],
            requiredSkillKeys: Array.isArray(s.requiredSkillKeys) ? s.requiredSkillKeys : [],
            variants: Array.isArray(s.variants)
              ? s.variants.map((v) => ({
                  _id: v._id,
                  title: v.title || v.name || '',
                  slug: v.slug || '',
                  description: v.description || '',
                  image: v.image || '',
                  secondaryImage: v.secondaryImage || '',
                  price: v.price !== undefined && v.price !== null ? String(v.price) : '',
                  duration: v.duration || '',
                  isActive: v.isActive !== false,
                  isAvailable: v.isAvailable !== false,
                  professionOverride: Boolean(v.professionOverride),
                  eligibleProfessionIds: Array.isArray(v.eligibleProfessionIds)
                    ? v.eligibleProfessionIds.map((p) => String(p?._id || p))
                    : [],
                  requiredSkillKeys: Array.isArray(v.requiredSkillKeys) ? v.requiredSkillKeys : [],
                }))
              : [],
          }))
        : [],
    });
    setSrvFormError('');
    setSrvFieldErrors({});
    setSrvModalOpen(true);
    scrollTopSmooth();
  };

  const addSubServiceRow = () => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: [
        ...(prev.subServices || []),
        { title: '', slug: '', description: '', image: '', secondaryImage: '', price: '', duration: '', isActive: true, isAvailable: true, variants: [] },
      ],
    }));
  };

  const updateSubServiceRow = (sIdx, field, value) => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: prev.subServices.map((s, idx) => (idx === sIdx ? { ...s, [field]: value } : s)),
    }));
  };

  const removeSubServiceRow = (sIdx) => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: prev.subServices.filter((_, idx) => idx !== sIdx),
    }));
  };

  const addNestedVariantRow = (sIdx) => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: prev.subServices.map((s, idx) =>
        idx === sIdx
          ? {
              ...s,
              variants: [
                ...(s.variants || []),
                { title: '', slug: '', description: '', image: '', secondaryImage: '', price: '', duration: '', isActive: true, isAvailable: true },
              ],
            }
          : s
      ),
    }));
  };

  const updateNestedVariantRow = (sIdx, vIdx, field, value) => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: prev.subServices.map((s, idx) =>
        idx === sIdx
          ? {
              ...s,
              variants: s.variants.map((v, j) => (j === vIdx ? { ...v, [field]: value } : v)),
            }
          : s
      ),
    }));
  };

  const removeNestedVariantRow = (sIdx, vIdx) => {
    setSrvForm((prev) => ({
      ...prev,
      subServices: prev.subServices.map((s, idx) =>
        idx === sIdx ? { ...s, variants: s.variants.filter((_, j) => j !== vIdx) } : s
      ),
    }));
  };

  const handleSaveService = async (event) => {
    event.preventDefault();
    if (srvSaving) return;
    const nextErrors = {};
    const primaryImg = srvForm.image.trim();
    const secondaryImg = srvForm.secondaryImage.trim();

    if (!srvForm.categoryId) nextErrors.categoryId = 'Select a parent category.';
    if (srvForm.title.trim().length < 2) nextErrors.title = 'Service name must be at least 2 characters.';
    if (!String(srvForm.description || '').trim()) {
      nextErrors.description = 'Service description is required.';
    }
    if (srvForm.displayOrder !== '' && !Number.isFinite(Number(srvForm.displayOrder))) {
      nextErrors.displayOrder = 'Display order must be a valid number.';
    }
    if (primaryImg) {
      const check = validateAdminImageUrl(primaryImg);
      if (!check.valid) nextErrors.image = check.error;
    }
    if (secondaryImg) {
      const check = validateAdminImageUrl(secondaryImg);
      if (!check.valid) nextErrors.secondaryImage = check.error;
    }

    const rawSubs = Array.isArray(srvForm.subServices) ? srvForm.subServices : [];
    const seenSubSlugs = new Set();
    let hasAnyPricedSubOrVariant = false;

    rawSubs.forEach((s, sIdx) => {
      const sTitle = String(s.title || '').trim();
      if (!sTitle) {
        nextErrors[`subServices.${sIdx}.title`] = `Sub-service #${sIdx + 1} requires a title.`;
      } else {
        const sSlug = s.slug?.trim() || toSlug(sTitle);
        if (seenSubSlugs.has(sSlug)) {
          nextErrors[`subServices.${sIdx}.title`] = `Duplicate sub-service "${sTitle}".`;
        }
        seenSubSlugs.add(sSlug);
      }
      if (s.price !== '' && s.price !== null && s.price !== undefined) {
        const num = Number(s.price);
        if (!Number.isFinite(num) || num < 0) {
          nextErrors[`subServices.${sIdx}.price`] = 'Price must be a non-negative number.';
        } else {
          hasAnyPricedSubOrVariant = true;
        }
      }
      const sImg = String(s.image || '').trim();
      const sSecImg = String(s.secondaryImage || '').trim();
      if (sImg && !validateAdminImageUrl(sImg).valid) {
        nextErrors[`subServices.${sIdx}.image`] = validateAdminImageUrl(sImg).error;
      }
      if (sSecImg && !validateAdminImageUrl(sSecImg).valid) {
        nextErrors[`subServices.${sIdx}.secondaryImage`] = validateAdminImageUrl(sSecImg).error;
      }

      const rawVars = Array.isArray(s.variants) ? s.variants : [];
      const seenVarSlugs = new Set();
      rawVars.forEach((v, vIdx) => {
        const vTitle = String(v.title || '').trim();
        if (!vTitle) {
          nextErrors[`subServices.${sIdx}.variants.${vIdx}.title`] = `Variant #${vIdx + 1} requires a title.`;
        } else {
          const vSlug = v.slug?.trim() || toSlug(vTitle);
          if (seenVarSlugs.has(vSlug)) {
            nextErrors[`subServices.${sIdx}.variants.${vIdx}.title`] = `Duplicate variant "${vTitle}".`;
          }
          seenVarSlugs.add(vSlug);
        }
        if (v.price !== '' && v.price !== null && v.price !== undefined) {
          const vn = Number(v.price);
          if (!Number.isFinite(vn) || vn < 0) {
            nextErrors[`subServices.${sIdx}.variants.${vIdx}.price`] = 'Price must be a non-negative number.';
          } else {
            hasAnyPricedSubOrVariant = true;
          }
        }
        const vImg = String(v.image || '').trim();
        const vSecImg = String(v.secondaryImage || '').trim();
        if (vImg && !validateAdminImageUrl(vImg).valid) {
          nextErrors[`subServices.${sIdx}.variants.${vIdx}.image`] = validateAdminImageUrl(vImg).error;
        }
        if (vSecImg && !validateAdminImageUrl(vSecImg).valid) {
          nextErrors[`subServices.${sIdx}.variants.${vIdx}.secondaryImage`] = validateAdminImageUrl(vSecImg).error;
        }
      });
    });

    if (srvForm.price === '' || srvForm.price === null || srvForm.price === undefined) {
      if (!hasAnyPricedSubOrVariant && !srvForm._id) {
        nextErrors.price = 'Price in INR is required (or add at least one priced sub-service/variant).';
      }
    } else if (!Number.isFinite(Number(srvForm.price)) || Number(srvForm.price) < 0) {
      nextErrors.price = 'Price must be a non-negative number.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setSrvFieldErrors(nextErrors);
      setSrvFormError('');
      window.setTimeout(() => focusFirstInvalidField(nextErrors, buildServiceFieldIdMap(nextErrors)), 30);
      return;
    }

    setSrvFieldErrors({});
    setSrvSaving(true);
    setSrvFormError('');

    const cleanedSubServices = rawSubs
      .filter((s) => s.title.trim() !== '')
      .map((s, idx) => ({
        ...(s._id ? { _id: s._id } : {}),
        title: s.title.trim(),
        slug: s.slug?.trim() || toSlug(s.title),
        description: String(s.description || '').trim(),
        image: String(s.image || '').trim(),
        secondaryImage: String(s.secondaryImage || '').trim(),
        price: s.price === '' ? null : Number(s.price),
        duration: String(s.duration || '').trim(),
        isActive: Boolean(s.isActive),
        isAvailable: Boolean(s.isActive) && (s.variants?.length > 0 || (s.price !== '' && Number.isFinite(Number(s.price)))),
        professionOverride: Boolean(s.professionOverride),
        eligibleProfessionIds: Boolean(s.professionOverride) ? (s.eligibleProfessionIds || []) : [],
        requiredSkillKeys: Boolean(s.professionOverride) ? (s.requiredSkillKeys || []) : [],
        displayOrder: idx,
        variants: (s.variants || [])
          .filter((v) => v.title.trim() !== '')
          .map((v, vIdx) => ({
            ...(v._id ? { _id: v._id } : {}),
            title: v.title.trim(),
            name: v.title.trim(),
            slug: v.slug?.trim() || toSlug(v.title),
            description: String(v.description || '').trim(),
            image: String(v.image || '').trim(),
            secondaryImage: String(v.secondaryImage || '').trim(),
            price: v.price === '' ? null : Number(v.price),
            duration: String(v.duration || '').trim(),
            isActive: Boolean(v.isActive),
            isAvailable: Boolean(v.isActive) && v.price !== '' && Number.isFinite(Number(v.price)),
            professionOverride: Boolean(v.professionOverride),
            eligibleProfessionIds: Boolean(v.professionOverride) ? (v.eligibleProfessionIds || []) : [],
            requiredSkillKeys: Boolean(v.professionOverride) ? (v.requiredSkillKeys || []) : [],
            displayOrder: vIdx,
          })),
      }));

    const payload = {
      categoryId: srvForm.categoryId,
      title: srvForm.title.trim(),
      description: srvForm.description.trim(),
      image: primaryImg,
      secondaryImage: secondaryImg,
      images: [primaryImg, secondaryImg].filter(Boolean),
      price: srvForm.price === '' ? undefined : Number(srvForm.price),
      priceType: srvForm.priceType,
      unit: srvForm.unit.trim() || 'service',
      duration: srvForm.duration.trim(),
      displayOrder: Number(srvForm.displayOrder) || 0,
      isActive: Boolean(srvForm.isActive),
      isConsultation: Boolean(srvForm.isConsultation),
      consultationFeeCovers: srvForm.isConsultation ? String(srvForm.consultationFeeCovers || '').trim() : '',
      eligibleProfessionIds: Array.isArray(srvForm.eligibleProfessionIds) ? srvForm.eligibleProfessionIds : [],
      requiredSkillKeys: Array.isArray(srvForm.requiredSkillKeys) ? srvForm.requiredSkillKeys : [],
      currency: 'INR',
      ...(cleanedSubServices.length > 0 || (srvForm.subServices || []).length > 0
        ? { subServices: cleanedSubServices }
        : {}),
    };

    try {
      if (srvForm._id) {
        await api.put(`/api/admin/catalog/services/${srvForm._id}`, payload);
        showNotice(`Updated service "${payload.title}".`);
      } else {
        await api.post('/api/admin/catalog/services', payload);
        showNotice(`Created service "${payload.title}".`);
      }
      setSrvModalOpen(false);
      await loadCatalog();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not save service.',
        messageMatchers: [
          { field: 'categoryId', pattern: /category/i },
          { field: 'description', pattern: /description/i },
          { field: 'price', pattern: /price/i },
          { field: 'title', pattern: /title|service name/i },
          { field: 'image', pattern: /primary image|invalid image|asset/i },
          { field: 'secondaryImage', pattern: /secondary/i },
          { field: 'eligibleProfessionIds', pattern: /profession|role/i },
          { field: 'subServices', pattern: /sub-service|variant/i },
        ],
        fieldLabels: {
          categoryId: 'Category',
          title: 'Service name',
          description: 'Description',
          price: 'Base price (INR)',
          priceType: 'Pricing type',
          displayOrder: 'Display order',
          image: 'Primary image',
          secondaryImage: 'Secondary cover image',
          images: 'Cover images',
          eligibleProfessionIds: 'Eligible professions',
          subServices: 'Sub-services',
        },
      });
      setSrvFieldErrors(mapped.fieldErrors);
      setSrvFormError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        window.setTimeout(
          () => focusFirstInvalidField(mapped.fieldErrors, buildServiceFieldIdMap(mapped.fieldErrors)),
          30
        );
      }
    } finally {
      setSrvSaving(false);
    }
  };

  const handleToggleService = async (srv) => {
    const nextActive = !(srv.isActive && srv.isApproved);
    setBusyKey(`srv_status_${srv._id}`);
    setActionError('');
    try {
      await api.put(`/api/admin/catalog/services/${srv._id}/status`, {
        isActive: nextActive,
        ...(nextActive ? { isApproved: true } : {}),
      });
      showNotice(`${srv.title} ${nextActive ? 'enabled' : 'disabled'}.`);
      await loadCatalog();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not update service status.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteService = async (srv) => {
    await confirmAction({
      title: 'Delete service',
      message: 'Services referenced by existing bookings cannot be deleted.',
      targetLabel: srv.title,
      consequences: 'This permanently removes the service and its sub-service/variant catalog entries.',
      tone: 'danger',
      confirmLabel: 'Delete service',
      onConfirm: async () => {
        setBusyKey(`srv_del_${srv._id}`);
        setActionError('');
        try {
          await api.delete(`/api/admin/catalog/services/${srv._id}`);
          showNotice(`Deleted service "${srv.title}".`);
          showToast({ message: `Deleted service "${srv.title}".`, tone: 'success' });
          await loadCatalog();
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  const handleMoveService = async (index, direction) => {
    const list = filteredServices;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const items = reordered.map((srv, idx) => ({ id: srv._id, displayOrder: idx }));
    setBusyKey('srv_reorder');
    setActionError('');
    try {
      await api.put('/api/admin/catalog/services/reorder', { items });
      showNotice('Service order saved.');
      await loadCatalog();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Failed to reorder services.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const renderPriceSummary = (srv) => {
    if (Array.isArray(srv.variants) && srv.variants.length > 0) {
      const avail = srv.variants.filter((v) => v.isAvailable !== false && Number.isFinite(Number(v.price)));
      const prices = (avail.length > 0 ? avail : srv.variants).map((v) => Number(v.price || 0));
      const min = Math.min(...prices);
      return (
        <div className="entity-cell__text">
          <span className="num text-strong">From {formatInr(min)}</span>
          <span className="entity-cell__sub">{srv.variants.length} options</span>
        </div>
      );
    }
    return (
      <div className="entity-cell__text">
        <span className="num text-strong">{formatInr(srv.price)}</span>
        <span className="entity-cell__sub">
          {srv.priceType === 'hourly' ? 'per hour' : srv.priceType === 'starting_at' ? 'starting' : `per ${srv.unit || 'service'}`}
        </span>
      </div>
    );
  };

  if (catModalOpen) {
    return (
      <CategoryEditorPage
        form={catForm}
        setForm={setCatForm}
        slugTouched={slugTouched}
        setSlugTouched={setSlugTouched}
        toSlug={toSlug}
        saving={catSaving}
        error={catFormError}
        fieldErrors={catFieldErrors}
        onClearFieldError={(field) => setCatFieldErrors((prev) => clearFieldError(prev, field))}
        onSave={handleSaveCategory}
        onCancel={() => {
          setCatModalOpen(false);
          scrollTopSmooth();
        }}
        onUpload={uploadImageFile}
        onError={setCatFormError}
      />
    );
  }

  if (srvModalOpen) {
    return (
      <>
        <ServiceEditorPage
          form={srvForm}
          setForm={setSrvForm}
          categories={categories}
          professions={professions}
          existingServices={services}
          saving={srvSaving}
          error={srvFormError}
          fieldErrors={srvFieldErrors}
          onClearFieldError={(field) => setSrvFieldErrors((prev) => clearFieldError(prev, field))}
          onSave={handleSaveService}
          onEditExistingConsultation={(existing) => openEditService(existing)}
          onManageDetails={(serviceId, subServiceId) => {
            if (!serviceId || !subServiceId) return;
            setDetailsTarget({ serviceId: String(serviceId), subServiceId: String(subServiceId) });
          }}
          onCancel={() => {
            setDetailsTarget(null);
            setSrvModalOpen(false);
            scrollTopSmooth();
          }}
          onUpload={uploadImageFile}
          onError={setSrvFormError}
          onAddSubService={addSubServiceRow}
          onUpdateSubService={updateSubServiceRow}
          onRemoveSubService={removeSubServiceRow}
          onAddVariant={addNestedVariantRow}
          onUpdateVariant={updateNestedVariantRow}
          onRemoveVariant={removeNestedVariantRow}
        />

        {detailsTarget && (
          <ServiceDetailsEditor
            serviceId={detailsTarget.serviceId}
            subServiceId={detailsTarget.subServiceId}
            onUpload={uploadImageFile}
            onBack={() => setDetailsTarget(null)}
            onEditServiceVariants={() => setDetailsTarget(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Service catalog"
        description="Manage centralized categories, bookable services, variants, pricing in INR, and display order."
        actions={
          activeTab === 'categories' ? (
            <Button
              variant="primary"
              icon={<Plus size={16} strokeWidth={1.75} />}
              onClick={openCreateCategory}
            >
              New category
            </Button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                disabled={categories.length === 0}
                title={
                  categories.length === 0
                    ? 'Create a category first'
                    : selectedCategoryConsultation
                      ? `Edit existing consultation (${selectedCategoryConsultation.title})`
                      : 'Create a standalone consultation service'
                }
                icon={<Plus size={16} strokeWidth={1.75} />}
                onClick={openCreateConsultation}
              >
                {selectedCategoryConsultation ? 'Edit Consultation' : 'Add Consultation'}
              </Button>
              <Button
                variant="primary"
                disabled={categories.length === 0}
                title={categories.length === 0 ? 'Create a category first' : undefined}
                icon={<Plus size={16} strokeWidth={1.75} />}
                onClick={openCreateService}
              >
                Add Service
              </Button>
            </div>
          )
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadCatalog} />}
      {actionError && <ErrorBanner message={actionError} />}
      {notice && <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />}

      <section className="metric-strip" aria-label="Catalog totals">
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setActiveTab('categories');
            setCategoryStatus('all');
          }}
        >
          <span className="metric-item__label">Categories</span>
          <span className="metric-item__value">{loading ? '—' : categories.length}</span>
        </button>
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setActiveTab('categories');
            setCategoryStatus('active');
          }}
        >
          <span className="metric-item__label">Active categories</span>
          <span className="metric-item__value metric-item__value--success">
            {loading ? '—' : activeCategoryCount}
          </span>
        </button>
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setActiveTab('services');
            setServiceStatus('all');
          }}
        >
          <span className="metric-item__label">Catalog services</span>
          <span className="metric-item__value">{loading ? '—' : services.length}</span>
        </button>
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setActiveTab('services');
            setServiceStatus('inactive');
          }}
        >
          <span className="metric-item__label">Disabled / inactive</span>
          <span
            className={`metric-item__value${
              inactiveServiceCount > 0 ? ' metric-item__value--warning' : ''
            }`}
          >
            {loading ? '—' : inactiveServiceCount}
          </span>
        </button>
      </section>

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Catalog sections">
            <Button
              variant="tab"
              role="tab"
              aria-selected={activeTab === 'categories'}
              active={activeTab === 'categories'}
              count={categories.length}
              onClick={() => setActiveTab('categories')}
            >
              Categories
            </Button>
            <Button
              variant="tab"
              role="tab"
              aria-selected={activeTab === 'services'}
              active={activeTab === 'services'}
              count={services.length}
              onClick={() => setActiveTab('services')}
            >
              Services
            </Button>
          </div>

          {activeTab === 'categories' ? (
            <div className="catalog-filters">
              <label htmlFor="cat-status-filter" className="visually-hidden">Filter category status</label>
              <Dropdown
                id="cat-status-filter"
                size="sm"
                className="catalog-select"
                ariaLabel="Filter category status"
                value={categoryStatus}
                onChange={(val) => setCategoryStatus(val)}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'active', label: 'Active' },
                  { value: 'disabled', label: 'Disabled' },
                ]}
              />
              <div className="search-wrap">
                <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
                <label htmlFor="cat-search" className="visually-hidden">Search categories</label>
                <input
                  id="cat-search"
                  type="search"
                  placeholder="Search categories"
                  className="input-field input-field--search"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="catalog-filters">
              <label htmlFor="srv-cat-filter" className="visually-hidden">Filter by category</label>
              <Dropdown
                id="srv-cat-filter"
                size="sm"
                className="catalog-select"
                ariaLabel="Filter by category"
                value={serviceCategoryFilter}
                onChange={(val) => setServiceCategoryFilter(val)}
                options={[
                  { value: 'all', label: 'All categories' },
                  ...categories.map((cat) => ({
                    value: String(cat._id),
                    label: `${cat.name}${cat.isActive === false ? ' (Disabled)' : ''}`,
                  })),
                ]}
              />
              <label htmlFor="srv-status-filter" className="visually-hidden">Filter service status</label>
              <Dropdown
                id="srv-status-filter"
                size="sm"
                className="catalog-select"
                ariaLabel="Filter service status"
                value={serviceStatus}
                onChange={(val) => setServiceStatus(val)}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                ]}
              />
              <div className="search-wrap">
                <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
                <label htmlFor="srv-search" className="visually-hidden">Search services</label>
                <input
                  id="srv-search"
                  type="search"
                  placeholder="Search services or options"
                  className="input-field input-field--search"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        {loading ? (
          <LoadingState label="Loading catalog…" />
        ) : activeTab === 'categories' ? (
          filteredCategories.length === 0 ? (
            <EmptyState
              icon={<FolderKanban size={28} strokeWidth={1.5} />}
              title={categories.length === 0 ? 'No categories yet' : 'No matching categories'}
              description={
                categories.length === 0
                  ? 'Create your first category or run the sync migration script to import existing Service categories.'
                  : 'Try clearing the search or status filter.'
              }
              action={
                categories.length === 0 ? (
                  <Button variant="primary" icon={<Plus size={16} />} onClick={openCreateCategory}>
                    Create category
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Services</th>
                    <th>Status</th>
                    <th className="is-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCategories.map((cat, idx) => (
                    <tr key={cat._id}>
                      <td data-label="Order">
                        <div className="order-controls">
                          <span className="num text-muted">{cat.displayOrder ?? idx}</span>
                          {canReorderCategories && (
                            <>
                              <Button
                                variant="icon"
                                title="Move up"
                                disabled={idx === 0 || busyKey === 'cat_reorder'}
                                onClick={() => handleMoveCategory(idx, -1)}
                                icon={<ArrowUp size={14} strokeWidth={1.5} />}
                              />
                              <Button
                                variant="icon"
                                title="Move down"
                                disabled={idx === filteredCategories.length - 1 || busyKey === 'cat_reorder'}
                                onClick={() => handleMoveCategory(idx, 1)}
                                icon={<ArrowDown size={14} strokeWidth={1.5} />}
                              />
                            </>
                          )}
                        </div>
                      </td>
                      <td className="cell-primary">
                        <div className="entity-cell">
                          {cat.image ? (
                            <img src={cat.image} alt={cat.name} width="40" height="40" className="thumb" />
                          ) : (
                            <Avatar name={cat.name} size={40} />
                          )}
                          <div className="entity-cell__text">
                            <span className="entity-cell__title">{cat.name}</span>
                            <span className="entity-cell__sub">/{cat.slug}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Description" className="catalog-desc-cell">
                        {cat.description || '—'}
                      </td>
                      <td data-label="Services">
                        <button
                          type="button"
                          className="catalog-link-btn num"
                          onClick={() => {
                            setServiceCategoryFilter(cat._id);
                            setActiveTab('services');
                          }}
                        >
                          {cat.serviceCount || 0} service{cat.serviceCount === 1 ? '' : 's'}
                          {cat.bookingCount > 0 ? ` · ${cat.bookingCount} booking${cat.bookingCount === 1 ? '' : 's'}` : ''}
                        </button>
                      </td>
                      <td data-label="Status">
                        <StatusBadge
                          status={cat.isActive === false ? 'hidden' : 'active'}
                          label={cat.isActive === false ? 'Disabled' : 'Active'}
                        />
                      </td>
                      <td data-label="Actions" className="is-right">
                        <div className="row-actions">
                          <Button
                            variant="icon"
                            title="Edit category"
                            onClick={() => openEditCategory(cat)}
                            icon={<Pencil size={15} strokeWidth={1.5} />}
                          />
                          <Button
                            variant="icon"
                            className={cat.isActive === false ? 'sn-btn--icon-success' : 'sn-btn--icon-warning'}
                            loading={busyKey === `cat_status_${cat._id}`}
                            title={cat.isActive === false ? 'Enable category' : 'Disable category'}
                            onClick={() => handleToggleCategory(cat)}
                            icon={
                              cat.isActive === false
                                ? <Eye size={15} strokeWidth={1.5} />
                                : <EyeOff size={15} strokeWidth={1.5} />
                            }
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            loading={busyKey === `cat_del_${cat._id}`}
                            disabled={cat.serviceCount > 0}
                            title={
                              cat.serviceCount > 0
                                ? 'Disable instead — services belong to this category'
                                : 'Delete category'
                            }
                            onClick={() => handleDeleteCategory(cat)}
                            icon={<Trash2 size={15} strokeWidth={1.5} />}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredServices.length === 0 ? (
          <EmptyState
            icon={<Layers size={28} strokeWidth={1.5} />}
            title={services.length === 0 ? 'No services yet' : 'No matching services'}
            description={
              services.length === 0
                ? 'Add bookable services under any category with INR pricing and optional variants.'
                : 'Try adjusting the category filter, status, or search term.'
            }
            action={
              services.length === 0 && categories.length > 0 ? (
                <Button variant="primary" icon={<Plus size={16} />} onClick={openCreateService}>
                  Add service
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Service</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Bookings</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredServices.map((srv, idx) => {
                  const isLive = srv.isActive && srv.isApproved;
                  const parentDisabled = srv.categoryId && srv.categoryId.isActive === false;
                  return (
                    <tr key={srv._id}>
                      <td data-label="Order">
                        <div className="order-controls">
                          <span className="num text-muted">{srv.displayOrder ?? idx}</span>
                          {canReorderServices && (
                            <>
                              <Button
                                variant="icon"
                                title="Move up"
                                disabled={idx === 0 || busyKey === 'srv_reorder'}
                                onClick={() => handleMoveService(idx, -1)}
                                icon={<ArrowUp size={14} strokeWidth={1.5} />}
                              />
                              <Button
                                variant="icon"
                                title="Move down"
                                disabled={idx === filteredServices.length - 1 || busyKey === 'srv_reorder'}
                                onClick={() => handleMoveService(idx, 1)}
                                icon={<ArrowDown size={14} strokeWidth={1.5} />}
                              />
                            </>
                          )}
                        </div>
                      </td>
                      <td className="cell-primary">
                        <div className="entity-cell">
                          <CatalogImageSlotPair
                            primaryValue={srv.images?.[0] || ''}
                            secondaryValue={srv.secondaryImage || srv.images?.[1] || ''}
                          />
                          <div className="entity-cell__text">
                            <span className="entity-cell__title">
                              {srv.title}
                              {srv.isConsultation && (
                                <span
                                  className="sn-status sn-status--info"
                                  style={{ marginLeft: 8, verticalAlign: 'middle' }}
                                >
                                  Consultation
                                </span>
                              )}
                              {isLive && professions.some((p) => p.isActive !== false) && srv.mappingSummary?.hasUnmappedActiveItems && (
                                <span
                                  className="sn-status sn-status--warning"
                                  style={{ marginLeft: 6, verticalAlign: 'middle' }}
                                >
                                  Unmapped role
                                </span>
                              )}
                            </span>
                            <span className="entity-cell__sub">
                              {srv.subServices?.length > 0
                                ? `${srv.subServices.length} sub-service${srv.subServices.length === 1 ? '' : 's'} (${srv.subServices.filter((s) => s.isActive !== false).length} active) · ${srv.subServices.reduce((n, s) => n + (s.variants?.length || 0), 0)} variants`
                                : `${srv.duration || 'Flexible duration'} · Unit: ${srv.unit || 'service'}`}
                              {(() => {
                                const mappedNames = (Array.isArray(srv.eligibleProfessionIds) ? srv.eligibleProfessionIds : [])
                                  .map((pid) => professions.find((p) => String(p._id) === String(pid?._id || pid))?.name)
                                  .filter(Boolean);
                                return mappedNames.length > 0
                                  ? ` · Roles: ${mappedNames.join(', ')}`
                                  : '';
                              })()}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category">
                        {srv.categoryId?.name || srv.category}
                        {parentDisabled && (
                          <span className="entity-cell__sub"> (Category disabled)</span>
                        )}
                      </td>
                      <td data-label="Price">{renderPriceSummary(srv)}</td>
                      <td data-label="Bookings" className="num">{srv.bookingCount || 0}</td>
                      <td data-label="Status">
                        <StatusBadge
                          status={isLive ? 'active' : 'hidden'}
                          label={isLive ? 'Active' : 'Inactive'}
                        />
                      </td>
                      <td data-label="Actions" className="is-right">
                        <div className="row-actions">
                          <Button
                            variant="icon"
                            title="Edit service"
                            onClick={() => openEditService(srv)}
                            icon={<Pencil size={15} strokeWidth={1.5} />}
                          />
                          <Button
                            variant="icon"
                            className={isLive ? 'sn-btn--icon-warning' : 'sn-btn--icon-success'}
                            loading={busyKey === `srv_status_${srv._id}`}
                            title={isLive ? 'Disable service' : 'Enable service'}
                            onClick={() => handleToggleService(srv)}
                            icon={
                              isLive
                                ? <EyeOff size={15} strokeWidth={1.5} />
                                : <Eye size={15} strokeWidth={1.5} />
                            }
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            loading={busyKey === `srv_del_${srv._id}`}
                            disabled={srv.bookingCount > 0}
                            title={
                              srv.bookingCount > 0
                                ? 'Disable instead — referenced by historical bookings'
                                : 'Delete service'
                            }
                            onClick={() => handleDeleteService(srv)}
                            icon={<Trash2 size={15} strokeWidth={1.5} />}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default CatalogManager;
