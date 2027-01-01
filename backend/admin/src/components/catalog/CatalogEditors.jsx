import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Image as ImageIcon,
} from 'lucide-react';
import PageHeader from '../PageHeader';
import Button from '../Button';
import Dropdown from '../Dropdown';
import StatusBadge from '../StatusBadge';
import { ErrorBanner } from '../Feedback';
import { FieldError, FormErrorSummary } from '../FormField';
import { CatalogMediaPair, CatalogImageSlotPair } from './CatalogMediaField';
import api from '../../utils/api';

const formatShortPrice = (value) => {
  const num = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(num)) {
    return '';
  }
  return `₹${num.toLocaleString('en-IN')}`;
};

export const CategoryEditorPage = ({
  form,
  setForm,
  slugTouched,
  setSlugTouched,
  toSlug,
  saving,
  error,
  fieldErrors = {},
  onClearFieldError,
  onSave,
  onCancel,
  onUpload,
  onError,
}) => (
  <div className="cat-editor animate-fade-in">
    <PageHeader
      title={form._id ? `Edit ${form.name || 'category'}` : 'New category'}
      description="Configure category details, display ordering, and primary plus secondary cover images."
      back={
        <button type="button" className="cat-editor__back" onClick={onCancel}>
          <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>Back to Catalog</span>
        </button>
      }
      actions={
        <StatusBadge
          status={form.isActive ? 'active' : 'hidden'}
          label={form.isActive ? 'Active' : 'Disabled'}
        />
      }
    />

    <form onSubmit={onSave} className="cat-editor__form" noValidate>
      {error && <ErrorBanner message={error} />}

      <section className="cat-editor__section">
        <div className="cat-editor__section-head">
          <h2 className="cat-editor__section-title">Basic details</h2>
          <p className="cat-editor__section-desc">
            Name and URL slug used across customer navigation and provider onboarding.
          </p>
        </div>

        <div className="cat-editor__fields">
          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="cat-name" className="form-label">
                Category name<span className="sn-field-required" aria-hidden="true"> *</span>
              </label>
              <input
                id="cat-name"
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'cat-name-err' : undefined}
                className={`input-field${fieldErrors.name ? ' is-invalid' : ''}`}
                value={form.name}
                required
                placeholder="e.g. Plumbing"
                onChange={(e) => {
                  const name = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name,
                    slug: slugTouched ? prev.slug : toSlug(name),
                  }));
                  onClearFieldError?.('name');
                  if (!slugTouched) onClearFieldError?.('slug');
                }}
              />
              <FieldError id="cat-name-err" error={fieldErrors.name} />
            </div>

            <div className="form-field">
              <label htmlFor="cat-slug" className="form-label">
                Unique slug<span className="sn-field-required" aria-hidden="true"> *</span>
              </label>
              <input
                id="cat-slug"
                aria-invalid={Boolean(fieldErrors.slug)}
                aria-describedby={fieldErrors.slug ? 'cat-slug-err' : undefined}
                className={`input-field${fieldErrors.slug ? ' is-invalid' : ''}`}
                value={form.slug}
                required
                placeholder="e.g. plumbing"
                onChange={(e) => {
                  setSlugTouched(true);
                  setForm((prev) => ({ ...prev, slug: toSlug(e.target.value) }));
                  onClearFieldError?.('slug');
                }}
              />
              <FieldError id="cat-slug-err" error={fieldErrors.slug} />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="cat-desc" className="form-label">Short description</label>
            <textarea
              id="cat-desc"
              rows={3}
              className="input-field catalog-textarea"
              placeholder="Briefly describe what services belong in this category"
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
          </div>

          <div className="form-grid-2">
            <div className="form-field">
              <label htmlFor="cat-order" className="form-label">Display order</label>
              <input
                id="cat-order"
                type="number"
                aria-invalid={Boolean(fieldErrors.displayOrder)}
                aria-describedby={fieldErrors.displayOrder ? 'cat-order-err' : undefined}
                className={`input-field num${fieldErrors.displayOrder ? ' is-invalid' : ''}`}
                value={form.displayOrder}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, displayOrder: e.target.value }));
                  onClearFieldError?.('displayOrder');
                }}
              />
              <FieldError id="cat-order-err" error={fieldErrors.displayOrder} />
            </div>

            <div className="form-field" style={{ justifyContent: 'flex-end' }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(form.isActive)}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                />
                <span>Active (visible to customers &amp; providers)</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <section className="cat-editor__section">
        <div className="cat-editor__section-head">
          <h2 className="cat-editor__section-title">Cover images</h2>
          <p className="cat-editor__section-desc">
            Add a primary icon/image and a secondary cover banner.
          </p>
        </div>

        <div className="cat-editor__fields">
          <CatalogMediaPair
            idPrefix="cat-img"
            primaryLabel="Primary image / icon"
            secondaryLabel="Secondary cover image"
            primaryValue={form.image}
            secondaryValue={form.secondaryImage}
            primaryError={fieldErrors.image}
            secondaryError={fieldErrors.secondaryImage}
            onPrimaryChange={(url) => {
              setForm((prev) => ({ ...prev, image: url }));
              onClearFieldError?.('image');
            }}
            onSecondaryChange={(url) => {
              setForm((prev) => ({ ...prev, secondaryImage: url }));
              onClearFieldError?.('secondaryImage');
            }}
            onUpload={onUpload}
            onError={onError}
            hint="Accepts https:// URLs, relative web paths (e.g. /images/salon.webp), or Upload."
          />
        </div>
      </section>

      <div className="cat-editor__bar">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
          <FormErrorSummary
            error={error}
            fieldErrors={fieldErrors}
            fieldLabels={{
              name: 'Category name',
              slug: 'Unique slug',
              displayOrder: 'Display order',
              image: 'Primary image',
              secondaryImage: 'Secondary cover image',
            }}
          />
          <span className="cat-editor__bar-meta">
            {form._id ? 'Changes apply to the live catalog upon saving.' : 'New category appears in the catalog list immediately.'}
          </span>
        </div>
        <div className="cat-editor__bar-actions">
          <Button variant="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {form._id ? 'Save changes' : 'Create category'}
          </Button>
        </div>
      </div>
    </form>
  </div>
);

