import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { confirmAction, showToast } from '../components/DialogProvider';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Search,
  Check,
  SlidersHorizontal,
  Image as ImageIcon,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import StatusBadge from '../components/StatusBadge';
import CatalogMediaField from '../components/catalog/CatalogMediaField';
import HeroCategoriesEditor from '../components/HeroCategoriesEditor';
import { LoadingState, EmptyState, ErrorBanner, NoticeBanner } from '../components/Feedback';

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

const ITEM_TYPE_LABELS = {
  category: 'Category',
  service: 'Service',
  subService: 'Sub-service',
  variant: 'Variant',
};

const ITEM_ACTION_HINTS = {
  category: 'View → opens category page',
  service: 'View → opens sub-services & variants',
  subService: 'Add → direct to cart (or variant popup if variants exist)',
  variant: 'Add → adds variant directly to cart',
};

const emptySectionForm = (order = 0) => ({
  _id: null,
  title: '',
  subtitle: '',
  sectionType: 'cards',
  hideTitle: false,
  displayOrder: order,
  isActive: true,
  visibleCardsDesktop: 5,
  maxCards: 10,
  showArrows: true,
  autoplay: false,
  seeAllLabel: 'See all',
  seeAllTo: '',
  imagePreference: 'primary',
  hideWithoutImage: true,
  cards: [],
  images: [],
});

const cardIdentityKey = (c) =>
  `${c.itemType}|${c.categoryId || ''}|${c.serviceId || ''}|${c.subServiceId || ''}|${c.variantId || ''}`;

const resolvePreviewImage = (meta, sectionPref, cardPref, customImage = '') => {
  if (customImage) return customImage;
  const pref = cardPref && cardPref !== 'inherit' ? cardPref : sectionPref || 'primary';
  const p = meta?.primaryImage || '';
  const s = meta?.secondaryImage || '';
  if (pref === 'secondary') return s;
  if (pref === 'auto') return s || p;
  return p;
};

const formatInr = (value) => {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    return '';
  }
  return `₹${Number(value).toLocaleString('en-IN')}`;
};

