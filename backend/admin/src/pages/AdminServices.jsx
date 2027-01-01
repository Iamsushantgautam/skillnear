import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { confirmAction, showToast } from '../components/DialogProvider';
import { formatDateTime } from '../utils/istTime';
import useAuthStore from '../store/useAuthStore';
import {
  Search,
  CheckCircle,
  XCircle,
  Trash2,
  Briefcase,
  MapPin,
  Tag,
  ChevronDown,
  ChevronUp,
  EyeOff,
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Avatar from '../components/Avatar';
import StatusBadge from '../components/StatusBadge';
import { EmptyState, ErrorBanner } from '../components/Feedback';
import { LoadingBoundary, SkeletonTableRows } from '../components/Skeleton';

const VALID_TABS = ['pending', 'approved', 'all'];

const AdminServices = () => {
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const initialTab = VALID_TABS.includes(searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'pending';
  const [servicesList, setServicesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && VALID_TABS.includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const fetchServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get('/api/admin/services?businessType=service');
      const rows = Array.isArray(data)
        ? data.filter((item) => item?.businessType !== 'shop')
        : [];
      setServicesList(rows);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load services.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) fetchServices();
  }, [user, fetchServices]);

  const handleApprove = async (id) => {
    setActionLoading(`${id}_approve`);
    setActionError(null);
    try {
      await api.put(`/api/admin/services/${id}/approve`, {});
      setServicesList((prev) =>
        prev.map((s) => (s._id === id ? { ...s, isApproved: true, isActive: true } : s))
      );
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not approve listing.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (id) => {
    const target = servicesList.find((s) => s._id === id);
    await confirmAction({
      title: 'Reject listing',
      message: 'This listing will be hidden from the SkillNear marketplace until approved again.',
      targetLabel: target?.title || id,
      tone: 'danger',
      confirmLabel: 'Reject listing',
      onConfirm: async () => {
        setActionLoading(`${id}_reject`);
        setActionError(null);
        try {
          await api.put(`/api/admin/services/${id}/reject`, {});
          setServicesList((prev) =>
            prev.map((s) => (s._id === id ? { ...s, isApproved: false, isActive: false } : s))
          );
          showToast({ message: 'Listing rejected and hidden.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleDelete = async (id) => {
    const target = servicesList.find((s) => s._id === id);
    await confirmAction({
      title: 'Delete listing permanently',
      message: 'Are you sure you want to permanently remove this service listing?',
      targetLabel: target?.title || id,
      consequences: 'This action cannot be undone. The listing will be removed from the marketplace.',
      tone: 'danger',
      confirmLabel: 'Delete permanently',
      onConfirm: async () => {
        setActionLoading(`${id}_delete`);
        setActionError(null);
        try {
          await api.delete(`/api/admin/services/${id}`);
          setServicesList((prev) => prev.filter((s) => s._id !== id));
          showToast({ message: 'Listing deleted permanently.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const pending = servicesList.filter((s) => !s.isApproved);
  const approved = servicesList.filter((s) => s.isApproved);

  const getList = () => {
    let list =
      activeTab === 'pending'
        ? pending
        : activeTab === 'approved'
        ? approved
        : servicesList;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        (s) =>
          s.title?.toLowerCase().includes(q) ||
          s.category?.toLowerCase().includes(q) ||
          s.provider?.name?.toLowerCase().includes(q)
      );
    }
    return list;
  };

  const displayList = getList();

  return (
    <div className="page-stack">
      <PageHeader
        title="Service listings"
        description="Review, publish, and manage provider services."
      />

      {error && <ErrorBanner message={error} onRetry={fetchServices} />}
      {actionError && <ErrorBanner message={actionError} />}

      <section className="metric-strip metric-strip--3" aria-label="Service totals">
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('all')}>
          <span className="metric-item__label">Total listings</span>
          <span className="metric-item__value">{loading ? '—' : servicesList.length}</span>
        </button>
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('pending')}>
          <span className="metric-item__label">Pending review</span>
          <span className={`metric-item__value${pending.length > 0 ? ' metric-item__value--warning' : ''}`}>
            {loading ? '—' : pending.length}
          </span>
        </button>
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('approved')}>
          <span className="metric-item__label">Live on marketplace</span>
          <span className="metric-item__value metric-item__value--success">
            {loading ? '—' : approved.length}
          </span>
        </button>
      </section>

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Service filters">
            {[
              { key: 'pending', label: 'Pending', count: pending.length, alert: pending.length > 0 },
              { key: 'approved', label: 'Approved', count: approved.length },
              { key: 'all', label: 'All', count: servicesList.length },
            ].map((tab) => (
              <Button
                key={tab.key}
                variant="tab"
                role="tab"
                aria-selected={activeTab === tab.key}
                active={activeTab === tab.key}
                count={tab.count}
                countAlert={tab.alert}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="search-wrap">
            <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
            <label htmlFor="services-search" className="visually-hidden">Search services</label>
            <input
              id="services-search"
              type="search"
              placeholder="Search title, category, or provider"
              className="input-field input-field--search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <LoadingBoundary loading label="Loading services…" className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Provider</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows columns={6} rows={6} />
              </tbody>
            </table>
          </LoadingBoundary>
        ) : displayList.length === 0 ? (
          <EmptyState
            icon={<Briefcase size={28} strokeWidth={1.5} />}
            title={activeTab === 'pending' ? 'No services pending review' : 'No matching services'}
            description={
              activeTab === 'pending'
                ? 'All provider submissions have been reviewed.'
                : 'Try another filter or search query.'
            }
          />
        ) : activeTab === 'pending' ? (
          <div className="review-list">
            {displayList.map((s) => (
              <PendingServiceRow
                key={s._id}
                s={s}
                expanded={expandedId === s._id}
                onToggle={() => setExpandedId(expandedId === s._id ? null : s._id)}
                onApprove={handleApprove}
                onReject={handleReject}
                onDelete={handleDelete}
                actionLoading={actionLoading}
              />
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Provider</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayList.map((s) => (
                  <tr key={s._id}>
                    <td className="cell-primary">
                      <div className="entity-cell">
                        {s.images?.[0] ? (
                          <img src={s.images[0]} alt={s.title} width="44" height="44" className="thumb" />
                        ) : (
                          <Avatar name={s.title} size={44} />
                        )}
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{s.title}</span>
                          <span className="entity-cell__sub">{s.priceType}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Provider">
                      <div className="entity-cell">
                        <Avatar src={s.provider?.avatar} name={s.provider?.name || 'Provider'} size={28} radius="full" />
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{s.provider?.name || 'Unknown'}</span>
                          <span className="entity-cell__sub">{s.provider?.email || ''}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Category">{s.category}</td>
                    <td data-label="Price" className="num text-strong">₹{(s.price || 0).toLocaleString('en-IN')}</td>
                    <td data-label="Status">
                      <StatusBadge status={s.isApproved ? 'live' : 'pending'} label={s.isApproved ? 'Live' : 'Pending'} />
                    </td>
                    <td data-label="Actions" className="is-right">
                      <div className="row-actions">
                        {!s.isApproved ? (
                          <Button
                            variant="icon"
                            className="sn-btn--icon-success"
                            loading={actionLoading === `${s._id}_approve`}
                            title="Approve listing"
                            onClick={() => handleApprove(s._id)}
                            icon={<CheckCircle size={16} strokeWidth={1.5} />}
                          />
                        ) : (
                          <Button
                            variant="icon"
                            className="sn-btn--icon-warning"
                            loading={actionLoading === `${s._id}_reject`}
                            title="Revoke approval"
                            onClick={() => handleReject(s._id)}
                            icon={<EyeOff size={16} strokeWidth={1.5} />}
                          />
                        )}
                        <Button
                          variant="icon"
                          className="sn-btn--icon-danger"
                          loading={actionLoading === `${s._id}_delete`}
                          title="Delete listing"
                          onClick={() => handleDelete(s._id)}
                          icon={<Trash2 size={16} strokeWidth={1.5} />}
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
    </div>
  );
};

const PendingServiceRow = ({
  s,
  expanded,
  onToggle,
  onApprove,
  onReject,
  onDelete,
  actionLoading,
}) => {
  const isApproving = actionLoading === `${s._id}_approve`;
  const isRejecting = actionLoading === `${s._id}_reject`;
  const isDeleting = actionLoading === `${s._id}_delete`;

  return (
    <article className="review-row">
      <div className="review-row__head">
        <div className="review-row__identity">
          {s.images?.[0] ? (
            <img src={s.images[0]} alt={s.title} width="56" height="56" className="thumb thumb--lg" />
          ) : (
            <Avatar name={s.title} size={56} />
          )}
          <div className="entity-cell__text">
            <span className="entity-cell__title">{s.title}</span>
            <div className="review-row__meta">
              <span>by {s.provider?.name || 'Unknown'}</span>
              <span className="review-row__meta-item">
                <Tag size={13} strokeWidth={1.5} aria-hidden="true" />
                {s.category}
              </span>
              <span className="num">₹{s.price} / {s.priceType}</span>
              {s.location?.city && (
                <span className="review-row__meta-item">
                  <MapPin size={13} strokeWidth={1.5} aria-hidden="true" />
                  {s.location.city}
                  {s.location.isRemote ? ' (Remote)' : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="review-row__actions">
          <Button
            size="sm"
            variant="success"
            loading={isApproving}
            disabled={isRejecting || isDeleting}
            onClick={() => onApprove(s._id)}
            icon={<CheckCircle size={14} strokeWidth={1.5} />}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            loading={isRejecting}
            disabled={isApproving || isDeleting}
            onClick={() => onReject(s._id)}
            icon={<XCircle size={14} strokeWidth={1.5} />}
          >
            Reject
          </Button>
          <Button
            variant="icon"
            className="sn-btn--icon-danger"
            loading={isDeleting}
            title="Delete listing"
            onClick={() => onDelete(s._id)}
            icon={<Trash2 size={16} strokeWidth={1.5} />}
          />
          <Button
            variant="icon"
            title={expanded ? 'Collapse details' : 'Expand details'}
            aria-expanded={expanded}
            onClick={onToggle}
            icon={expanded ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}
          />
        </div>
      </div>

      {expanded && (
        <div className="review-row__detail">
          <p>{s.description || 'No description provided.'}</p>

          {s.images && s.images.length > 0 && (
            <div className="portfolio-strip">
              {s.images.map((img, idx) => (
                <img
                  key={idx}
                  src={img}
                  alt={`${s.title} ${idx + 1}`}
                  width="88"
                  height="68"
                  onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
                />
              ))}
            </div>
          )}

          <dl className="detail-dl">
            <div>
              <dt>Sub-category</dt>
              <dd>{s.subCategory || '—'}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd className="num">
                {formatDateTime(s.createdAt)}
              </dd>
            </div>
            <div>
              <dt>Provider email</dt>
              <dd>{s.provider?.email || '—'}</dd>
            </div>
          </dl>
        </div>
      )}
    </article>
  );
};

export default AdminServices;