export const ServiceEditorPage = ({
  form,
  setForm,
  categories,
  professions = [],
  existingServices = [],
  saving,
  error,
  fieldErrors = {},
  onClearFieldError,
  onSave,
  onCancel,
  onEditExistingConsultation,
  onUpload,
  onError,
  onAddSubService,
  onUpdateSubService,
  onRemoveSubService,
  onAddVariant,
  onUpdateVariant,
  onRemoveVariant,
  onManageDetails = null,
}) => {
  const [expandedSubs, setExpandedSubs] = useState({});
  const [expandedVarMedia, setExpandedVarMedia] = useState({});
  const [reachPreview, setReachPreview] = useState(null);
  const [showAllRoles, setShowAllRoles] = useState(false);

  const isConsultMode = Boolean(form.isConsultation);

  // Derive active roles relevant to the selected category from existing services in that category
  const categoryRelevantProfIds = new Set();
  if (form.categoryId && Array.isArray(existingServices)) {
    for (const s of existingServices) {
      if (!s || s.businessType === 'shop' || s.isActive === false) continue;
      if (String(s.categoryId?._id || s.categoryId || '') !== String(form.categoryId)) continue;
      for (const pid of Array.isArray(s.eligibleProfessionIds) ? s.eligibleProfessionIds : []) {
        categoryRelevantProfIds.add(String(pid?._id || pid));
      }
      for (const sub of Array.isArray(s.subServices) ? s.subServices : []) {
        for (const pid of Array.isArray(sub.eligibleProfessionIds) ? sub.eligibleProfessionIds : []) {
          categoryRelevantProfIds.add(String(pid?._id || pid));
        }
        for (const v of Array.isArray(sub.variants) ? sub.variants : []) {
          for (const pid of Array.isArray(v.eligibleProfessionIds) ? v.eligibleProfessionIds : []) {
            categoryRelevantProfIds.add(String(pid?._id || pid));
          }
        }
      }
    }
  }
  const hasCategoryRelevantRoles = categoryRelevantProfIds.size > 0;
  const selectedProfIdSet = new Set(
    (Array.isArray(form.eligibleProfessionIds) ? form.eligibleProfessionIds : []).map(String)
  );
  const shouldFilterToCategoryRoles =
    isConsultMode && hasCategoryRelevantRoles && !showAllRoles;

  const profOptions = professions
    .filter((p) => {
      if (!p) return false;
      const pid = String(p._id);
      if (selectedProfIdSet.has(pid)) return true;
      if (p.isActive === false) return false;
      if (shouldFilterToCategoryRoles && !categoryRelevantProfIds.has(pid)) return false;
      return true;
    })
    .map((p) => ({
      value: String(p._id),
      label: `${p.name}${p.isActive === false ? ' (Inactive)' : ''}`,
    }));
  const profNameById = new Map(professions.map((p) => [String(p._id), p.name]));
  const formatProfNames = (ids = []) => {
    const names = (Array.isArray(ids) ? ids : []).map((id) => profNameById.get(String(id))).filter(Boolean);
    return names.length > 0 ? names.join(', ') : 'None mapped';
  };
  const parseSkillText = (val) =>
    String(val || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

  useEffect(() => {
    if (!form._id) {
      setReachPreview(null);
      return undefined;
    }
    let active = true;
    api
      .get(`/api/admin/catalog/services/${encodeURIComponent(form._id)}/profession-preview`)
      .then(({ data }) => {
        if (active) setReachPreview(data);
      })
      .catch(() => {
        if (active) setReachPreview(null);
      });
    return () => {
      active = false;
    };
  }, [form._id]);

  const subs = form.subServices || [];
  const totalVariants = subs.reduce((acc, s) => acc + (s.variants?.length || 0), 0);
  const selectedCategory = categories.find((c) => String(c._id) === String(form.categoryId));
  const duplicateConsultation = isConsultMode
    ? existingServices.find(
        (s) =>
          s.isConsultation &&
          String(s.categoryId?._id || s.categoryId || '') === String(form.categoryId || '') &&
          String(s._id) !== String(form._id || '')
      )
    : null;

  // Reset accordion state when switching to a different service
  useEffect(() => {
    setExpandedSubs(subs.length === 1 ? { 0: true } : {});
    setExpandedVarMedia({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form._id]);

  // Auto-expand any sub-service / variant media panel that has a validation error
  useEffect(() => {
    const keys = Object.keys(fieldErrors || {});
    if (keys.length === 0) return;
    const nextSubs = {};
    const nextVarMedia = {};
    for (const k of keys) {
      const subVar = /^subServices\.(\d+)\.variants\.(\d+)\.(image|secondaryImage)/.exec(k);
      if (subVar) {
        nextSubs[Number(subVar[1])] = true;
        nextVarMedia[`${subVar[1]}-${subVar[2]}`] = true;
        continue;
      }
      const subAny = /^subServices\.(\d+)\./.exec(k);
      if (subAny) nextSubs[Number(subAny[1])] = true;
    }
    if (Object.keys(nextSubs).length > 0) {
      setExpandedSubs((prev) => ({ ...prev, ...nextSubs }));
    }
    if (Object.keys(nextVarMedia).length > 0) {
      setExpandedVarMedia((prev) => ({ ...prev, ...nextVarMedia }));
    }
  }, [fieldErrors]);

  const toggleSub = (idx) =>
    setExpandedSubs((prev) => ({ ...prev, [idx]: !prev[idx] }));

  const toggleVarMedia = (key) =>
    setExpandedVarMedia((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleAddSubAndExpand = () => {
    const nextIdx = subs.length;
    onAddSubService();
    setExpandedSubs((prev) => ({ ...prev, [nextIdx]: true }));
  };

  return (
    <div className="cat-editor animate-fade-in">
      <PageHeader
        title={
          isConsultMode
            ? (form._id ? `Edit ${form.title || 'consultation'}` : 'Add Consultation')
            : (form._id ? `Edit ${form.title || 'service'}` : 'New catalog service')
        }
        description={
          isConsultMode
            ? `${selectedCategory ? `${selectedCategory.name} · ` : ''}Standalone bookable consultation service shown at the end of Select a Service.`
            : selectedCategory
              ? `${selectedCategory.name} · manage details, cover images, sub-services, and variants.`
              : 'Manage service details, pricing, cover images, sub-services, and variants.'
        }
        back={
          <button type="button" className="cat-editor__back" onClick={onCancel}>
            <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to Catalog</span>
          </button>
        }
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {form._id && subs.length === 0 && onManageDetails && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onManageDetails(form._id, 'base')}
              >
                Manage Details
              </Button>
            )}
            <StatusBadge
              status={form.isActive ? 'active' : 'hidden'}
              label={form.isActive ? 'Active' : 'Inactive'}
            />
          </div>
        }
      />

      <form onSubmit={onSave} className="cat-editor__form" noValidate>
        {error && <ErrorBanner message={error} />}

        {/* 1. Basic details */}
        <section className="cat-editor__section">
          <div className="cat-editor__section-head">
            <h2 className="cat-editor__section-title">Service details</h2>
            <p className="cat-editor__section-desc">
              Link to a parent category and write a clear description.
            </p>
          </div>

          <div className="cat-editor__fields">
            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="srv-category" className="form-label">
                  Category<span className="sn-field-required" aria-hidden="true"> *</span>
                </label>
                <Dropdown
                  id="srv-category"
                  value={form.categoryId}
                  error={fieldErrors.categoryId}
                  placeholder="Select category"
                  onChange={(val) => {
                    setForm((prev) => ({ ...prev, categoryId: val }));
                    onClearFieldError?.('categoryId');
                  }}
                  options={categories.map((cat) => ({
                    value: String(cat._id),
                    label: `${cat.name}${cat.isActive === false ? ' (Disabled)' : ''}`,
                  }))}
                />
              </div>

              <div className="form-field">
                <label htmlFor="srv-title" className="form-label">
                  {isConsultMode ? 'Consultation title' : 'Service name'}
                  <span className="sn-field-required" aria-hidden="true"> *</span>
                </label>
                <input
                  id="srv-title"
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? 'srv-title-err' : undefined}
                  className={`input-field${fieldErrors.title ? ' is-invalid' : ''}`}
                  required
                  placeholder={isConsultMode ? 'e.g. Plumber Consultation' : 'e.g. Bath Fittings or Threading'}
                  value={form.title}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, title: e.target.value }));
                    onClearFieldError?.('title');
                  }}
                />
                <FieldError id="srv-title-err" error={fieldErrors.title} />
              </div>
            </div>

            {isConsultMode && duplicateConsultation && (
              <div
                className="form-field"
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--color-paper-2)',
                }}
              >
                <span className="text-small" style={{ color: 'var(--color-ink-2)' }}>
                  {selectedCategory?.name || 'This category'} already has a consultation (&ldquo;{duplicateConsultation.title}&rdquo;).
                </span>
                {typeof onEditExistingConsultation === 'function' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => onEditExistingConsultation(duplicateConsultation)}
                  >
                    Edit existing consultation
                  </Button>
                )}
              </div>
            )}

            {isConsultMode && (
              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="srv-fee-covers" className="form-label">
                    What the consultation fee covers
                  </label>
                  <input
                    id="srv-fee-covers"
                    className="input-field"
                    maxLength={500}
                    placeholder="e.g. On-site assessment, fault diagnosis, and repair quote before work begins"
                    value={form.consultationFeeCovers || ''}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, consultationFeeCovers: e.target.value }))
                    }
                  />
                </div>

                <div className="form-field">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <label htmlFor="srv-consult-professions" className="form-label" style={{ margin: 0 }}>
                      Eligible Provider Roles
                    </label>
                    {hasCategoryRelevantRoles && (
                      <button
                        type="button"
                        onClick={() => setShowAllRoles((v) => !v)}
                        style={{
                          border: 0,
                          background: 'transparent',
                          padding: 0,
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#202020',
                          textDecoration: 'underline',
                          cursor: 'pointer',
                        }}
                      >
                        {showAllRoles ? 'Filter by category' : 'Show all active roles'}
                      </button>
                    )}
                  </div>
                  <Dropdown
                    id="srv-consult-professions"
                    multiple
                    error={fieldErrors.eligibleProfessionIds}
                    value={Array.isArray(form.eligibleProfessionIds) ? form.eligibleProfessionIds : []}
                    placeholder={profOptions.length === 0 ? 'Add roles in Provider Roles first' : 'Select one or more eligible roles'}
                    options={profOptions}
                    onChange={(vals) => {
                      setForm((prev) => ({
                        ...prev,
                        eligibleProfessionIds: Array.isArray(vals) ? vals : [],
                      }));
                      onClearFieldError?.('eligibleProfessionIds');
                    }}
                  />
                  <span className="text-small" style={{ color: '#666970' }}>
                    {selectedProfIdSet.size > 0
                      ? `Mapped: ${formatProfNames(form.eligibleProfessionIds)}`
                      : 'Select at least one role so this consultation is not marked Unmapped.'}
                  </span>
                </div>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="srv-desc" className="form-label">
                Description<span className="sn-field-required" aria-hidden="true"> *</span>
              </label>
              <textarea
                id="srv-desc"
                rows={3}
                required
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? 'srv-desc-err' : undefined}
                className={`input-field catalog-textarea${fieldErrors.description ? ' is-invalid' : ''}`}
                placeholder={
                  isConsultMode
                    ? 'On-site visit to assess the requirement\nExplains additional work and quote before work begins'
                    : 'Explain what is included in this service'
                }
                value={form.description}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, description: e.target.value }));
                  onClearFieldError?.('description');
                }}
              />
              <FieldError id="srv-desc-err" error={fieldErrors.description} />
            </div>
          </div>
        </section>

        {/* 2. Pricing & display */}
        <section className="cat-editor__section">
          <div className="cat-editor__section-head">
            <h2 className="cat-editor__section-title">Pricing &amp; schedule</h2>
            <p className="cat-editor__section-desc">
              Optional base price when sub-services carry individual INR rates.
            </p>
          </div>

          <div className="cat-editor__fields">
            <div className="cat-editor__grid-4">
              <div className="form-field">
                <label htmlFor="srv-price" className="form-label">
                  Base price (INR)
                  {subs.length === 0 && (
                    <span className="sn-field-required" aria-hidden="true"> *</span>
                  )}
                </label>
                <input
                  id="srv-price"
                  type="number"
                  min="0"
                  step="1"
                  aria-invalid={Boolean(fieldErrors.price)}
                  aria-describedby={fieldErrors.price ? 'srv-price-err' : undefined}
                  className={`input-field num${fieldErrors.price ? ' is-invalid' : ''}`}
                  required={subs.length === 0}
                  placeholder={subs.length > 0 ? 'Optional' : 'e.g. 299'}
                  value={form.price}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, price: e.target.value }));
                    onClearFieldError?.('price');
                  }}
                />
                <FieldError id="srv-price-err" error={fieldErrors.price} />
              </div>

              <div className="form-field">
                <label htmlFor="srv-price-type" className="form-label">Pricing type</label>
                <Dropdown
                  id="srv-price-type"
                  value={form.priceType}
                  onChange={(val) => setForm((prev) => ({ ...prev, priceType: val }))}
                  options={[
                    { value: 'fixed', label: 'Fixed price' },
                    { value: 'starting_at', label: 'Starting at' },
                    { value: 'hourly', label: 'Hourly' },
                  ]}
                />
              </div>

              <div className="form-field">
                <label htmlFor="srv-duration" className="form-label">Duration</label>
                <input
                  id="srv-duration"
                  className="input-field"
                  placeholder="e.g. 30 min"
                  value={form.duration}
                  onChange={(e) => setForm((prev) => ({ ...prev, duration: e.target.value }))}
                />
              </div>

              <div className="form-field">
                <label htmlFor="srv-unit" className="form-label">Unit</label>
                <input
                  id="srv-unit"
                  className="input-field"
                  placeholder="service"
                  value={form.unit}
                  onChange={(e) => setForm((prev) => ({ ...prev, unit: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="srv-order" className="form-label">Display order</label>
                <input
                  id="srv-order"
                  type="number"
                  aria-invalid={Boolean(fieldErrors.displayOrder)}
                  aria-describedby={fieldErrors.displayOrder ? 'srv-order-err' : undefined}
                  className={`input-field num${fieldErrors.displayOrder ? ' is-invalid' : ''}`}
                  value={form.displayOrder}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, displayOrder: e.target.value }));
                    onClearFieldError?.('displayOrder');
                  }}
                />
                <FieldError id="srv-order-err" error={fieldErrors.displayOrder} />
              </div>

              <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(form.isActive)}
                    onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  />
                  <span>Active (bookable by customers)</span>
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Cover images */}
        <section className="cat-editor__section">
          <div className="cat-editor__section-head">
            <h2 className="cat-editor__section-title">Cover images</h2>
            <p className="cat-editor__section-desc">
              Primary card thumbnail and secondary cover image for this service.
            </p>
          </div>

          <div className="cat-editor__fields">
            <CatalogMediaPair
              idPrefix="srv-img"
              primaryLabel="Primary image"
              secondaryLabel="Secondary cover image"
              primaryValue={form.image}
              secondaryValue={form.secondaryImage}
              primaryError={fieldErrors.image || (fieldErrors.images && !fieldErrors.secondaryImage ? fieldErrors.images : '')}
              secondaryError={fieldErrors.secondaryImage}
              onPrimaryChange={(url) => {
                setForm((prev) => ({ ...prev, image: url }));
                onClearFieldError?.('image');
                onClearFieldError?.('images');
              }}
              onSecondaryChange={(url) => {
                setForm((prev) => ({ ...prev, secondaryImage: url }));
                onClearFieldError?.('secondaryImage');
                onClearFieldError?.('images');
              }}
              onUpload={onUpload}
              onError={onError}
              hint="Accepts https:// URLs, relative web paths (e.g. /images/service.webp), or Upload."
            />
          </div>
        </section>

        {/* 3b. Eligible Provider Professions & Required Skills (for consultations, role selector sits beside details above) */}
        <section className="cat-editor__section">
          <div className="cat-editor__section-head">
            <h2 className="cat-editor__section-title">Provider professions &amp; skills</h2>
            <p className="cat-editor__section-desc">
              Customer categories are for browsing only. Dispatch uses these mapped dynamic professions and optional required skill keys.
            </p>
          </div>

          <div className="cat-editor__fields">
            <div className={isConsultMode ? '' : 'form-grid-2'}>
              {!isConsultMode && (
                <div className="form-field">
                  <label htmlFor="srv-professions" className="form-label">
                    Eligible professions (group default)
                  </label>
                  <Dropdown
                    id="srv-professions"
                    multiple
                    error={fieldErrors.eligibleProfessionIds}
                    value={Array.isArray(form.eligibleProfessionIds) ? form.eligibleProfessionIds : []}
                    placeholder={profOptions.length === 0 ? 'Add roles in Provider Roles first' : 'Select one or more professions'}
                    options={profOptions}
                    onChange={(vals) => {
                      setForm((prev) => ({
                        ...prev,
                        eligibleProfessionIds: Array.isArray(vals) ? vals : [],
                      }));
                      onClearFieldError?.('eligibleProfessionIds');
                    }}
                  />
                </div>
              )}

              <div className="form-field">
                <label htmlFor="srv-skills" className="form-label">
                  Required skill keys (optional, comma-separated)
                </label>
                <input
                  id="srv-skills"
                  className="input-field"
                  placeholder="e.g. tv-pcb-repair, ro-membrane"
                  value={Array.isArray(form.requiredSkillKeys) ? form.requiredSkillKeys.join(', ') : ''}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      requiredSkillKeys: parseSkillText(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            {reachPreview && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: 'var(--color-paper)',
                  border: '1px solid var(--color-rule)',
                  fontSize: 12.5,
                  color: 'var(--color-ink)',
                }}
              >
                <strong>Dispatch reach:</strong>{' '}
                {reachPreview.eligibleProviderCount || 0} approved provider(s) across{' '}
                {(() => {
                  const previewNames =
                    selectedProfIdSet.size > 0
                      ? Array.from(selectedProfIdSet)
                          .map((id) => profNameById.get(id))
                          .filter(Boolean)
                      : (reachPreview.reachableProfessions || []).map((p) => p.name);
                  return previewNames.length > 0 ? previewNames.join(', ') : 'no active roles';
                })()}
                {selectedProfIdSet.size === 0 && reachPreview.summary?.hasUnmappedActiveItems && (
                  <span style={{ color: 'var(--color-warning)', fontWeight: 600 }}>
                    {' '}· {reachPreview.summary.unmappedLeaves.length} unmapped active item(s)
                  </span>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 4. Sub-services & Nested Variants (hidden for standalone consultations unless legacy rows exist) */}
        {(!isConsultMode || subs.length > 0) && (
        <section className="cat-editor__section cat-editor__section--stack">
          <div className="sub-section-head">
            <div>
              <h2 className="cat-editor__section-title">Sub-services &amp; variants</h2>
              <p className="cat-editor__section-desc">
                {subs.length} {subs.length === 1 ? 'sub-service' : 'sub-services'}
                {totalVariants > 0 ? ` · ${totalVariants} ${totalVariants === 1 ? 'variant' : 'variants'}` : ''}
                {' · '}click any row to expand fields, images, and variants.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus size={14} strokeWidth={1.75} />}
              onClick={handleAddSubAndExpand}
            >
              Add sub-service
            </Button>
          </div>

          {fieldErrors.subServices && (
            <ErrorBanner message={fieldErrors.subServices} />
          )}

          {subs.length === 0 ? (
            <div className="sub-empty">
              No sub-services yet. Add one to offer nested options, or rely on the base price above.
            </div>
          ) : (
            <div className="sub-accordion">
              {subs.map((sub, sIdx) => {
                const isOpen = Boolean(expandedSubs[sIdx]);
                const vars = sub.variants || [];
                const priceSummary =
                  vars.length > 0
                    ? `${vars.length} ${vars.length === 1 ? 'variant' : 'variants'}`
                    : formatShortPrice(sub.price) || 'No price';
                const imgCount = [sub.image, sub.secondaryImage].filter((x) => String(x || '').trim()).length;

                return (
                  <div
                    key={sub._id || `sub-${sIdx}`}
                    className={`sub-accordion__item${isOpen ? ' is-open' : ''}`}
                  >
                    <div className="sub-accordion__summary">
                      <button
                        type="button"
                        className="sub-accordion__toggle"
                        aria-expanded={isOpen}
                        onClick={() => toggleSub(sIdx)}
                      >
                        <CatalogImageSlotPair
                          primaryValue={sub.image}
                          secondaryValue={sub.secondaryImage}
                        />

                        <span className="sub-accordion__main">
                          <span className="sub-accordion__title">
                            {sub.title || `Untitled sub-service #${sIdx + 1}`}
                          </span>
                          <span className="sub-accordion__meta">
                            <span className="num">{priceSummary}</span>
                            <span>· {imgCount}/2 images</span>
                          </span>
                        </span>
                      </button>

                      <div className="sub-accordion__actions">
                        <StatusBadge
                          status={sub.isActive ? 'active' : 'hidden'}
                          label={sub.isActive ? 'Active' : 'Off'}
                        />
                        {form._id && sub._id && onManageDetails ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            title="Manage Service Details"
                            onClick={() => onManageDetails(form._id, sub._id)}
                          >
                            Manage Details
                          </Button>
                        ) : (
                          onManageDetails && (
                            <span className="sub-accordion__save-hint">
                              Save first to edit details
                            </span>
                          )
                        )}
                        <Button
                          variant="icon"
                          title={isOpen ? 'Collapse sub-service' : 'Expand sub-service'}
                          onClick={() => toggleSub(sIdx)}
                          icon={
                            isOpen
                              ? <ChevronUp size={16} strokeWidth={1.6} />
                              : <ChevronDown size={16} strokeWidth={1.6} />
                          }
                        />
                        <Button
                          variant="icon"
                          className="sn-btn--icon-danger"
                          title="Remove sub-service"
                          onClick={() => onRemoveSubService(sIdx)}
                          icon={<Trash2 size={14} strokeWidth={1.5} />}
                        />
                      </div>
                    </div>

                    {isOpen && (
                      <div className="sub-accordion__body">
                        <div className="sub-fields-grid">
                          <div className="form-field">
                            <label htmlFor={`sub-${sIdx}-title`} className="form-label">
                              Sub-service title<span className="sn-field-required" aria-hidden="true"> *</span>
                            </label>
                            <input
                              id={`sub-${sIdx}-title`}
                              aria-invalid={Boolean(fieldErrors[`subServices.${sIdx}.title`])}
                              className={`input-field${fieldErrors[`subServices.${sIdx}.title`] ? ' is-invalid' : ''}`}
                              placeholder="e.g. Shower Installation"
                              value={sub.title}
                              onChange={(e) => {
                                onUpdateSubService(sIdx, 'title', e.target.value);
                                onClearFieldError?.(`subServices.${sIdx}.title`);
                                onClearFieldError?.('subServices');
                              }}
                            />
                            <FieldError error={fieldErrors[`subServices.${sIdx}.title`]} />
                          </div>

                          <div className="form-field">
                            <label htmlFor={`sub-${sIdx}-price`} className="form-label">
                              Price (INR)
                            </label>
                            <input
                              id={`sub-${sIdx}-price`}
                              type="number"
                              min="0"
                              step="1"
                              aria-invalid={Boolean(fieldErrors[`subServices.${sIdx}.price`])}
                              className={`input-field num${fieldErrors[`subServices.${sIdx}.price`] ? ' is-invalid' : ''}`}
                              placeholder={vars.length > 0 ? 'Optional' : 'e.g. 148'}
                              value={sub.price}
                              onChange={(e) => {
                                onUpdateSubService(sIdx, 'price', e.target.value);
                                onClearFieldError?.(`subServices.${sIdx}.price`);
                                onClearFieldError?.('subServices');
                                onClearFieldError?.('price');
                              }}
                            />
                            <FieldError error={fieldErrors[`subServices.${sIdx}.price`]} />
                          </div>

                          <div className="form-field sub-fields-grid__toggle">
                            <label className="checkbox-row">
                              <input
                                type="checkbox"
                                checked={Boolean(sub.isActive)}
                                onChange={(e) => onUpdateSubService(sIdx, 'isActive', e.target.checked)}
                              />
                              <span>Active</span>
                            </label>
                          </div>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`sub-${sIdx}-desc`} className="form-label">
                            Description (one bullet point per line)
                          </label>
                          <textarea
                            id={`sub-${sIdx}-desc`}
                            rows={2}
                            className="input-field catalog-textarea"
                            placeholder={'Small fittings such as towel hanger or shelves\nDrilling and wall mounting included'}
                            value={sub.description || ''}
                            onChange={(e) => onUpdateSubService(sIdx, 'description', e.target.value)}
                          />
                        </div>

                        <CatalogMediaPair
                          idPrefix={`sub-${sIdx}-img`}
                          primaryLabel="Primary image"
                          secondaryLabel="Secondary cover image"
                          primaryValue={sub.image}
                          secondaryValue={sub.secondaryImage}
                          primaryError={fieldErrors[`subServices.${sIdx}.image`]}
                          secondaryError={fieldErrors[`subServices.${sIdx}.secondaryImage`]}
                          onPrimaryChange={(url) => {
                            onUpdateSubService(sIdx, 'image', url);
                            onClearFieldError?.(`subServices.${sIdx}.image`);
                          }}
                          onSecondaryChange={(url) => {
                            onUpdateSubService(sIdx, 'secondaryImage', url);
                            onClearFieldError?.(`subServices.${sIdx}.secondaryImage`);
                          }}
                          onUpload={onUpload}
                          onError={onError}
                        />

                        <div
                          style={{
                            padding: 12,
                            borderRadius: 12,
                            background: 'var(--color-paper)',
                            border: '1px solid var(--color-rule)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <label className="checkbox-row checkbox-row--compact">
                            <input
                              type="checkbox"
                              checked={Boolean(sub.professionOverride)}
                              onChange={(e) => {
                                const next = e.target.checked;
                                onUpdateSubService(sIdx, 'professionOverride', next);
                                if (next && (!sub.eligibleProfessionIds || sub.eligibleProfessionIds.length === 0)) {
                                  onUpdateSubService(sIdx, 'eligibleProfessionIds', [...(form.eligibleProfessionIds || [])]);
                                }
                              }}
                            />
                            <span>
                              Override group professions{' '}
                              {!sub.professionOverride && (
                                <span style={{ color: '#666970', fontWeight: 400 }}>
                                  (Inherited: {formatProfNames(form.eligibleProfessionIds)})
                                </span>
                              )}
                            </span>
                          </label>
                          {sub.professionOverride && (
                            <div className="form-grid-2">
                              <Dropdown
                                multiple
                                ariaLabel={`Sub-service ${sIdx + 1} professions`}
                                placeholder="Select professions"
                                value={Array.isArray(sub.eligibleProfessionIds) ? sub.eligibleProfessionIds : []}
                                options={profOptions}
                                onChange={(vals) =>
                                  onUpdateSubService(sIdx, 'eligibleProfessionIds', Array.isArray(vals) ? vals : [])
                                }
                              />
                              <input
                                className="input-field"
                                placeholder="Required skill keys (comma-separated)"
                                value={Array.isArray(sub.requiredSkillKeys) ? sub.requiredSkillKeys.join(', ') : ''}
                                onChange={(e) =>
                                  onUpdateSubService(sIdx, 'requiredSkillKeys', parseSkillText(e.target.value))
                                }
                              />
                            </div>
                          )}
                        </div>

                        <div className="nested-variants">
                          <div className="nested-variants__head">
                            <span className="nested-variants__title">
                              Variants ({vars.length})
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<Plus size={13} strokeWidth={1.75} />}
                              onClick={() => onAddVariant(sIdx)}
                            >
                              Add variant
                            </Button>
                          </div>

                          {vars.length > 0 && (
                            <div className="nested-variants__list">
                              {vars.map((v, vIdx) => {
                                const mediaKey = `${sIdx}-${vIdx}`;
                                const mediaOpen = Boolean(expandedVarMedia[mediaKey]);
                                const vImgCount = [v.image, v.secondaryImage].filter((x) =>
                                  String(x || '').trim()
                                ).length;

                                return (
                                  <div key={v._id || `nv-${vIdx}`} className="nested-variant-item">
                                    <div className="nested-variant-row">
                                      <div className="nested-variant-title-cell">
                                        <CatalogImageSlotPair
                                          primaryValue={v.image}
                                          secondaryValue={v.secondaryImage}
                                        />
                                        <input
                                          id={`sub-${sIdx}-var-${vIdx}-title`}
                                          aria-invalid={Boolean(fieldErrors[`subServices.${sIdx}.variants.${vIdx}.title`])}
                                          className={`input-field${fieldErrors[`subServices.${sIdx}.variants.${vIdx}.title`] ? ' is-invalid' : ''}`}
                                          placeholder="Variant title (e.g. Ceiling Mounted)"
                                          aria-label={`Variant ${vIdx + 1} title`}
                                          value={v.title}
                                          onChange={(e) => {
                                            onUpdateVariant(sIdx, vIdx, 'title', e.target.value);
                                            onClearFieldError?.(`subServices.${sIdx}.variants.${vIdx}.title`);
                                            onClearFieldError?.('subServices');
                                          }}
                                        />
                                      </div>
                                      <input
                                        id={`sub-${sIdx}-var-${vIdx}-price`}
                                        type="number"
                                        min="0"
                                        step="1"
                                        aria-invalid={Boolean(fieldErrors[`subServices.${sIdx}.variants.${vIdx}.price`])}
                                        className={`input-field num${fieldErrors[`subServices.${sIdx}.variants.${vIdx}.price`] ? ' is-invalid' : ''}`}
                                        placeholder="Price (INR)"
                                        aria-label={`Variant ${vIdx + 1} price`}
                                        value={v.price}
                                        onChange={(e) => {
                                          onUpdateVariant(sIdx, vIdx, 'price', e.target.value);
                                          onClearFieldError?.(`subServices.${sIdx}.variants.${vIdx}.price`);
                                          onClearFieldError?.('subServices');
                                          onClearFieldError?.('price');
                                        }}
                                      />
                                      <div className="nested-variant-row__actions">
                                        <label className="checkbox-row checkbox-row--compact">
                                          <input
                                            type="checkbox"
                                            checked={Boolean(v.isActive)}
                                            onChange={(e) =>
                                              onUpdateVariant(sIdx, vIdx, 'isActive', e.target.checked)
                                            }
                                          />
                                          <span>Active</span>
                                        </label>
                                        <button
                                          type="button"
                                          className={`nested-variant-media-btn${
                                            mediaOpen ? ' is-open' : ''
                                          }`}
                                          aria-expanded={mediaOpen}
                                          onClick={() => toggleVarMedia(mediaKey)}
                                        >
                                          <ImageIcon size={13} strokeWidth={1.6} aria-hidden="true" />
                                          <span>{vImgCount}/2</span>
                                        </button>
                                        <Button
                                          variant="icon"
                                          className="sn-btn--icon-danger"
                                          title="Remove variant"
                                          onClick={() => onRemoveVariant(sIdx, vIdx)}
                                          icon={<Trash2 size={14} strokeWidth={1.5} />}
                                        />
                                      </div>
                                    </div>

                                    {(fieldErrors[`subServices.${sIdx}.variants.${vIdx}.title`] ||
                                      fieldErrors[`subServices.${sIdx}.variants.${vIdx}.price`]) && (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
                                        <FieldError error={fieldErrors[`subServices.${sIdx}.variants.${vIdx}.title`]} />
                                        <FieldError error={fieldErrors[`subServices.${sIdx}.variants.${vIdx}.price`]} />
                                      </div>
                                    )}

                                    <textarea
                                      rows={2}
                                      className="input-field catalog-textarea nested-variant-desc"
                                      placeholder={'Description points (one per line)\ne.g. Ceiling-mounted rain shower installation'}
                                      aria-label={`Variant ${vIdx + 1} description`}
                                      value={v.description || ''}
                                      onChange={(e) =>
                                        onUpdateVariant(sIdx, vIdx, 'description', e.target.value)
                                      }
                                    />

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                                      <label className="checkbox-row checkbox-row--compact">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(v.professionOverride)}
                                          onChange={(e) => {
                                            const next = e.target.checked;
                                            onUpdateVariant(sIdx, vIdx, 'professionOverride', next);
                                            if (next && (!v.eligibleProfessionIds || v.eligibleProfessionIds.length === 0)) {
                                              const parentIds = sub.professionOverride
                                                ? sub.eligibleProfessionIds
                                                : form.eligibleProfessionIds;
                                              onUpdateVariant(sIdx, vIdx, 'eligibleProfessionIds', [...(parentIds || [])]);
                                            }
                                          }}
                                        />
                                        <span style={{ fontSize: 12 }}>
                                          Override professions{' '}
                                          {!v.professionOverride && (
                                            <span style={{ color: '#666970' }}>
                                              (Inherited: {formatProfNames(sub.professionOverride ? sub.eligibleProfessionIds : form.eligibleProfessionIds)})
                                            </span>
                                          )}
                                        </span>
                                      </label>
                                      {v.professionOverride && (
                                        <div className="form-grid-2">
                                          <Dropdown
                                            multiple
                                            ariaLabel={`Variant ${vIdx + 1} professions`}
                                            placeholder="Select professions"
                                            value={Array.isArray(v.eligibleProfessionIds) ? v.eligibleProfessionIds : []}
                                            options={profOptions}
                                            onChange={(vals) =>
                                              onUpdateVariant(sIdx, vIdx, 'eligibleProfessionIds', Array.isArray(vals) ? vals : [])
                                            }
                                          />
                                          <input
                                            className="input-field"
                                            placeholder="Required skill keys (comma-separated)"
                                            value={Array.isArray(v.requiredSkillKeys) ? v.requiredSkillKeys.join(', ') : ''}
                                            onChange={(e) =>
                                              onUpdateVariant(sIdx, vIdx, 'requiredSkillKeys', parseSkillText(e.target.value))
                                            }
                                          />
                                        </div>
                                      )}
                                    </div>

                                    {mediaOpen && (
                                      <div className="nested-variant-media">
                                        <CatalogMediaPair
                                          idPrefix={`sub-${sIdx}-var-${vIdx}-img`}
                                          primaryLabel="Primary image"
                                          secondaryLabel="Secondary cover image"
                                          primaryValue={v.image}
                                          secondaryValue={v.secondaryImage}
                                          primaryError={fieldErrors[`subServices.${sIdx}.variants.${vIdx}.image`]}
                                          secondaryError={fieldErrors[`subServices.${sIdx}.variants.${vIdx}.secondaryImage`]}
                                          onPrimaryChange={(url) => {
                                            onUpdateVariant(sIdx, vIdx, 'image', url);
                                            onClearFieldError?.(`subServices.${sIdx}.variants.${vIdx}.image`);
                                          }}
                                          onSecondaryChange={(url) => {
                                            onUpdateVariant(sIdx, vIdx, 'secondaryImage', url);
                                            onClearFieldError?.(`subServices.${sIdx}.variants.${vIdx}.secondaryImage`);
                                          }}
                                          onUpload={onUpload}
                                          onError={onError}
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}

        <div className="cat-editor__bar">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <FormErrorSummary
              error={error}
              fieldErrors={fieldErrors}
              fieldLabels={{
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
              }}
            />
            <span className="cat-editor__bar-meta">
              {isConsultMode && subs.length === 0
                ? 'Standalone consultation service'
                : `${subs.length} ${subs.length === 1 ? 'sub-service' : 'sub-services'}${totalVariants > 0 ? ` · ${totalVariants} ${totalVariants === 1 ? 'variant' : 'variants'}` : ''}`}
            </span>
          </div>
          <div className="cat-editor__bar-actions">
            <Button variant="secondary" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={Boolean(isConsultMode && duplicateConsultation)}>
              {form._id
                ? 'Save changes'
                : isConsultMode
                  ? 'Create consultation'
                  : 'Create service'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};
