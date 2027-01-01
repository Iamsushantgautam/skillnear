import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { Plus, Trash2, Save, Pencil, Check, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../utils/api';
import useAuthStore from '../../../store/useAuthStore';
import Button from '../../ui/Button';
import StatusBadge from '../shared/StatusBadge';
import EmptyState from '../../ui/EmptyState';
import Dropdown from '../../ui/Dropdown';
import { FieldError } from '../../ui/FormField';
import { clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../../utils/formErrors';
import { formatMoney } from '../../../utils/serviceOptions';
import { extractServiceHierarchy } from '../../../utils/homeCatalog';
import '../../../provider-app/ProviderServicesPricing.css';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DEFAULT_SCHEDULE = DAYS.map((_, idx) => ({
  dayOfWeek: idx,
  isAvailable: idx !== 0,
  startHour: idx === 6 ? '10:00' : '09:00',
  endHour: idx === 6 ? '18:00' : '19:00',
}));

const DesktopHourlyOfferingsTab = ({
  user,
  sharedCategories = null,
  categoryServicesCacheRef = null,
  sectionMode = 'all',
  mobileLayout = false,
}) => {
  const updateUserInfo = useAuthStore((s) => s.updateUserInfo);
  const localCacheRef = useRef(new Map());
  const servicesCacheRef = categoryServicesCacheRef || localCacheRef;

  const [offerings, setOfferings] = useState([]);
  const [categories, setCategories] = useState(
    Array.isArray(sharedCategories) ? sharedCategories : []
  );
  const [categoryServices, setCategoryServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [loading, setLoading] = useState(sectionMode !== 'schedule');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [editingRateId, setEditingRateId] = useState('');
  const [editingRateVal, setEditingRateVal] = useState('');
  const [editingRateError, setEditingRateError] = useState('');
  const [offeringErrors, setOfferingErrors] = useState({});
  const [offeringFormError, setOfferingFormError] = useState('');

  const [categoryId, setCategoryId] = useState(() => {
    if (Array.isArray(sharedCategories) && sharedCategories[0]) {
      return sharedCategories[0]._id || sharedCategories[0].categoryId || '';
    }
    return '';
  });
  const [selectedServiceKey, setSelectedServiceKey] = useState('');
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [hourlyRate, setHourlyRate] = useState('350');
  const [minMins, setMinMins] = useState('60');
  const [description, setDescription] = useState('');

  const [enabledModes, setEnabledModes] = useState(
    Array.isArray(user?.providerDetails?.enabledBookingModes) &&
      user.providerDetails.enabledBookingModes.length > 0
      ? user.providerDetails.enabledBookingModes
      : ['FIXED_PRICE', 'HOURLY_PROVIDER']
  );
  const [profileVisible, setProfileVisible] = useState(user?.providerDetails?.profileVisible !== false);
  const [experienceYears, setExperienceYears] = useState(String(user?.providerDetails?.experienceYears || 0));
  const [skillsText, setSkillsText] = useState((user?.providerDetails?.skills || []).join(', '));
  const [areasText, setAreasText] = useState((user?.providerDetails?.serviceAreas || []).join(', '));
  const [schedule, setSchedule] = useState(
    Array.isArray(user?.providerDetails?.weeklySchedule) && user.providerDetails.weeklySchedule.length > 0
      ? user.providerDetails.weeklySchedule
      : DEFAULT_SCHEDULE
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const showRates = sectionMode === 'all' || sectionMode === 'rates';
  const showSchedule = sectionMode === 'all' || sectionMode === 'schedule';
  const useMobileCards = sectionMode !== 'all' || mobileLayout;

  useEffect(() => {
    if (Array.isArray(sharedCategories)) {
      setCategories(sharedCategories);
      if (sharedCategories[0]) {
        setCategoryId((prev) => prev || sharedCategories[0].categoryRefId || sharedCategories[0]._id || sharedCategories[0].categoryId || '');
      }
    }
  }, [sharedCategories]);

  const loadData = useCallback(async () => {
    if (!showRates) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (Array.isArray(sharedCategories)) {
        const offRes = await api.get('/api/provider/offerings');
        setOfferings(Array.isArray(offRes.data?.offerings) ? offRes.data.offerings : []);
      } else {
        const [offRes, catRes] = await Promise.all([
          api.get('/api/provider/offerings'),
          api.get('/api/catalog/categories?includeEmpty=true'),
        ]);
        const nextOfferings = Array.isArray(offRes.data?.offerings) ? offRes.data.offerings : [];
        const nextCats = Array.isArray(catRes.data?.categories) ? catRes.data.categories : [];
        setOfferings(nextOfferings);
        setCategories(nextCats);
        if (nextCats[0]) setCategoryId((prev) => prev || nextCats[0].categoryRefId || nextCats[0]._id || nextCats[0].categoryId || '');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Unable to load hourly offerings.');
    } finally {
      setLoading(false);
    }
  }, [showRates, sharedCategories]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Load real DB services & variants whenever the selected category changes (with shared cache)
  useEffect(() => {
    if (!showRates || !categoryId || categories.length === 0) {
      setCategoryServices([]);
      setSelectedServiceKey('');
      setSelectedVariantId('');
      return undefined;
    }
    const cat = categories.find(
      (c) => String(c.categoryRefId || c._id || c.categoryId) === String(categoryId)
    );
    const catLookup = String(cat?.slug || categoryId);
    if (servicesCacheRef.current.has(catLookup)) {
      setCategoryServices(servicesCacheRef.current.get(catLookup));
      setSelectedServiceKey('');
      setSelectedVariantId('');
      setServicesLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    setServicesLoading(true);
    api
      .get(`/api/catalog/categories/${encodeURIComponent(catLookup)}`, {
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(data?.services) ? data.services : [];
        servicesCacheRef.current.set(catLookup, list);
        setCategoryServices(list);
        setSelectedServiceKey('');
        setSelectedVariantId('');
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setCategoryServices([]);
        setSelectedServiceKey('');
        setSelectedVariantId('');
      })
      .finally(() => {
        if (!controller.signal.aborted) setServicesLoading(false);
      });
    return () => controller.abort();
  }, [showRates, categoryId, categories, servicesCacheRef]);

  // Flatten DB Service groups → sub-services (or top-level service) + their variants
  const serviceOptions = useMemo(() => {
    const groups = [];
    for (const srv of categoryServices) {
      const groupId = String(srv._id || '');
      const groupTitle = srv.title || 'Services';
      const hierarchy = extractServiceHierarchy(srv);
      if (hierarchy.subServices.length > 0) {
        const items = hierarchy.subServices.map((sub) => {
          const subId = String(sub._id || sub.slug || sub.title);
          const variants = (Array.isArray(sub.variants) ? sub.variants : []).map((v, vIdx) => ({
            id: String(v._id || v.variantId || v.slug || `var-${vIdx}`),
            label: v.title || v.name || 'Variant',
          }));
          return {
            key: `${groupId}::${subId}`,
            serviceGroupId: groupId,
            subServiceId: subId,
            label: sub.title || 'Service',
            groupTitle,
            variants,
          };
        });
        groups.push({ groupId, groupTitle, items });
      } else {
        const legacyVariants = (Array.isArray(hierarchy.legacyVariants) ? hierarchy.legacyVariants : []).map((v, vIdx) => ({
          id: String(v._id || v.slug || `var-${vIdx}`),
          label: v.title || v.name || 'Variant',
        }));
        groups.push({
          groupId,
          groupTitle,
          items: [
            {
              key: `${groupId}::base`,
              serviceGroupId: groupId,
              subServiceId: '',
              label: srv.title || 'Service',
              groupTitle,
              variants: legacyVariants,
            },
          ],
        });
      }
    }
    return groups;
  }, [categoryServices]);

  const flatServiceOptions = useMemo(
    () => serviceOptions.flatMap((g) => g.items),
    [serviceOptions]
  );

  const selectedService = useMemo(
    () => flatServiceOptions.find((o) => o.key === selectedServiceKey) || null,
    [flatServiceOptions, selectedServiceKey]
  );

  const availableVariants = useMemo(
    () => selectedService?.variants || [],
    [selectedService]
  );
  const selectedVariant = useMemo(
    () => availableVariants.find((v) => v.id === selectedVariantId) || null,
    [availableVariants, selectedVariantId]
  );

  const lockedCategoryId = useMemo(() => {
    const activeOff = offerings.find((o) => o?.isActive !== false && o?.categoryId);
    if (activeOff) {
      return String(activeOff.categoryId?._id || activeOff.categoryId);
    }
    const approvedCat = user?.providerDetails?.selectedCategoryIds?.[0];
    return approvedCat ? String(approvedCat) : '';
  }, [offerings, user?.providerDetails?.selectedCategoryIds]);

  const effectiveCategoryId = lockedCategoryId || categoryId;

  useEffect(() => {
    if (lockedCategoryId && categoryId !== lockedCategoryId) {
      setCategoryId(lockedCategoryId);
    }
  }, [lockedCategoryId, categoryId]);

  const handleAddOffering = async (e) => {
    e.preventDefault();
    const numericRate = Number(hourlyRate);
    const nextErrors = {};
    if (!effectiveCategoryId) {
      nextErrors.categoryId = 'Select a category.';
    } else if (lockedCategoryId && String(effectiveCategoryId) !== lockedCategoryId) {
      nextErrors.categoryId = 'A provider account can offer services in one category only.';
    }
    if (!selectedService) {
      nextErrors.serviceKey = 'Select a service.';
    }
    if (availableVariants.length > 0 && !selectedVariant) {
      nextErrors.variantId = 'Select a variant for this service.';
    }
    if (!Number.isFinite(numericRate) || numericRate < 50) {
      nextErrors.hourlyRate = 'Enter an hourly rate of at least ₹50.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setOfferingErrors(nextErrors);
      setOfferingFormError('');
      focusFirstInvalidField(nextErrors, {
        categoryId: 'po-cat',
        serviceKey: 'po-title',
        variantId: 'po-variant',
        hourlyRate: 'po-rate',
      });
      return;
    }
    setOfferingErrors({});
    setOfferingFormError('');
    const derivedTitle = selectedVariant
      ? `${selectedService.label} – ${selectedVariant.label}`
      : selectedService.label;

    setSaving(true);
    try {
      const { data } = await api.post('/api/provider/offerings', {
        categoryId: effectiveCategoryId,
        serviceGroupId: selectedService.serviceGroupId || undefined,
        subServiceId: selectedService.subServiceId || '',
        variantId: selectedVariant ? selectedVariant.id : '',
        title: derivedTitle,
        description: description.trim(),
        hourlyRate: numericRate,
        minimumBookingMinutes: Number(minMins) || 60,
        bookingIncrementMinutes: 60,
        supportedLocations: ['Lucknow'],
      });
      if (data?.offering) {
        setOfferings((prev) => [data.offering, ...prev]);
      } else {
        await loadData();
      }
      toast.success('Hourly offering added.');
      setSelectedServiceKey('');
      setSelectedVariantId('');
      setDescription('');
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not add offering.',
        messageMatchers: [
          { field: 'categoryId', pattern: /category/i },
          { field: 'variantId', pattern: /variant/i },
          { field: 'serviceKey', pattern: /service/i },
          { field: 'hourlyRate', pattern: /rate|hourly/i },
        ],
      });
      setOfferingErrors(mapped.fieldErrors);
      setOfferingFormError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, {
          categoryId: 'po-cat',
          serviceKey: 'po-title',
          variantId: 'po-variant',
          hourlyRate: 'po-rate',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOffering = async (off) => {
    setBusyId(off._id);
    try {
      const { data } = await api.put(`/api/provider/offerings/${off._id}`, {
        isActive: !off.isActive,
      });
      setOfferings((prev) =>
        prev.map((item) =>
          item._id === off._id
            ? data?.offering || { ...item, isActive: !off.isActive }
            : item
        )
      );
      toast.success(off.isActive ? 'Offering paused' : 'Offering activated');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update offering.');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveEditedRate = async (off) => {
    const nextRate = Number(editingRateVal);
    if (!Number.isFinite(nextRate) || nextRate < 50) {
      setEditingRateError('Enter an hourly rate of at least ₹50.');
      return;
    }
    setEditingRateError('');
    setBusyId(off._id);
    try {
      const { data } = await api.put(`/api/provider/offerings/${off._id}`, {
        hourlyRate: nextRate,
      });
      setOfferings((prev) =>
        prev.map((item) =>
          item._id === off._id
            ? data?.offering || { ...item, hourlyRate: nextRate }
            : item
        )
      );
      setEditingRateId('');
      setEditingRateVal('');
      setEditingRateError('');
      toast.success('Hourly rate updated.');
    } catch (err) {
      setEditingRateError(err?.response?.data?.message || 'Could not update rate.');
    } finally {
      setBusyId('');
    }
  };

  const handleRemoveOffering = async (id) => {
    setBusyId(id);
    try {
      await api.delete(`/api/provider/offerings/${id}`);
      setOfferings((prev) =>
        prev.map((item) => (item._id === id ? { ...item, isActive: false } : item))
      );
      toast.success('Offering paused/deactivated.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not deactivate offering.');
    } finally {
      setBusyId('');
    }
  };

  const toggleMode = (mode) => {
    setEnabledModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const { data } = await api.put('/api/provider/settings', {
        enabledBookingModes: enabledModes,
        profileVisible,
        experienceYears: Number(experienceYears) || 0,
        skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean),
        serviceAreas: areasText.split(',').map((a) => a.trim()).filter(Boolean),
        weeklySchedule: schedule,
      });
      if (data?.providerDetails && user) {
        updateUserInfo({ ...user, providerDetails: data.providerDetails });
      }
      toast.success('Provider marketplace settings saved.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className={`psp-scope${useMobileCards ? ' psp-scope--compact' : ''} dash-stack`}>
      {showRates && (
        <>
          <section className="dash-section dash-section--bordered" aria-label="Add hourly offering">
            <div>
              <h3 className="dash-section-title">Add hourly rate offering</h3>
              <p className="dash-section-desc">
                Set your own hourly rate for Find a Provider customers. Admin fixed-price catalog rates stay unchanged.
              </p>
            </div>

            <form onSubmit={handleAddOffering} className="dash-stack" style={{ gap: 12 }} noValidate>
              {offeringFormError && <p className="sn-field-error" role="alert">{offeringFormError}</p>}
              <div className="dash-form-grid">
                <div className="dash-field">
                  <label htmlFor="po-cat" className="dash-field__label">Category</label>
                  <Dropdown
                    id="po-cat"
                    value={effectiveCategoryId}
                    disabled={Boolean(lockedCategoryId)}
                    error={offeringErrors.categoryId}
                    onChange={(val) => {
                      setCategoryId(val);
                      setOfferingErrors((prev) => clearFieldError(prev, 'categoryId'));
                    }}
                    options={(lockedCategoryId
                      ? categories.filter((c) => String(c.categoryRefId || c._id || c.categoryId) === lockedCategoryId)
                      : categories
                    ).map((cat) => ({
                      value: String(cat.categoryRefId || cat._id || cat.categoryId),
                      label: cat.name,
                    }))}
                  />
                  {lockedCategoryId && (
                    <span className="sn-field-hint">
                      Locked to your account category (1 category per provider account).
                    </span>
                  )}
                </div>
                <div className="dash-field">
                  <label htmlFor="po-title" className="dash-field__label">Service title</label>
                  <Dropdown
                    id="po-title"
                    value={selectedServiceKey}
                    loading={servicesLoading}
                    disabled={servicesLoading || flatServiceOptions.length === 0}
                    error={offeringErrors.serviceKey}
                    placeholder={
                      servicesLoading
                        ? 'Loading services…'
                        : flatServiceOptions.length === 0
                        ? 'No services in this category'
                        : 'Select a service'
                    }
                    onChange={(val) => {
                      setSelectedServiceKey(val);
                      setSelectedVariantId('');
                      setOfferingErrors((prev) => clearFieldError(clearFieldError(prev, 'serviceKey'), 'variantId'));
                    }}
                    options={serviceOptions.flatMap((grp) =>
                      grp.items.map((item) => ({
                        value: String(item.key),
                        label: item.label,
                        hint: grp.items.length > 1 || grp.items[0]?.label !== grp.groupTitle ? grp.groupTitle : '',
                      }))
                    )}
                  />
                </div>

                {availableVariants.length > 0 && (
                  <div className="dash-field">
                    <label htmlFor="po-variant" className="dash-field__label">Variant</label>
                    <Dropdown
                      id="po-variant"
                      value={selectedVariantId}
                      error={offeringErrors.variantId}
                      placeholder="Select a variant"
                      onChange={(val) => {
                        setSelectedVariantId(val);
                        setOfferingErrors((prev) => clearFieldError(prev, 'variantId'));
                      }}
                      options={availableVariants.map((variant) => ({
                        value: String(variant.id),
                        label: variant.label,
                      }))}
                    />
                  </div>
                )}
                <div className="dash-field">
                  <label htmlFor="po-rate" className="dash-field__label">Hourly rate (₹)</label>
                  <input
                    id="po-rate"
                    type="number"
                    inputMode="numeric"
                    min="50"
                    step="10"
                    aria-invalid={Boolean(offeringErrors.hourlyRate)}
                    aria-describedby={offeringErrors.hourlyRate ? 'po-rate-err' : undefined}
                    className={`dash-input${offeringErrors.hourlyRate ? ' is-invalid' : ''}`}
                    value={hourlyRate}
                    onChange={(e) => {
                      setHourlyRate(e.target.value);
                      setOfferingErrors((prev) => clearFieldError(prev, 'hourlyRate'));
                    }}
                  />
                  <FieldError id="po-rate-err" error={offeringErrors.hourlyRate} />
                </div>
                <div className="dash-field">
                  <label htmlFor="po-min" className="dash-field__label">Minimum duration</label>
                  <Dropdown
                    id="po-min"
                    value={String(minMins)}
                    onChange={(val) => setMinMins(val)}
                    options={[
                      { value: '60', label: '1 hour' },
                      { value: '120', label: '2 hours' },
                      { value: '180', label: '3 hours' },
                    ]}
                  />
                </div>
              </div>

              <div className="dash-field">
                <label htmlFor="po-desc" className="dash-field__label">Description (optional)</label>
                <textarea
                  id="po-desc"
                  rows="2"
                  className="dash-textarea"
                  placeholder="Briefly describe what is included in your hourly work."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="psp-form-footer" style={{ justifyContent: useMobileCards ? 'stretch' : 'flex-start' }}>
                <Button
                  type="submit"
                  variant="primary"
                  size={useMobileCards ? 'md' : 'sm'}
                  loading={saving}
                  icon={<Plus size={15} />}
                >
                  Add offering
                </Button>
              </div>
            </form>
          </section>

          <section className="dash-section dash-section--bordered" aria-label="My hourly offerings">
            <h3 className="dash-section-title">My hourly offerings ({offerings.length})</h3>
            {loading ? (
              <p className="dash-section-desc">Loading…</p>
            ) : offerings.length === 0 ? (
              <EmptyState
                title="No hourly offerings yet"
                description="Add an offering above to appear in Find a Provider search results."
              />
            ) : useMobileCards ? (
              <div className="psp-list">
                {offerings.map((off) => {
                  const isEditing = editingRateId === off._id;
                  const isBusy = busyId === off._id;
                  return (
                    <article key={off._id} className="psp-offering-card">
                      <div className="psp-offering-card__top">
                        <div style={{ minWidth: 0 }}>
                          <h4 className="psp-offering-card__title">{off.title}</h4>
                          <p className="psp-offering-card__meta">
                            {off.categoryId?.name || 'Service'} · Min {off.minimumBookingMinutes || 60} min
                          </p>
                        </div>
                        <span className="psp-offering-card__price">
                          {formatMoney(off.hourlyRate || 0, 'INR')}/hr
                        </span>
                      </div>

                      {isEditing && (
                        <>
                          <div className="psp-inline-edit">
                            <input
                              type="number"
                              inputMode="numeric"
                              min="50"
                              step="10"
                              aria-invalid={Boolean(editingRateError)}
                              aria-describedby={editingRateError ? `psp-rate-err-${off._id}` : undefined}
                              className={`dash-input${editingRateError ? ' is-invalid' : ''}`}
                              aria-label="New hourly rate in INR"
                              value={editingRateVal}
                              onChange={(e) => {
                                setEditingRateVal(e.target.value);
                                if (editingRateError) setEditingRateError('');
                              }}
                            />
                            <Button
                              size="sm"
                              variant="primary"
                              loading={isBusy}
                              icon={<Check size={14} />}
                              onClick={() => handleSaveEditedRate(off)}
                            >
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<X size={14} />}
                              onClick={() => {
                                setEditingRateId('');
                                setEditingRateVal('');
                                setEditingRateError('');
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                          <FieldError id={`psp-rate-err-${off._id}`} error={editingRateError} />
                        </>
                      )}

                      <div className="psp-offering-card__footer">
                        <StatusBadge
                          status={off.isModeratedHidden ? 'error' : off.isActive ? 'active' : 'neutral'}
                          label={off.isModeratedHidden ? 'Hidden' : off.isActive ? 'Active' : 'Paused'}
                        />
                        <div className="psp-offering-card__actions">
                          {!isEditing && (
                            <Button
                              size="sm"
                              variant="outline"
                              icon={<Pencil size={13} />}
                              onClick={() => {
                                setEditingRateId(off._id);
                                setEditingRateVal(String(off.hourlyRate || 0));
                              }}
                            >
                              Rate
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handleToggleOffering(off)}
                          >
                            {off.isActive ? 'Pause' : 'Enable'}
                          </Button>
                          {off.isActive && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={isBusy}
                              aria-label={`Deactivate ${off.title}`}
                              icon={<Trash2 size={13} />}
                              onClick={() => handleRemoveOffering(off._id)}
                            />
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="dash-table-wrap">
                <table className="dash-table">
                  <thead>
                    <tr>
                      <th>Offering</th>
                      <th>Category</th>
                      <th className="is-right">Rate</th>
                      <th>Status</th>
                      <th className="is-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {offerings.map((off) => (
                      <tr key={off._id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{off.title}</div>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                            Min {off.minimumBookingMinutes || 60} min
                          </div>
                        </td>
                        <td>{off.categoryId?.name || '—'}</td>
                        <td className="is-right" style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                          {formatMoney(off.hourlyRate || 0, 'INR')}/hr
                        </td>
                        <td>
                          <StatusBadge
                            status={off.isModeratedHidden ? 'error' : off.isActive ? 'active' : 'neutral'}
                            label={off.isModeratedHidden ? 'Hidden by admin' : off.isActive ? 'Active' : 'Paused'}
                          />
                        </td>
                        <td className="is-right">
                          <div className="dash-page-actions" style={{ justifyContent: 'flex-end' }}>
                            <Button size="sm" variant="outline" disabled={busyId === off._id} onClick={() => handleToggleOffering(off)}>
                              {off.isActive ? 'Pause' : 'Enable'}
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busyId === off._id}
                              icon={<Trash2 size={13} />}
                              onClick={() => handleRemoveOffering(off._id)}
                            >
                              Remove
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {showSchedule && (
        <section className="dash-section dash-section--bordered" aria-label="Availability and booking modes">
          <div>
            <h3 className="dash-section-title">Booking modes &amp; weekly schedule</h3>
            <p className="dash-section-desc">
              Control how customers can book you and when you accept requests.
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: useMobileCards ? 'column' : 'row', flexWrap: 'wrap', gap: useMobileCards ? 4 : 16 }}>
            <label className="checkbox-row checkbox-row--compact">
              <input
                type="checkbox"
                checked={enabledModes.includes('FIXED_PRICE')}
                onChange={() => toggleMode('FIXED_PRICE')}
              />
              <span>Fixed-price auto-match bookings</span>
            </label>
            <label className="checkbox-row checkbox-row--compact">
              <input
                type="checkbox"
                checked={enabledModes.includes('HOURLY_PROVIDER')}
                onChange={() => toggleMode('HOURLY_PROVIDER')}
              />
              <span>Direct hourly bookings</span>
            </label>
            <label className="checkbox-row checkbox-row--compact">
              <input
                type="checkbox"
                checked={profileVisible}
                onChange={(e) => setProfileVisible(e.target.checked)}
              />
              <span>Public profile visible</span>
            </label>
          </div>

          <div className="dash-form-grid">
            <div className="dash-field">
              <label htmlFor="ps-exp" className="dash-field__label">Years of experience</label>
              <input
                id="ps-exp"
                type="number"
                inputMode="numeric"
                min="0"
                max="60"
                className="dash-input"
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
              />
            </div>
            <div className="dash-field">
              <label htmlFor="ps-skills" className="dash-field__label">Skills (comma separated)</label>
              <input
                id="ps-skills"
                className="dash-input"
                placeholder="Tap repair, Leakage, Installation"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
              />
            </div>
            <div className="dash-field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="ps-areas" className="dash-field__label">Service localities (comma separated)</label>
              <input
                id="ps-areas"
                className="dash-input"
                placeholder="Gomti Nagar, Hazratganj, Indira Nagar"
                value={areasText}
                onChange={(e) => setAreasText(e.target.value)}
              />
            </div>
          </div>

          {useMobileCards ? (
            <div className="psp-schedule-list">
              {schedule.map((day, idx) => {
                const isOn = day.isAvailable !== false;
                return (
                  <div key={day.dayOfWeek} className={`psp-day-row${isOn ? '' : ' is-off'}`}>
                    <div className="psp-day-row__head">
                      <label className="psp-day-row__label">
                        <input
                          type="checkbox"
                          checked={isOn}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, isAvailable: e.target.checked } : d))
                            )
                          }
                        />
                        <span>{DAYS[day.dayOfWeek]}</span>
                      </label>
                      <span className="psp-day-row__status">{isOn ? 'Open' : 'Off'}</span>
                    </div>
                    {isOn && (
                      <div className="psp-day-row__times">
                        <input
                          type="time"
                          className="dash-input"
                          aria-label={`${DAYS[day.dayOfWeek]} start time`}
                          value={day.startHour}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, startHour: e.target.value } : d))
                            )
                          }
                        />
                        <input
                          type="time"
                          className="dash-input"
                          aria-label={`${DAYS[day.dayOfWeek]} end time`}
                          value={day.endHour}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, endHour: e.target.value } : d))
                            )
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="dash-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Available</th>
                    <th>Start</th>
                    <th>End</th>
                  </tr>
                </thead>
                <tbody>
                  {schedule.map((day, idx) => (
                    <tr key={day.dayOfWeek}>
                      <td style={{ fontWeight: 500 }}>{DAYS[day.dayOfWeek]}</td>
                      <td>
                        <input
                          type="checkbox"
                          checked={day.isAvailable !== false}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, isAvailable: e.target.checked } : d))
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          className="dash-input"
                          style={{ minHeight: 32, maxWidth: 130 }}
                          value={day.startHour}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, startHour: e.target.value } : d))
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          className="dash-input"
                          style={{ minHeight: 32, maxWidth: 130 }}
                          value={day.endHour}
                          onChange={(e) =>
                            setSchedule((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, endHour: e.target.value } : d))
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="psp-form-footer" style={{ justifyContent: useMobileCards ? 'stretch' : 'flex-start' }}>
            <Button
              variant="primary"
              size={useMobileCards ? 'md' : 'sm'}
              loading={savingSettings}
              icon={<Save size={15} />}
              onClick={handleSaveSettings}
            >
              Save marketplace settings
            </Button>
          </div>
        </section>
      )}
    </div>
  );
};

export default DesktopHourlyOfferingsTab;