const HomeCarousels = () => {
  const [sections, setSections] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyKey, setBusyKey] = useState('');

  // View tabs & editor state
  const [activeTab, setActiveTab] = useState('sections');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptySectionForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Picker filters
  const [pickerType, setPickerType] = useState('service');
  const [pickerCategory, setPickerCategory] = useState('all');
  const [pickerSearch, setPickerSearch] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [secRes, catRes, srvRes] = await Promise.all([
        api.get('/api/admin/home-sections'),
        api.get('/api/admin/catalog/categories'),
        api.get('/api/admin/catalog/services'),
      ]);
      setSections(Array.isArray(secRes.data?.sections) ? secRes.data.sections : []);
      setCategories(Array.isArray(catRes.data?.categories) ? catRes.data.categories : []);
      setServices(Array.isArray(srvRes.data?.services) ? srvRes.data.services : []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load home carousel sections.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Flat catalog lookup index for categories, services, sub-services & variants
  const catalogItems = useMemo(() => {
    const list = [];
    const catById = new Map(categories.map((c) => [String(c._id), c]));

    for (const c of categories) {
      list.push({
        itemType: 'category',
        categoryId: String(c._id),
        serviceId: null,
        subServiceId: '',
        variantId: '',
        title: c.name,
        crumb: `/${c.slug}`,
        filterCategoryId: String(c._id),
        primaryImage: c.image || '',
        secondaryImage: c.secondaryImage || '',
        price: null,
        isActive: c.isActive !== false,
      });
    }

    for (const s of services) {
      const catId = String(s.categoryId?._id || s.categoryId || '');
      const catName = s.categoryId?.name || catById.get(catId)?.name || s.category || '';
      list.push({
        itemType: 'service',
        isConsultation: Boolean(s.isConsultation),
        categoryId: catId || null,
        serviceId: String(s._id),
        subServiceId: '',
        variantId: '',
        title: s.title,
        crumb: catName,
        filterCategoryId: catId,
        primaryImage: s.images?.[0] || '',
        secondaryImage: s.secondaryImage || s.images?.[1] || '',
        price: s.price > 0 ? s.price : null,
        isActive: s.isActive !== false && s.isApproved !== false,
      });

      for (const sub of s.subServices || []) {
        const subId = String(sub._id || sub.slug || '');
        list.push({
          itemType: 'subService',
          isConsultation: Boolean(s.isConsultation),
          categoryId: catId || null,
          serviceId: String(s._id),
          subServiceId: subId,
          variantId: '',
          title: sub.title,
          crumb: `${catName} › ${s.title}`,
          filterCategoryId: catId,
          primaryImage: sub.image || '',
          secondaryImage: sub.secondaryImage || '',
          price: sub.price ?? null,
          isActive: sub.isActive !== false,
        });

        for (const v of sub.variants || []) {
          const varId = String(v._id || v.slug || '');
          list.push({
            itemType: 'variant',
            categoryId: catId || null,
            serviceId: String(s._id),
            subServiceId: subId,
            variantId: varId,
            title: v.title || v.name,
            crumb: `${s.title} › ${sub.title}`,
            filterCategoryId: catId,
            primaryImage: v.image || '',
            secondaryImage: v.secondaryImage || '',
            price: v.price ?? null,
            isActive: v.isActive !== false,
          });
        }
      }
    }

    return list;
  }, [categories, services]);

  const catalogByKey = useMemo(() => {
    const map = new Map();
    for (const item of catalogItems) {
      map.set(cardIdentityKey(item), item);
    }
    return map;
  }, [catalogItems]);

  const addedCardKeys = useMemo(
    () => new Set((form.cards || []).map((c) => cardIdentityKey(c))),
    [form.cards]
  );

  const filteredPickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (item.itemType !== pickerType) return false;
      if (pickerCategory !== 'all' && item.filterCategoryId !== pickerCategory) return false;
      if (q && !`${item.title} ${item.crumb}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalogItems, pickerType, pickerCategory, pickerSearch]);

  const openCreate = () => {
    setForm(emptySectionForm(sections.length));
    setFormError('');
    setPickerSearch('');
    setPickerCategory('all');
    setPickerType('service');
    setEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openEdit = (sec) => {
    setForm({
      _id: sec._id,
      title: sec.title || '',
      subtitle: sec.subtitle || '',
      sectionType: sec.sectionType === 'images' ? 'images' : 'cards',
      hideTitle: Boolean(sec.hideTitle),
      displayOrder: sec.displayOrder ?? 0,
      isActive: sec.isActive !== false,
      visibleCardsDesktop: sec.visibleCardsDesktop ?? 5,
      maxCards: sec.maxCards ?? 10,
      showArrows: sec.showArrows !== false,
      autoplay: Boolean(sec.autoplay),
      seeAllLabel: sec.seeAllLabel || 'See all',
      seeAllTo: sec.seeAllTo || '',
      imagePreference: sec.imagePreference || 'primary',
      hideWithoutImage: sec.hideWithoutImage !== false,
      cards: (sec.cards || []).map((c, idx) => ({
        _id: c._id,
        itemType: c.itemType,
        categoryId: c.categoryId ? String(c.categoryId) : null,
        serviceId: c.serviceId ? String(c.serviceId) : null,
        subServiceId: c.subServiceId || '',
        variantId: c.variantId || '',
        customTitle: c.customTitle || '',
        customImage: c.customImage || '',
        imagePreference: c.imagePreference || 'inherit',
        displayOrder: c.displayOrder ?? idx,
        isActive: c.isActive !== false,
      })),
      images: (sec.images || []).map((img, idx) => ({
        _id: img._id,
        image: img.image || '',
        alt: img.alt || '',
        linkTo: img.linkTo || '',
        displayOrder: img.displayOrder ?? idx,
        isActive: img.isActive !== false,
      })),
    });
    setFormError('');
    setPickerSearch('');
    setPickerCategory('all');
    setEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addImageSlide = () => {
    setForm((prev) => ({
      ...prev,
      images: [
        ...(prev.images || []),
        { image: '', alt: '', linkTo: '', displayOrder: (prev.images || []).length, isActive: true },
      ],
    }));
  };

  const updateImageSlide = (idx, field, value) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.map((img, i) => (i === idx ? { ...img, [field]: value } : img)),
    }));
  };

  const removeImageSlide = (idx) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx),
    }));
  };

  const moveImageSlide = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= form.images.length) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [moved] = next.splice(idx, 1);
      next.splice(nextIdx, 0, moved);
      return { ...prev, images: next };
    });
  };

  const addCard = (item) => {
    const key = cardIdentityKey(item);
    if (addedCardKeys.has(key)) return;
    setForm((prev) => ({
      ...prev,
      cards: [
        ...(prev.cards || []),
        {
          itemType: item.itemType,
          categoryId: item.categoryId,
          serviceId: item.serviceId,
          subServiceId: item.subServiceId,
          variantId: item.variantId,
          customTitle: '',
          customImage: '',
          imagePreference: 'inherit',
          displayOrder: (prev.cards || []).length,
          isActive: true,
        },
      ],
    }));
  };

  const updateCard = (idx, field, value) => {
    setForm((prev) => ({
      ...prev,
      cards: prev.cards.map((c, i) => (i === idx ? { ...c, [field]: value } : c)),
    }));
  };

  const removeCard = (idx) => {
    setForm((prev) => ({
      ...prev,
      cards: prev.cards.filter((_, i) => i !== idx),
    }));
  };

  const moveCard = (idx, dir) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= form.cards.length) return;
    setForm((prev) => {
      const next = [...prev.cards];
      const [moved] = next.splice(idx, 1);
      next.splice(nextIdx, 0, moved);
      return { ...prev, cards: next };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanTitle = form.title.trim();
    if (cleanTitle.length < 2) {
      setFormError('Section title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setFormError('');
    const payload = {
      title: cleanTitle,
      subtitle: form.subtitle.trim(),
      sectionType: form.sectionType === 'images' ? 'images' : 'cards',
      hideTitle: Boolean(form.hideTitle),
      displayOrder: Number(form.displayOrder) || 0,
      isActive: Boolean(form.isActive),
      visibleCardsDesktop: Number(form.visibleCardsDesktop) || 5,
      maxCards: Number(form.maxCards) || 10,
      showArrows: Boolean(form.showArrows),
      autoplay: Boolean(form.autoplay),
      seeAllLabel: form.seeAllLabel.trim() || 'See all',
      seeAllTo: form.seeAllTo.trim(),
      imagePreference: form.imagePreference,
      hideWithoutImage: Boolean(form.hideWithoutImage),
      cards: (form.cards || []).map((c, idx) => ({
        ...(c._id ? { _id: c._id } : {}),
        itemType: c.itemType,
        categoryId: c.categoryId || null,
        serviceId: c.serviceId || null,
        subServiceId: c.subServiceId || '',
        variantId: c.variantId || '',
        customTitle: String(c.customTitle || '').trim(),
        customImage: String(c.customImage || '').trim(),
        imagePreference: c.imagePreference || 'inherit',
        displayOrder: idx,
        isActive: c.isActive !== false,
      })),
      images: (form.images || [])
        .filter((img) => String(img.image || '').trim() !== '')
        .map((img, idx) => ({
          ...(img._id ? { _id: img._id } : {}),
          image: String(img.image || '').trim(),
          alt: String(img.alt || '').trim(),
          linkTo: String(img.linkTo || '').trim(),
          displayOrder: idx,
          isActive: img.isActive !== false,
        })),
    };

    try {
      if (form._id) {
        await api.put(`/api/admin/home-sections/${form._id}`, payload);
        setNotice(`Updated carousel "${payload.title}".`);
      } else {
        await api.post('/api/admin/home-sections', payload);
        setNotice(`Created carousel "${payload.title}".`);
      }
      setEditing(false);
      await loadAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not save carousel section.');
      setFormError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleMoveSection = async (index, dir) => {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= sections.length) return;
    const reordered = [...sections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const items = reordered.map((sec, idx) => ({ id: sec._id, displayOrder: idx }));
    setBusyKey('reorder');
    setActionError('');
    try {
      await api.put('/api/admin/home-sections/reorder', { items });
      setSections(reordered.map((sec, idx) => ({ ...sec, displayOrder: idx })));
      setNotice('Section order saved.');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Failed to reorder sections.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleToggleSection = async (sec) => {
    const nextActive = sec.isActive === false;
    setBusyKey(`status_${sec._id}`);
    setActionError('');
    try {
      await api.put(`/api/admin/home-sections/${sec._id}/status`, { isActive: nextActive });
      setNotice(`${sec.title} ${nextActive ? 'shown on homepage' : 'hidden'}.`);
      await loadAll();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not update section status.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteSection = async (sec) => {
    await confirmAction({
      title: 'Delete carousel section',
      message: 'This homepage carousel section will be removed from SkillNear.',
      targetLabel: sec.title,
      consequences: 'Linked categories and services themselves will not be deleted.',
      tone: 'danger',
      confirmLabel: 'Delete section',
      onConfirm: async () => {
        setBusyKey(`del_${sec._id}`);
        setActionError('');
        try {
          await api.delete(`/api/admin/home-sections/${sec._id}`);
          setNotice(`Deleted carousel "${sec.title}".`);
          showToast({ message: `Deleted carousel "${sec.title}".`, tone: 'success' });
          await loadAll();
        } finally {
          setBusyKey('');
        }
      },
    });
  };

  if (editing) {
    return (
      <div className="cat-editor animate-fade-in">
        <PageHeader
          title={form._id ? `Edit ${form.title || 'carousel'}` : 'New carousel section'}
          description="Pick any mix of categories, services, sub-services, or variants and configure how many cards display."
          back={
            <button
              type="button"
              className="cat-editor__back"
              onClick={() => {
                setEditing(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Back to Home carousels</span>
            </button>
          }
          actions={
            <StatusBadge
              status={form.isActive ? 'active' : 'hidden'}
              label={form.isActive ? 'Active' : 'Hidden'}
            />
          }
        />

        <form onSubmit={handleSave} className="cat-editor__form">
          {formError && <ErrorBanner message={formError} />}

          {/* 1. Section settings */}
          <section className="cat-editor__section">
            <div className="cat-editor__section-head">
              <h2 className="cat-editor__section-title">Section settings</h2>
              <p className="cat-editor__section-desc">
                Control title, card count per row, total limit, image source, and carousel behavior.
              </p>
            </div>

            <div className="cat-editor__fields">
              <div className="form-field">
                <span className="form-label">Section type</span>
                <div className="hc-type-tabs" role="tablist" aria-label="Section type">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={form.sectionType !== 'images'}
                    className={`hc-type-tab${form.sectionType !== 'images' ? ' is-active' : ''}`}
                    onClick={() => setForm((p) => ({ ...p, sectionType: 'cards' }))}
                  >
                    Catalog cards
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={form.sectionType === 'images'}
                    className={`hc-type-tab${form.sectionType === 'images' ? ' is-active' : ''}`}
                    onClick={() => setForm((p) => ({ ...p, sectionType: 'images' }))}
                  >
                    Image / banner gallery
                  </button>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="hc-title" className="form-label">Section title</label>
                  <input
                    id="hc-title"
                    className="input-field"
                    required
                    placeholder="e.g. Plumbers or Trending Services"
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="hc-subtitle" className="form-label">Subtitle (optional)</label>
                  <input
                    id="hc-subtitle"
                    className="input-field"
                    placeholder="e.g. Quick repairs in Lucknow"
                    value={form.subtitle}
                    onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
                  />
                </div>
              </div>

              {form.sectionType !== 'images' ? (
                <div className="cat-editor__grid-4">
                  <div className="form-field">
                    <label htmlFor="hc-cols" className="form-label">Cards per row</label>
                    <Dropdown
                      id="hc-cols"
                      value={String(form.visibleCardsDesktop)}
                      onChange={(val) =>
                        setForm((p) => ({ ...p, visibleCardsDesktop: Number(val) }))
                      }
                      options={[2, 3, 4, 5, 6].map((n) => ({
                        value: String(n),
                        label: `${n} cards`,
                      }))}
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="hc-max" className="form-label">Max cards</label>
                    <input
                      id="hc-max"
                      type="number"
                      min="1"
                      max="30"
                      className="input-field num"
                      value={form.maxCards}
                      onChange={(e) => setForm((p) => ({ ...p, maxCards: e.target.value }))}
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="hc-img-mode" className="form-label">Default image</label>
                    <Dropdown
                      id="hc-img-mode"
                      value={form.imagePreference}
                      onChange={(val) => setForm((p) => ({ ...p, imagePreference: val }))}
                      options={[
                        { value: 'primary', label: 'Primary image' },
                        { value: 'secondary', label: 'Secondary cover' },
                        { value: 'auto', label: 'Auto (secondary → primary)' },
                      ]}
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="hc-order" className="form-label">Display order</label>
                    <input
                      id="hc-order"
                      type="number"
                      className="input-field num"
                      value={form.displayOrder}
                      onChange={(e) => setForm((p) => ({ ...p, displayOrder: e.target.value }))}
                    />
                  </div>
                </div>
              ) : (
                <div className="form-grid-2">
                  <div className="form-field">
                    <label htmlFor="hc-max" className="form-label">Max images</label>
                    <input
                      id="hc-max"
                      type="number"
                      min="1"
                      max="30"
                      className="input-field num"
                      value={form.maxCards}
                      onChange={(e) => setForm((p) => ({ ...p, maxCards: e.target.value }))}
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="hc-order" className="form-label">Display order</label>
                    <input
                      id="hc-order"
                      type="number"
                      className="input-field num"
                      value={form.displayOrder}
                      onChange={(e) => setForm((p) => ({ ...p, displayOrder: e.target.value }))}
                    />
                  </div>
                </div>
              )}

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="hc-see-label" className="form-label">“See all” label</label>
                  <input
                    id="hc-see-label"
                    className="input-field"
                    placeholder="See all"
                    value={form.seeAllLabel}
                    onChange={(e) => setForm((p) => ({ ...p, seeAllLabel: e.target.value }))}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="hc-see-to" className="form-label">“See all” link</label>
                  <Dropdown
                    id="hc-see-to"
                    value={form.seeAllTo}
                    placeholder="None / Home (/)"
                    onChange={(val) => setForm((p) => ({ ...p, seeAllTo: val }))}
                    options={[
                      { value: '', label: 'None / Home (/)' },
                      ...categories.map((cat) => ({
                        value: `/categories/${cat.slug}`,
                        label: `${cat.name} (/categories/${cat.slug})`,
                      })),
                    ]}
                  />
                </div>
              </div>

              <div className="hc-toggles">
                <label className="checkbox-row checkbox-row--compact">
                  <input
                    type="checkbox"
                    checked={Boolean(form.isActive)}
                    onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                  />
                  <span>Active on homepage</span>
                </label>
                <label className="checkbox-row checkbox-row--compact">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showArrows)}
                    onChange={(e) => setForm((p) => ({ ...p, showArrows: e.target.checked }))}
                  />
                  <span>Show arrows</span>
                </label>
                <label className="checkbox-row checkbox-row--compact">
                  <input
                    type="checkbox"
                    checked={Boolean(form.autoplay)}
                    onChange={(e) => setForm((p) => ({ ...p, autoplay: e.target.checked }))}
                  />
                  <span>Autoplay</span>
                </label>
                <label className="checkbox-row checkbox-row--compact">
                  <input
                    type="checkbox"
                    checked={Boolean(form.hideTitle)}
                    onChange={(e) => setForm((p) => ({ ...p, hideTitle: e.target.checked }))}
                  />
                  <span>Hide section heading</span>
                </label>
                {form.sectionType !== 'images' && (
                  <label className="checkbox-row checkbox-row--compact">
                    <input
                      type="checkbox"
                      checked={Boolean(form.hideWithoutImage)}
                      onChange={(e) => setForm((p) => ({ ...p, hideWithoutImage: e.target.checked }))}
                    />
                    <span>Hide cards without image</span>
                  </label>
                )}
              </div>
            </div>
          </section>

          {form.sectionType === 'images' ? (
            <section className="cat-editor__section cat-editor__section--stack">
              <div className="sub-section-head">
                <div>
                  <h2 className="cat-editor__section-title">Images &amp; banners ({form.images.length})</h2>
                  <p className="cat-editor__section-desc">
                    Add 1 image to show it centered on the homepage, or 2+ images to display a banner carousel.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Plus size={14} strokeWidth={1.75} />}
                  onClick={addImageSlide}
                >
                  Add image
                </Button>
              </div>

              {form.images.length === 0 ? (
                <div className="sub-empty">
                  No images yet. Click “Add image” to upload or enter a URL/file path.
                </div>
              ) : (
                <div className="sub-accordion">
                  {form.images.map((slide, idx) => (
                    <div key={slide._id || `slide-${idx}`} className="sub-accordion__item hc-card-item">
                      <div className="hc-card-item__top">
                        <span className="hc-type-pill">Image #{idx + 1}</span>
                        <span className="sub-accordion__meta" style={{ flex: 1, minWidth: 0 }}>
                          {slide.alt || (form.images.length === 1 ? 'Displayed centered on homepage' : 'Banner slide')}
                        </span>
                        <div className="hc-card-item__controls">
                          <Button
                            variant="icon"
                            title="Move up"
                            disabled={idx === 0}
                            onClick={() => moveImageSlide(idx, -1)}
                            icon={<ArrowUp size={14} strokeWidth={1.6} />}
                          />
                          <Button
                            variant="icon"
                            title="Move down"
                            disabled={idx === form.images.length - 1}
                            onClick={() => moveImageSlide(idx, 1)}
                            icon={<ArrowDown size={14} strokeWidth={1.6} />}
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Remove image"
                            onClick={() => removeImageSlide(idx)}
                            icon={<Trash2 size={14} strokeWidth={1.5} />}
                          />
                        </div>
                      </div>

                      <CatalogMediaField
                        fieldId={`hc-slide-${idx}-img`}
                        label="Image (URL, /path, or Upload)"
                        value={slide.image}
                        onChange={(url) => updateImageSlide(idx, 'image', url)}
                        onUpload={uploadImageFile}
                        onError={setFormError}
                      />

                      <div className="hc-card-item__fields">
                        <input
                          className="input-field"
                          placeholder="Alt text / caption (optional)"
                          aria-label={`Image ${idx + 1} alt text`}
                          value={slide.alt || ''}
                          onChange={(e) => updateImageSlide(idx, 'alt', e.target.value)}
                        />
                        <Dropdown
                          ariaLabel={`Image ${idx + 1} link destination`}
                          value={slide.linkTo || ''}
                          placeholder="No click link"
                          onChange={(val) => updateImageSlide(idx, 'linkTo', val)}
                          options={[
                            { value: '', label: 'No click link' },
                            ...categories.map((cat) => ({
                              value: `/categories/${cat.slug}`,
                              label: `${cat.name} (/categories/${cat.slug})`,
                            })),
                          ]}
                        />
                        <label className="checkbox-row checkbox-row--compact">
                          <input
                            type="checkbox"
                            checked={slide.isActive !== false}
                            onChange={(e) => updateImageSlide(idx, 'isActive', e.target.checked)}
                          />
                          <span>Active</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* 2. Catalog Card Picker */}
              <section className="cat-editor__section cat-editor__section--stack">
            <div className="sub-section-head">
              <div>
                <h2 className="cat-editor__section-title">Pick items for this carousel</h2>
                <p className="cat-editor__section-desc">
                  Mix categories, services, sub-services, or variants in the same carousel.
                </p>
              </div>
            </div>

            <div className="hc-picker-bar">
              <div className="hc-type-tabs" role="tablist" aria-label="Catalog item type">
                {(['category', 'service', 'subService', 'variant']).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={pickerType === t}
                    className={`hc-type-tab${pickerType === t ? ' is-active' : ''}`}
                    onClick={() => setPickerType(t)}
                  >
                    {ITEM_TYPE_LABELS[t]}
                  </button>
                ))}
              </div>

              <div className="hc-picker-filters">
                {pickerType !== 'category' && (
                  <Dropdown
                    size="sm"
                    className="catalog-select"
                    ariaLabel="Filter by category"
                    value={pickerCategory}
                    onChange={(val) => setPickerCategory(val)}
                    options={[
                      { value: 'all', label: 'All categories' },
                      ...categories.map((cat) => ({
                        value: String(cat._id),
                        label: cat.name,
                      })),
                    ]}
                  />
                )}

                <div className="hc-search-wrap">
                  <Search size={14} strokeWidth={1.6} aria-hidden="true" />
                  <input
                    className="input-field"
                    placeholder={`Search ${ITEM_TYPE_LABELS[pickerType].toLowerCase()}s…`}
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="hc-picker-list">
              {filteredPickerItems.length === 0 ? (
                <div className="sub-empty">No matching {ITEM_TYPE_LABELS[pickerType].toLowerCase()}s found.</div>
              ) : (
                filteredPickerItems.map((item) => {
                  const key = cardIdentityKey(item);
                  const isAdded = addedCardKeys.has(key);
                  const preview = resolvePreviewImage(item, form.imagePreference, 'inherit');

                  return (
                    <div key={key} className="hc-picker-row">
                      <span className="sub-accordion__thumb" aria-hidden="true">
                        {preview ? (
                          <img src={preview} alt="" width="38" height="38" />
                        ) : (
                          <ImageIcon size={15} strokeWidth={1.5} />
                        )}
                      </span>
                      <div className="hc-picker-row__text">
                        <span className="sub-accordion__title">{item.title}</span>
                        <span className="sub-accordion__meta">
                          <span>{item.crumb}</span>
                          {formatInr(item.price) && <span className="num">· {formatInr(item.price)}</span>}
                          {!item.isActive && <span>· Inactive</span>}
                        </span>
                      </div>
                      <div className="hc-img-badges" aria-label="Available images">
                        <span
                          className={`hc-img-badge${item.primaryImage ? ' is-ok' : ''}`}
                          title={item.primaryImage ? 'Primary image set' : 'No primary image'}
                        >
                          P
                        </span>
                        <span
                          className={`hc-img-badge${item.secondaryImage ? ' is-ok' : ''}`}
                          title={item.secondaryImage ? 'Secondary cover image set' : 'No secondary image'}
                        >
                          S
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant={isAdded ? 'secondary' : 'outline'}
                        disabled={isAdded}
                        icon={isAdded ? <Check size={13} strokeWidth={2} /> : <Plus size={13} strokeWidth={1.8} />}
                        onClick={() => addCard(item)}
                      >
                        {isAdded ? 'Added' : 'Add'}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* 3. Selected cards in order */}
          <section className="cat-editor__section cat-editor__section--stack">
            <div className="sub-section-head">
              <div>
                <h2 className="cat-editor__section-title">Selected cards ({form.cards.length})</h2>
                <p className="cat-editor__section-desc">
                  Reorder cards, pick primary or secondary image per card, or override a card title.
                </p>
              </div>
            </div>

            {form.cards.length === 0 ? (
              <div className="sub-empty">
                No cards added yet. Use the picker above to add categories, services, sub-services, or variants.
              </div>
            ) : (
              <div className="sub-accordion">
                {form.cards.map((card, idx) => {
                  const meta = catalogByKey.get(cardIdentityKey(card));
                  const preview = resolvePreviewImage(
                    meta,
                    form.imagePreference,
                    card.imagePreference,
                    card.customImage
                  );

                  return (
                    <div key={`${cardIdentityKey(card)}-${idx}`} className="sub-accordion__item hc-card-item">
                      <div className="hc-card-item__top">
                        <span className="sub-accordion__thumb" aria-hidden="true">
                          {preview ? (
                            <img src={preview} alt="" width="38" height="38" />
                          ) : (
                            <ImageIcon size={15} strokeWidth={1.5} />
                          )}
                        </span>

                        <div className="hc-card-item__info">
                          <div className="hc-card-item__title-line">
                            <span className="hc-type-pill">{ITEM_TYPE_LABELS[card.itemType]}</span>
                            <span className="sub-accordion__title">
                              {card.customTitle || meta?.title || 'Removed catalog item'}
                            </span>
                          </div>
                          <span className="sub-accordion__meta">
                            <span>{meta?.crumb || 'Catalog reference missing'}</span>
                            {formatInr(meta?.price) && <span className="num">· {formatInr(meta.price)}</span>}
                            <span className="hc-action-hint">· {ITEM_ACTION_HINTS[card.itemType]}</span>
                            {!preview && <span>· Missing image</span>}
                          </span>
                        </div>

                        <div className="hc-card-item__controls">
                          <Button
                            variant="icon"
                            title="Move up"
                            disabled={idx === 0}
                            onClick={() => moveCard(idx, -1)}
                            icon={<ArrowUp size={14} strokeWidth={1.6} />}
                          />
                          <Button
                            variant="icon"
                            title="Move down"
                            disabled={idx === form.cards.length - 1}
                            onClick={() => moveCard(idx, 1)}
                            icon={<ArrowDown size={14} strokeWidth={1.6} />}
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Remove card"
                            onClick={() => removeCard(idx)}
                            icon={<Trash2 size={14} strokeWidth={1.5} />}
                          />
                        </div>
                      </div>

                      <div className="hc-card-item__fields">
                        <Dropdown
                          size="sm"
                          ariaLabel={`Card ${idx + 1} image mode`}
                          value={card.imagePreference || 'inherit'}
                          onChange={(val) => updateCard(idx, 'imagePreference', val)}
                          options={[
                            { value: 'inherit', label: `Image: Section default (${form.imagePreference})` },
                            { value: 'primary', label: 'Image: Primary' },
                            { value: 'secondary', label: 'Image: Secondary cover' },
                          ]}
                        />

                        <input
                          className="input-field"
                          placeholder="Optional custom title"
                          aria-label={`Card ${idx + 1} custom title`}
                          value={card.customTitle || ''}
                          onChange={(e) => updateCard(idx, 'customTitle', e.target.value)}
                        />

                        <label className="checkbox-row checkbox-row--compact">
                          <input
                            type="checkbox"
                            checked={card.isActive !== false}
                            onChange={(e) => updateCard(idx, 'isActive', e.target.checked)}
                          />
                          <span>Active</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
            </>
          )}

          <div className="cat-editor__bar">
            <span className="cat-editor__bar-meta">
              {form.sectionType === 'images'
                ? `${form.images.length} ${form.images.length === 1 ? 'image (centered)' : 'images (carousel)'}`
                : `${form.cards.length} ${form.cards.length === 1 ? 'card' : 'cards'} · ${form.visibleCardsDesktop}/row · max ${form.maxCards}`}
            </span>
            <div className="cat-editor__bar-actions">
              <Button variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                {form._id ? 'Save section' : 'Create section'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Home layout"
        description="Manage homepage sections and the hero category panel."
        actions={
          activeTab === 'sections' ? (
            <Button
              variant="primary"
              icon={<Plus size={16} strokeWidth={1.75} />}
              onClick={openCreate}
            >
              New section
            </Button>
          ) : null
        }
      />

      <div className="hc-tabs" role="tablist" aria-label="Homepage controls">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'sections'}
          className={`hc-tab${activeTab === 'sections' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('sections')}
        >
          Sections <span className="num text-muted">({sections.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'hero'}
          className={`hc-tab${activeTab === 'hero' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('hero')}
        >
          Hero categories
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'manual'} className={`hc-tab${activeTab === 'manual' ? ' is-active' : ''}`} onClick={() => setActiveTab('manual')}>Manual Pickup</button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAll} />}
      {actionError && <ErrorBanner message={actionError} />}
      {notice && <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />}

      {(activeTab === 'hero' || activeTab === 'manual') ? (
        loading ? (
          <LoadingState label="Loading categories…" />
        ) : (
          <HeroCategoriesEditor key={activeTab} catalogItems={catalogItems} manual={activeTab === 'manual'} />
        )
      ) : loading ? (
        <LoadingState label="Loading carousel sections…" />
      ) : sections.length === 0 ? (
        <EmptyState
          icon={<SlidersHorizontal size={28} strokeWidth={1.5} />}
          title="No custom homepage sections yet"
          description="Create a section to show catalog cards or banners below the hero."
          action={
            <Button variant="primary" icon={<Plus size={15} strokeWidth={1.75} />} onClick={openCreate}>
              Create first section
            </Button>
          }
        />
      ) : (
        <section className="hc-list-section" aria-label="Homepage carousel sections">
          <div className="hc-list">
            {sections.map((sec, idx) => {
              const isImages = sec.sectionType === 'images';
              const activeImages = isImages
                ? (sec.images || []).filter((i) => i.isActive !== false && String(i.image || '').trim())
                : [];
              const activeCards = !isImages
                ? (sec.cards || []).filter((c) => c.isActive !== false)
                : [];
              const activeCount = isImages ? activeImages.length : activeCards.length;

              const previewItems = isImages
                ? activeImages.slice(0, 3).map((img, i) => ({
                    key: img._id || `img-${i}`,
                    src: String(img.image || '').trim(),
                    alt: img.alt || sec.title,
                  }))
                : activeCards.slice(0, 3).map((card, i) => {
                    const meta = catalogByKey.get(cardIdentityKey(card));
                    const src = resolvePreviewImage(
                      meta,
                      sec.imagePreference || 'primary',
                      card.imagePreference,
                      card.customImage
                    );
                    return {
                      key: card._id || `${cardIdentityKey(card)}-${i}`,
                      src,
                      alt: card.customTitle || meta?.title || sec.title,
                    };
                  });
              const extraCount = Math.max(0, activeCount - previewItems.length);
              const isActive = sec.isActive !== false;

              const metaBits = isImages
                ? [
                    `${activeCount} ${activeCount === 1 ? 'image' : 'images'}`,
                    activeCount === 1 ? 'Centered' : 'Banner carousel',
                    sec.autoplay ? 'Autoplay' : null,
                    sec.hideTitle ? 'Heading hidden' : null,
                  ].filter(Boolean)
                : [
                    `${activeCount} ${activeCount === 1 ? 'card' : 'cards'}`,
                    `${sec.visibleCardsDesktop || 5}/row`,
                    `max ${sec.maxCards || 10}`,
                    `${sec.imagePreference === 'secondary' ? 'Secondary' : sec.imagePreference === 'auto' ? 'Auto' : 'Primary'} image`,
                    sec.autoplay ? 'Autoplay' : null,
                    sec.hideTitle ? 'Heading hidden' : null,
                  ].filter(Boolean);

              return (
                <article
                  key={sec._id}
                  className={`hc-list-row${isActive ? '' : ' is-hidden'}`}
                >
                  <div className="hc-list-row__order">
                    <span className="hc-order-index num" title={`Position ${idx + 1}`}>
                      {idx + 1}
                    </span>
                    <div className="hc-order-btns">
                      <Button
                        variant="icon"
                        title="Move section up"
                        disabled={idx === 0 || busyKey === 'reorder'}
                        onClick={() => handleMoveSection(idx, -1)}
                        icon={<ArrowUp size={13} strokeWidth={1.7} />}
                      />
                      <Button
                        variant="icon"
                        title="Move section down"
                        disabled={idx === sections.length - 1 || busyKey === 'reorder'}
                        onClick={() => handleMoveSection(idx, 1)}
                        icon={<ArrowDown size={13} strokeWidth={1.7} />}
                      />
                    </div>
                  </div>

                  <div className="hc-list-row__previews" aria-hidden="true">
                    {previewItems.length > 0 ? (
                      <>
                        {previewItems.map((p) => (
                          <span
                            key={p.key}
                            className={`hc-preview-tile${isImages && activeCount === 1 ? ' is-wide' : ''}`}
                          >
                            {p.src ? (
                              <img src={p.src} alt="" width="44" height="44" />
                            ) : (
                              <ImageIcon size={14} strokeWidth={1.5} />
                            )}
                          </span>
                        ))}
                        {extraCount > 0 && (
                          <span className="hc-preview-more num">+{extraCount}</span>
                        )}
                      </>
                    ) : (
                      <span className="hc-preview-tile is-empty">
                        {isImages ? <ImageIcon size={15} strokeWidth={1.5} /> : <SlidersHorizontal size={15} strokeWidth={1.5} />}
                      </span>
                    )}
                  </div>

                  <div className="hc-list-row__body">
                    <div className="hc-list-row__title-line">
                      <button
                        type="button"
                        className="hc-list-row__title-btn"
                        onClick={() => openEdit(sec)}
                      >
                        {sec.title}
                      </button>
                      <span className="hc-type-pill">
                        {isImages ? 'Images' : 'Cards'}
                      </span>
                      <StatusBadge
                        status={isActive ? 'active' : 'hidden'}
                        label={isActive ? 'Active' : 'Hidden'}
                      />
                    </div>
                    <div className="hc-list-row__meta">
                      {metaBits.map((bit, i) => (
                        <React.Fragment key={bit}>
                          {i > 0 && <span className="hc-meta-sep" aria-hidden="true">·</span>}
                          <span>{bit}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>

                  <div className="hc-list-row__actions">
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<Pencil size={13} strokeWidth={1.6} />}
                      onClick={() => openEdit(sec)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="icon"
                      className={isActive ? 'sn-btn--icon-warning' : 'sn-btn--icon-success'}
                      loading={busyKey === `status_${sec._id}`}
                      title={isActive ? 'Hide section' : 'Show section'}
                      onClick={() => handleToggleSection(sec)}
                      icon={
                        isActive
                          ? <EyeOff size={15} strokeWidth={1.5} />
                          : <Eye size={15} strokeWidth={1.5} />
                      }
                    />
                    <Button
                      variant="icon"
                      className="sn-btn--icon-danger"
                      loading={busyKey === `del_${sec._id}`}
                      title="Delete section"
                      onClick={() => handleDeleteSection(sec)}
                      icon={<Trash2 size={15} strokeWidth={1.5} />}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};

export default HomeCarousels;
