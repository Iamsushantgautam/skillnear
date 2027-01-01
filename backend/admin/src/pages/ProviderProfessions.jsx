import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  Link2,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Modal from '../components/Modal';
import StatusBadge from '../components/StatusBadge';
import { EmptyState, ErrorBanner, NoticeBanner } from '../components/Feedback';
import { FieldError, clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../components/FormField';
import { LoadingBoundary, SkeletonTableRows } from '../components/Skeleton';
import { confirmAction, showToast } from '../components/DialogProvider';

const ICON_OPTIONS = [
  { value: 'wrench', label: 'Wrench' },
  { value: 'zap', label: 'Electrical' },
  { value: 'hammer', label: 'Hammer' },
  { value: 'paintbrush', label: 'Painting' },
  { value: 'sparkles', label: 'Cleaning / Beauty' },
  { value: 'scissors', label: 'Salon' },
  { value: 'heart', label: 'Wellness' },
  { value: 'thermometer', label: 'Cooling / Fridge' },
  { value: 'disc', label: 'Laundry / Washer' },
  { value: 'wind', label: 'AC / Airflow' },
  { value: 'tv', label: 'TV / Electronics' },
  { value: 'droplets', label: 'RO / Water' },
  { value: 'flame', label: 'Geyser / Heating' },
  { value: 'cpu', label: 'Generator / Power' },
];

const toSlug = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const emptyForm = () => ({
  _id: null,
  name: '',
  slug: '',
  description: '',
  icon: 'wrench',
  isActive: true,
});

const ProviderProfessions = () => {
  const { user } = useAuthStore();
  const [professions, setProfessions] = useState([]);
  const [warnings, setWarnings] = useState({
    unmappedActiveServicesCount: 0,
    unmappedActiveLeavesCount: 0,
    unmappedActiveServices: [],
    rolesWithoutProvidersCount: 0,
  });
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Add/Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  // Mapping modal
  const [mappingRole, setMappingRole] = useState(null);
  const [mappedIds, setMappedIds] = useState([]);
  const [mappingSearch, setMappingSearch] = useState('');
  const [mappingSaving, setMappingSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profRes, srvRes] = await Promise.all([
        api.get('/api/admin/professions'),
        api.get('/api/admin/catalog/services'),
      ]);
      setProfessions(Array.isArray(profRes.data?.professions) ? profRes.data.professions : []);
      setWarnings(
        profRes.data?.warnings || {
          unmappedActiveServicesCount: 0,
          unmappedActiveLeavesCount: 0,
          unmappedActiveServices: [],
          rolesWithoutProvidersCount: 0,
        }
      );
      setServices(
        Array.isArray(srvRes.data?.services)
          ? srvRes.data.services.filter((s) => s.businessType !== 'shop')
          : []
      );
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load provider professions.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) loadData();
  }, [user, loadData]);

  const filtered = useMemo(() => {
    return professions.filter((p) => {
      if (statusFilter === 'active' && p.isActive === false) return false;
      if (statusFilter === 'inactive' && p.isActive !== false) return false;
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      return (
        p.name?.toLowerCase().includes(q) ||
        p.slug?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q)
      );
    });
  }, [professions, statusFilter, searchTerm]);

  const activeCount = useMemo(
    () => professions.filter((p) => p.isActive !== false).length,
    [professions]
  );
  const canReorder = statusFilter === 'all' && !searchTerm.trim();

  const openCreate = () => {
    setForm(emptyForm());
    setSlugTouched(false);
    setFormError('');
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (role) => {
    setForm({
      _id: role._id,
      name: role.name || '',
      slug: role.slug || '',
      description: role.description || '',
      icon: role.icon || 'wrench',
      isActive: role.isActive !== false,
    });
    setSlugTouched(true);
    setFormError('');
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = form.name.trim();
    const cleanSlug = toSlug(form.slug || cleanName);
    const nextErrs = {};
    if (cleanName.length < 2) nextErrs.name = 'Profession name must be at least 2 characters.';
    if (cleanSlug.length < 2) nextErrs.slug = 'Enter a valid unique slug.';
    if (Object.keys(nextErrs).length > 0) {
      setFieldErrors(nextErrs);
      focusFirstInvalidField(nextErrs, { name: 'prof-name', slug: 'prof-slug' });
      return;
    }

    setSaving(true);
    setFormError('');
    setFieldErrors({});
    try {
      const payload = {
        name: cleanName,
        slug: cleanSlug,
        description: form.description.trim(),
        icon: form.icon || 'wrench',
        isActive: Boolean(form.isActive),
      };
      if (form._id) {
        await api.put(`/api/admin/professions/${form._id}`, payload);
        showToast({ message: `Updated "${payload.name}".`, tone: 'success' });
      } else {
        await api.post('/api/admin/professions', payload);
        showToast({ message: `Created "${payload.name}".`, tone: 'success' });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Unable to save profession.',
        messageMatchers: [
          { field: 'slug', pattern: /slug/i },
          { field: 'name', pattern: /name|already exists/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setFormError(mapped.formError);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (role) => {
    const nextActive = role.isActive === false;
    setBusyKey(`status_${role._id}`);
    setError('');
    try {
      await api.put(`/api/admin/professions/${role._id}/status`, { isActive: nextActive });
      setNotice(`${role.name} ${nextActive ? 'activated' : 'deactivated'}.`);
      await loadData();
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.code === 'IMPACT_CONFIRMATION_REQUIRED') {
        const impact = err.response.data.impact || {};
        const confirmed = await confirmAction({
          title: `Disable "${role.name}"?`,
          message: err.response.data.message,
          consequences: `${impact.approvedProviderCount || 0} approved provider(s) and ${impact.totalServiceRefs || 0} service mapping(s) reference this role. Historical bookings and invoices stay preserved.`,
          tone: 'danger',
          confirmLabel: 'Disable role',
        });
        if (confirmed) {
          try {
            await api.put(`/api/admin/professions/${role._id}/status`, {
              isActive: false,
              confirmImpact: true,
            });
            showToast({ message: `Disabled "${role.name}".`, tone: 'success' });
            await loadData();
          } catch (confirmErr) {
            const msg = formatAdminApiError(confirmErr, 'Unable to disable profession.');
            setError(msg);
            showToast({ message: msg, tone: 'error' });
          }
        }
      } else {
        const msg = formatAdminApiError(err, 'Unable to update role status.');
        setError(msg);
        showToast({ message: msg, tone: 'error' });
      }
    } finally {
      setBusyKey('');
    }
  };

  const handleDelete = async (role) => {
    const confirmed = await confirmAction({
      title: `Delete "${role.name}"?`,
      message: 'Only unused professions with zero provider, service, or application references can be deleted.',
      tone: 'danger',
      confirmLabel: 'Delete role',
    });
    if (!confirmed) return;
    setBusyKey(`del_${role._id}`);
    setError('');
    try {
      await api.delete(`/api/admin/professions/${role._id}`);
      showToast({ message: `Deleted "${role.name}".`, tone: 'success' });
      await loadData();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Cannot delete referenced profession.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const handleMove = async (idx, dir) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= professions.length) return;
    const reordered = [...professions];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    const items = reordered.map((r, i) => ({ id: r._id, sortOrder: i }));
    setBusyKey('reorder');
    try {
      await api.put('/api/admin/professions/reorder', { items });
      setProfessions(reordered.map((r, i) => ({ ...r, sortOrder: i })));
      setNotice('Profession order saved.');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Failed to reorder professions.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setBusyKey('');
    }
  };

  const openMappings = (role) => {
    setMappingRole(role);
    setMappedIds(Array.isArray(role.mappedServiceIds) ? role.mappedServiceIds : []);
    setMappingSearch('');
  };

  const handleSaveMappings = async () => {
    if (!mappingRole || mappingSaving) return;
    setMappingSaving(true);
    try {
      await api.put(`/api/admin/professions/${mappingRole._id}/services`, {
        serviceIds: mappedIds,
      });
      showToast({ message: `Updated service mappings for ${mappingRole.name}.`, tone: 'success' });
      setMappingRole(null);
      await loadData();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Unable to save service mappings.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setMappingSaving(false);
    }
  };

  const filteredServicesForMapping = useMemo(() => {
    const q = mappingSearch.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (s) =>
        s.title?.toLowerCase().includes(q) ||
        s.category?.toLowerCase().includes(q)
    );
  }, [services, mappingSearch]);

  return (
    <div className="page-stack">
      <PageHeader
        title="Provider Roles"
        description="Manage dynamic business professions independent of customer service categories. Used for provider onboarding, skill approval, and dispatch eligibility."
        actions={
          <Button
            variant="primary"
            icon={<Plus size={16} strokeWidth={1.6} />}
            onClick={openCreate}
          >
            Add Role
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={loadData} />}
      {notice && <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />}

      <section className="metric-strip" aria-label="Profession totals">
        <div className="metric-item">
          <span className="metric-item__label">Total roles</span>
          <span className="metric-item__value">{loading ? '—' : professions.length}</span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Active roles</span>
          <span className="metric-item__value metric-item__value--success">
            {loading ? '—' : activeCount}
          </span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Unmapped active items</span>
          <span
            className={`metric-item__value${
              warnings.unmappedActiveLeavesCount > 0 ? ' metric-item__value--warning' : ''
            }`}
          >
            {loading ? '—' : warnings.unmappedActiveLeavesCount}
          </span>
        </div>
        <div className="metric-item">
          <span className="metric-item__label">Roles with 0 providers</span>
          <span
            className={`metric-item__value${
              warnings.rolesWithoutProvidersCount > 0 ? ' metric-item__value--warning' : ''
            }`}
          >
            {loading ? '—' : warnings.rolesWithoutProvidersCount}
          </span>
        </div>
      </section>

      {warnings.unmappedActiveServicesCount > 0 && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 12,
            background: '#f5f5f5',
            border: '1px solid #e2e3e6',
            fontSize: 13,
            color: '#202020',
          }}
        >
          <AlertTriangle size={16} strokeWidth={1.7} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <div>
            <strong>{warnings.unmappedActiveServicesCount} active service(s) have unmapped items:</strong>{' '}
            {warnings.unmappedActiveServices
              .slice(0, 6)
              .map((s) => `${s.title} (${s.unmappedLeaves.length})`)
              .join(', ')}
            {warnings.unmappedActiveServices.length > 6 ? '…' : ''}. Map them to at least one active role in Catalog or using Manage mappings below so customers can book them.
          </div>
        </div>
      )}

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Profession status filter">
            {[
              { value: 'all', label: 'All', count: professions.length },
              { value: 'active', label: 'Active', count: activeCount },
              { value: 'inactive', label: 'Inactive', count: professions.length - activeCount },
            ].map((tab) => (
              <Button
                key={tab.value}
                variant="tab"
                role="tab"
                aria-selected={statusFilter === tab.value}
                active={statusFilter === tab.value}
                count={tab.count}
                onClick={() => setStatusFilter(tab.value)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="search-wrap">
            <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
            <label htmlFor="prof-search" className="visually-hidden">Search roles</label>
            <input
              id="prof-search"
              type="search"
              placeholder="Search role name or slug"
              className="input-field input-field--search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <LoadingBoundary loading label="Loading professions…" className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Role</th>
                  <th>Providers</th>
                  <th>Services</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows columns={6} rows={6} />
              </tbody>
            </table>
          </LoadingBoundary>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<UserCheck size={28} strokeWidth={1.5} />}
            title="No matching provider roles"
            description="Add a profession role to classify providers and control service dispatch eligibility."
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Role</th>
                  <th>Providers</th>
                  <th>Services</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((role, idx) => (
                  <tr key={role._id}>
                    <td data-label="Order">
                      <div className="order-controls">
                        <span className="num text-muted">{role.sortOrder ?? idx}</span>
                        {canReorder && (
                          <>
                            <Button
                              variant="icon"
                              title="Move up"
                              disabled={idx === 0 || busyKey === 'reorder'}
                              onClick={() => handleMove(idx, -1)}
                              icon={<ArrowUp size={14} strokeWidth={1.5} />}
                            />
                            <Button
                              variant="icon"
                              title="Move down"
                              disabled={idx === filtered.length - 1 || busyKey === 'reorder'}
                              onClick={() => handleMove(idx, 1)}
                              icon={<ArrowDown size={14} strokeWidth={1.5} />}
                            />
                          </>
                        )}
                      </div>
                    </td>
                    <td className="cell-primary">
                      <div className="entity-cell__text">
                        <span className="entity-cell__title">
                          {role.name}
                          {role.hasZeroProviders && (
                            <span
                              className="sn-status sn-status--warning"
                              style={{ marginLeft: 8, verticalAlign: 'middle' }}
                            >
                              No providers
                            </span>
                          )}
                        </span>
                        <span className="entity-cell__sub">
                          {role.slug}
                          {role.description ? ` · ${role.description}` : ''}
                        </span>
                      </div>
                    </td>
                    <td data-label="Providers" className="num">
                      {role.approvedProviderCount || 0} approved
                      {role.pendingProviderCount > 0 && (
                        <span className="entity-cell__sub"> · {role.pendingProviderCount} pending</span>
                      )}
                    </td>
                    <td data-label="Services" className="num">
                      {role.serviceCount || 0} group{role.serviceCount === 1 ? '' : 's'}
                    </td>
                    <td data-label="Status">
                      <StatusBadge
                        status={role.isActive !== false ? 'active' : 'hidden'}
                        label={role.isActive !== false ? 'Active' : 'Inactive'}
                      />
                    </td>
                    <td data-label="Actions" className="is-right">
                      <div className="row-actions">
                        <Button
                          variant="icon"
                          title="Manage service mappings"
                          onClick={() => openMappings(role)}
                          icon={<Link2 size={15} strokeWidth={1.5} />}
                        />
                        <Button
                          variant="icon"
                          title="Edit role"
                          onClick={() => openEdit(role)}
                          icon={<Pencil size={15} strokeWidth={1.5} />}
                        />
                        <Button
                          variant="icon"
                          className={role.isActive !== false ? 'sn-btn--icon-warning' : 'sn-btn--icon-success'}
                          loading={busyKey === `status_${role._id}`}
                          title={role.isActive !== false ? 'Disable role' : 'Enable role'}
                          onClick={() => handleToggleStatus(role)}
                          icon={
                            role.isActive !== false
                              ? <EyeOff size={15} strokeWidth={1.5} />
                              : <Eye size={15} strokeWidth={1.5} />
                          }
                        />
                        <Button
                          variant="icon"
                          className="sn-btn--icon-danger"
                          loading={busyKey === `del_${role._id}`}
                          title="Delete unreferenced role"
                          onClick={() => handleDelete(role)}
                          icon={<Trash2 size={15} strokeWidth={1.5} />}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen && (
        <Modal
          title={form._id ? `Edit ${form.name || 'role'}` : 'Add Provider Role'}
          onClose={() => setModalOpen(false)}
          size="md"
        >
          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }} noValidate>
            {formError && <ErrorBanner message={formError} />}

            <div className="form-grid-2">
              <div className="form-field">
                <label htmlFor="prof-name" className="form-label">Profession name *</label>
                <input
                  id="prof-name"
                  className={`input-field${fieldErrors.name ? ' is-invalid' : ''}`}
                  value={form.name}
                  placeholder="e.g. Solar Panel Technician"
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      name,
                      slug: slugTouched ? prev.slug : toSlug(name),
                    }));
                    setFieldErrors((prev) => clearFieldError(prev, 'name'));
                  }}
                />
                <FieldError error={fieldErrors.name} />
              </div>

              <div className="form-field">
                <label htmlFor="prof-slug" className="form-label">Unique slug *</label>
                <input
                  id="prof-slug"
                  className={`input-field${fieldErrors.slug ? ' is-invalid' : ''}`}
                  value={form.slug}
                  placeholder="e.g. solar-panel-technician"
                  onChange={(e) => {
                    setSlugTouched(true);
                    setForm((prev) => ({ ...prev, slug: toSlug(e.target.value) }));
                    setFieldErrors((prev) => clearFieldError(prev, 'slug'));
                  }}
                />
                <FieldError error={fieldErrors.slug} />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="prof-icon" className="form-label">Icon</label>
              <Dropdown
                id="prof-icon"
                value={form.icon}
                options={ICON_OPTIONS}
                onChange={(val) => setForm((prev) => ({ ...prev, icon: val }))}
              />
            </div>

            <div className="form-field">
              <label htmlFor="prof-desc" className="form-label">Description</label>
              <textarea
                id="prof-desc"
                rows={3}
                className="input-field catalog-textarea"
                placeholder="Describe what types of services this profession covers"
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
              <Button variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                {form._id ? 'Save role' : 'Create role'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {mappingRole && (
        <Modal
          title={`Service mappings · ${mappingRole.name}`}
          onClose={() => setMappingRole(null)}
          size="md"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="cat-editor__section-desc" style={{ margin: 0 }}>
              Select catalog service groups that accept <strong>{mappingRole.name}</strong>. Sub-service and variant overrides can be configured individually inside Catalog → Edit Service.
            </p>
            <input
              type="search"
              className="input-field"
              placeholder="Filter services by title or category"
              value={mappingSearch}
              onChange={(e) => setMappingSearch(e.target.value)}
            />
            <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filteredServicesForMapping.map((srv) => {
                const checked = mappedIds.includes(String(srv._id));
                return (
                  <label
                    key={srv._id}
                    className="checkbox-row"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      border: '1px solid #e2e3e6',
                      background: checked ? '#f5f5f5' : '#ffffff',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const sid = String(srv._id);
                        setMappedIds((prev) =>
                          prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
                        );
                      }}
                    />
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <strong style={{ fontSize: 13 }}>{srv.title}</strong>
                      <span style={{ fontSize: 11.5, color: '#666970' }}>
                        {srv.categoryId?.name || srv.category}
                        {srv.isConsultation ? ' · Consultation' : ''}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6 }}>
              <span className="text-small" style={{ color: '#666970' }}>
                {mappedIds.length} service group{mappedIds.length === 1 ? '' : 's'} selected
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button variant="secondary" onClick={() => setMappingRole(null)}>Cancel</Button>
                <Button variant="primary" loading={mappingSaving} onClick={handleSaveMappings}>
                  Save mappings
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default ProviderProfessions;
