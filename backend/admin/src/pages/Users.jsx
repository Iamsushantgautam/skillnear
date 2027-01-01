import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { clampPhoneDigits } from '../utils/phone';
import { confirmAction, showToast } from '../components/DialogProvider';
import useAuthStore from '../store/useAuthStore';
import {
  Search,
  Edit,
  Trash2,
  Users as UsersIcon,
  Mail,
  Phone,
  ChevronDown,
  ChevronUp,
  Eye,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Ban,
  CheckCircle,
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Avatar from '../components/Avatar';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import { EmptyState, ErrorBanner, NoticeBanner } from '../components/Feedback';
import {
  FieldError,
  clearFieldError,
  extractApiFieldErrors,
  focusFirstInvalidField,
} from '../components/FormField';
import { LoadingBoundary, SkeletonTableRows } from '../components/Skeleton';

const EMPTY_FORM = { name: '', email: '', role: 'customer', phone: '', password: '' };
const USER_FIELD_IDS = {
  name: 'user-name',
  email: 'user-email',
  phone: 'user-phone',
  role: 'user-role',
  password: 'user-password',
};

const Users = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [usersList, setUsersList] = useState([]);
  const [loading, setLoading] = useState(true);
  const { user: adminUser } = useAuthStore();

  const [editingUser, setEditingUser] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editFormData, setEditFormData] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [expandedCard, setExpandedCard] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [fetchError, setFetchError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const { data } = await api.get('/api/users');
      setUsersList(data);
    } catch (error) {
      setFetchError(formatAdminApiError(error, 'Could not load users.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminUser) fetchUsers();
  }, [adminUser, fetchUsers]);

  const handleApproveProvider = async (userId) => {
    setActionLoading(`${userId}_approve`);
    setFeedback(null);
    try {
      await api.put(`/api/users/${userId}/provider-status`, { isApproved: true });
      await fetchUsers();
    } catch (error) {
      setFeedback({ tone: 'error', message: formatAdminApiError(error, 'Could not approve provider.') });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectProvider = async (userId) => {
    const target = usersList.find((u) => u._id === userId);
    await confirmAction({
      title: 'Reject provider application',
      message: 'This applicant will remain a customer and will not gain provider access.',
      targetLabel: target?.name || userId,
      tone: 'danger',
      confirmLabel: 'Reject provider',
      onConfirm: async () => {
        setActionLoading(`${userId}_reject`);
        setFeedback(null);
        try {
          await api.put(`/api/users/${userId}/provider-status`, { isApproved: false });
          await fetchUsers();
          showToast({ message: 'Provider application rejected.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const toggleBan = async (userId) => {
    setActionLoading(`${userId}_ban`);
    setFeedback(null);
    try {
      await api.put(`/api/admin/users/${userId}/ban`);
      await fetchUsers();
    } catch (error) {
      setFeedback({ tone: 'error', message: formatAdminApiError(error, 'Could not update ban status.') });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteUser = async (userId) => {
    const target = usersList.find((u) => u._id === userId);
    await confirmAction({
      title: 'Delete user permanently',
      message: 'Remove this user account from SkillNear?',
      targetLabel: target?.name || userId,
      consequences: 'This action cannot be undone. Verify no active bookings or payout obligations remain.',
      tone: 'danger',
      confirmLabel: 'Delete user',
      onConfirm: async () => {
        setActionLoading(`${userId}_delete`);
        setFeedback(null);
        try {
          await api.delete(`/api/users/${userId}`);
          setUsersList((prev) => prev.filter((u) => u._id !== userId));
          showToast({ message: 'User account deleted.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const startEdit = (u) => {
    setFormErrors({});
    setModalError('');
    setEditingUser(u._id);
    setEditFormData({
      name: u.name || '',
      email: u.email || '',
      role: u.role || 'customer',
      phone: clampPhoneDigits(u.phone || ''),
      password: '',
    });
  };

  const closeModal = () => {
    setEditingUser(null);
    setIsCreating(false);
    setEditFormData(EMPTY_FORM);
    setFormErrors({});
    setModalError('');
  };

  const handleSubmitModal = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFeedback(null);
    setModalError('');
    const nextErrors = {};
    if (editFormData.name.trim().length < 2) nextErrors.name = 'Name must be at least 2 characters.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(editFormData.email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    const cleanPhone = clampPhoneDigits(editFormData.phone);
    if (editFormData.phone && cleanPhone.length !== 10) {
      nextErrors.phone = 'Phone number must be exactly 10 digits.';
    }
    if (isCreating && !editFormData.password) {
      nextErrors.password = 'Initial password is required for new users.';
    } else if (editFormData.password && editFormData.password.length < 12) {
      nextErrors.password = 'Password must be at least 12 characters.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      focusFirstInvalidField(nextErrors, USER_FIELD_IDS);
      return;
    }

    setFormErrors({});
    setSaving(true);
    const payload = { ...editFormData, name: editFormData.name.trim(), email: editFormData.email.trim(), phone: cleanPhone };
    try {
      if (isCreating) {
        await api.post('/api/admin/users', payload);
      } else {
        await api.put(`/api/users/${editingUser}`, payload);
      }
      closeModal();
      await fetchUsers();
    } catch (error) {
      const mapped = extractApiFieldErrors(error, {
        fallbackMessage: isCreating ? 'Failed to create user.' : 'Failed to update user.',
        messageMatchers: [
          { field: 'email', pattern: /email/i },
          { field: 'phone', pattern: /phone|mobile/i },
          { field: 'password', pattern: /password/i },
          { field: 'name', pattern: /name/i },
        ],
      });
      setFormErrors(mapped.fieldErrors);
      setModalError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, USER_FIELD_IDS);
      }
    } finally {
      setSaving(false);
    }
  };

  const admins = usersList.filter((u) => u.role === 'admin');
  const customers = usersList.filter((u) => u.role === 'customer');
  const pendingProviders = usersList.filter(
    (u) => u.role === 'provider' && (!u.providerDetails || !u.providerDetails.isApproved)
  );
  const approvedProviders = usersList.filter(
    (u) => u.role === 'provider' && u.providerDetails?.isApproved
  );

  const getFilteredList = () => {
    let list = usersList;
    if (activeTab === 'admins') list = admins;
    else if (activeTab === 'customers') list = customers;
    else if (activeTab === 'pending') list = pendingProviders;
    else if (activeTab === 'providers') list = approvedProviders;

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        (u) =>
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u._id?.toLowerCase().includes(q)
      );
    }
    return list;
  };

  const filteredList = getFilteredList();

  return (
    <div className="page-stack">
      <PageHeader
        title="Platform users"
        description="Audit accounts, review provider applications, and manage access."
        actions={
          <Button
            variant="primary"
            icon={<UserPlus size={16} strokeWidth={1.5} />}
            onClick={() => {
              setEditFormData(EMPTY_FORM);
              setIsCreating(true);
            }}
          >
            Add user
          </Button>
        }
      />

      {fetchError && <ErrorBanner message={fetchError} onRetry={fetchUsers} />}
      {feedback && (
        feedback.tone === 'error' ? (
          <ErrorBanner message={feedback.message} />
        ) : (
          <NoticeBanner message={feedback.message} tone={feedback.tone} onDismiss={() => setFeedback(null)} />
        )
      )}

      <section className="metric-strip" aria-label="User totals">
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('all')}>
          <span className="metric-item__label">All users</span>
          <span className="metric-item__value">{loading ? '—' : usersList.length}</span>
        </button>
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('admins')}>
          <span className="metric-item__label">Admins</span>
          <span className="metric-item__value">{loading ? '—' : admins.length}</span>
        </button>
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('customers')}>
          <span className="metric-item__label">Customers</span>
          <span className="metric-item__value">{loading ? '—' : customers.length}</span>
        </button>
        <button type="button" className="metric-item metric-item--interactive" onClick={() => setActiveTab('pending')}>
          <span className="metric-item__label">Applications</span>
          <span className={`metric-item__value${pendingProviders.length > 0 ? ' metric-item__value--warning' : ''}`}>
            {loading ? '—' : pendingProviders.length}
          </span>
        </button>
      </section>

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="User filters">
            {[
              { key: 'all', label: 'All', count: usersList.length },
              { key: 'admins', label: 'Admins', count: admins.length },
              { key: 'customers', label: 'Customers', count: customers.length },
              { key: 'providers', label: 'Verified', count: approvedProviders.length },
              { key: 'pending', label: 'Applications', count: pendingProviders.length, alert: pendingProviders.length > 0 },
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
            <label htmlFor="users-search" className="visually-hidden">Search users</label>
            <input
              id="users-search"
              type="search"
              placeholder="Search name, email, or ID"
              className="input-field input-field--search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <LoadingBoundary loading label="Loading users…" className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows columns={5} rows={6} />
              </tbody>
            </table>
          </LoadingBoundary>
        ) : filteredList.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={28} strokeWidth={1.5} />}
            title="No matching users"
            description="Adjust the selected filter or search term."
          />
        ) : activeTab === 'pending' ? (
          <div className="review-list">
            {filteredList.map((u) => (
              <PendingProviderRow
                key={u._id}
                u={u}
                expanded={expandedCard === u._id}
                onToggle={() => setExpandedCard(expandedCard === u._id ? null : u._id)}
                onApprove={handleApproveProvider}
                onReject={handleRejectProvider}
                onViewDetails={(id) => navigate(`/users/${id}`)}
                actionLoading={actionLoading}
              />
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredList.map((u) => (
                  <tr key={u._id} className="is-clickable" onClick={() => navigate(`/users/${u._id}`)}>
                    <td className="cell-primary">
                      <div className="entity-cell">
                        <Avatar src={u.avatar} name={u.name} size={36} />
                        <div className="entity-cell__text">
                          <span className="entity-cell__title">{u.name}</span>
                          <span className="entity-cell__sub mono">#{u._id.slice(-8).toUpperCase()}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Role">
                      <StatusBadge status={u.role} />
                    </td>
                    <td data-label="Contact">
                      <div className="entity-cell__text">
                        <span className="entity-cell__title">{u.email}</span>
                        <span className="entity-cell__sub">{u.phone || 'No phone recorded'}</span>
                      </div>
                    </td>
                    <td data-label="Status">
                      {u.isBanned ? (
                        <StatusBadge status="restricted" label="Restricted" />
                      ) : (
                        <StatusBadge status="active" label="Active" />
                      )}
                    </td>
                    <td data-label="Actions" className="is-right" onClick={(e) => e.stopPropagation()}>
                      <div className="row-actions">
                        <Button
                          variant="icon"
                          title="View record"
                          onClick={() => navigate(`/users/${u._id}`)}
                          icon={<Eye size={16} strokeWidth={1.5} />}
                        />
                        <Button
                          variant="icon"
                          className={u.isBanned ? 'sn-btn--icon-success' : 'sn-btn--icon-warning'}
                          loading={actionLoading === `${u._id}_ban`}
                          title={u.isBanned ? 'Unban user' : 'Ban user'}
                          onClick={() => toggleBan(u._id)}
                          icon={
                            u.isBanned ? (
                              <ShieldCheck size={16} strokeWidth={1.5} />
                            ) : (
                              <ShieldAlert size={16} strokeWidth={1.5} />
                            )
                          }
                        />
                        <Button
                          variant="icon"
                          title="Edit user"
                          onClick={() => startEdit(u)}
                          icon={<Edit size={16} strokeWidth={1.5} />}
                        />
                        <Button
                          variant="icon"
                          className="sn-btn--icon-danger"
                          loading={actionLoading === `${u._id}_delete`}
                          title="Delete user"
                          onClick={() => handleDeleteUser(u._id)}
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

      {(editingUser || isCreating) && (
        <Modal
          title={isCreating ? 'Create user' : 'Edit user'}
          onClose={closeModal}
        >
          <form onSubmit={handleSubmitModal} className="auth-form" noValidate>
            {modalError && <ErrorBanner message={modalError} />}
            <div className="form-field">
              <label htmlFor="user-name" className="form-label">Name</label>
              <input
                id="user-name"
                type="text"
                aria-invalid={Boolean(formErrors.name)}
                aria-describedby={formErrors.name ? 'user-name-err' : undefined}
                className={`input-field${formErrors.name ? ' is-invalid' : ''}`}
                value={editFormData.name}
                onChange={(e) => {
                  setEditFormData({ ...editFormData, name: e.target.value });
                  setFormErrors((prev) => clearFieldError(prev, 'name'));
                }}
                required
              />
              <FieldError id="user-name-err" error={formErrors.name} />
            </div>
            <div className="form-field">
              <label htmlFor="user-email" className="form-label">Email</label>
              <input
                id="user-email"
                type="email"
                aria-invalid={Boolean(formErrors.email)}
                aria-describedby={formErrors.email ? 'user-email-err' : undefined}
                className={`input-field${formErrors.email ? ' is-invalid' : ''}`}
                value={editFormData.email}
                onChange={(e) => {
                  setEditFormData({ ...editFormData, email: e.target.value });
                  setFormErrors((prev) => clearFieldError(prev, 'email'));
                }}
                required
              />
              <FieldError id="user-email-err" error={formErrors.email} />
            </div>
            <div className="form-field">
              <label htmlFor="user-phone" className="form-label">Phone</label>
              <input
                id="user-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                placeholder="10-digit mobile number"
                aria-invalid={Boolean(formErrors.phone)}
                aria-describedby={formErrors.phone ? 'user-phone-err' : undefined}
                className={`input-field${formErrors.phone ? ' is-invalid' : ''}`}
                value={editFormData.phone}
                onChange={(e) => {
                  setEditFormData({ ...editFormData, phone: clampPhoneDigits(e.target.value) });
                  setFormErrors((prev) => clearFieldError(prev, 'phone'));
                }}
                onPaste={(e) => {
                  e.preventDefault();
                  setEditFormData({
                    ...editFormData,
                    phone: clampPhoneDigits(e.clipboardData.getData('text')),
                  });
                  setFormErrors((prev) => clearFieldError(prev, 'phone'));
                }}
              />
              <FieldError id="user-phone-err" error={formErrors.phone} />
            </div>
            <div className="form-field">
              <label htmlFor="user-role" className="form-label">Role</label>
              <Dropdown
                id="user-role"
                value={editFormData.role}
                error={formErrors.role}
                onChange={(val) => {
                  setEditFormData({ ...editFormData, role: val });
                  setFormErrors((prev) => clearFieldError(prev, 'role'));
                }}
                options={[
                  { value: 'customer', label: 'Customer' },
                  { value: 'provider', label: 'Provider' },
                  { value: 'admin', label: 'Administrator' },
                ]}
              />
            </div>
            <div className="form-field">
              <label htmlFor="user-password" className="form-label">
                {isCreating ? 'Initial password' : 'New password (optional)'}
              </label>
              <input
                id="user-password"
                type="password"
                aria-invalid={Boolean(formErrors.password)}
                aria-describedby={formErrors.password ? 'user-password-err' : undefined}
                className={`input-field${formErrors.password ? ' is-invalid' : ''}`}
                value={editFormData.password}
                placeholder="Enter password"
                onChange={(e) => {
                  setEditFormData({ ...editFormData, password: e.target.value });
                  setFormErrors((prev) => clearFieldError(prev, 'password'));
                }}
                required={isCreating}
              />
              <FieldError id="user-password-err" error={formErrors.password} />
            </div>
            <div className="modal-actions">
              <Button variant="ghost" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                {isCreating ? 'Create user' : 'Save changes'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

const PendingProviderRow = ({
  u,
  expanded,
  onToggle,
  onApprove,
  onReject,
  onViewDetails,
  actionLoading,
}) => {
  const pd = u.providerDetails || {};
  const isApproving = actionLoading === `${u._id}_approve`;
  const isRejecting = actionLoading === `${u._id}_reject`;

  return (
    <article className="review-row">
      <div className="review-row__head">
        <div className="review-row__identity">
          <Avatar src={u.avatar} name={u.name} size={44} />
          <div className="entity-cell__text">
            <span className="entity-cell__title">{u.name}</span>
            <div className="review-row__meta">
              <span className="review-row__meta-item">
                <Mail size={14} strokeWidth={1.5} aria-hidden="true" />
                {u.email}
              </span>
              {u.phone && (
                <span className="review-row__meta-item">
                  <Phone size={14} strokeWidth={1.5} aria-hidden="true" />
                  {u.phone}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="review-row__actions">
          <Button size="sm" variant="secondary" onClick={() => onViewDetails(u._id)}>
            Review audit
          </Button>
          <Button
            size="sm"
            variant="success"
            loading={isApproving}
            disabled={isRejecting}
            onClick={() => onApprove(u._id)}
            icon={<CheckCircle size={14} strokeWidth={1.5} />}
          >
            Verify
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            loading={isRejecting}
            disabled={isApproving}
            onClick={() => onReject(u._id)}
            icon={<Ban size={14} strokeWidth={1.5} />}
          >
            Reject
          </Button>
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
          <dl className="detail-dl">
            <div>
              <dt>Title</dt>
              <dd>{pd.title || '—'}</dd>
            </div>
            <div>
              <dt>Experience</dt>
              <dd>{pd.experienceYears != null ? `${pd.experienceYears} years` : '—'}</dd>
            </div>
            <div>
              <dt>Shop</dt>
              <dd>{pd.shopName || '—'}</dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{pd.location || '—'}</dd>
            </div>
          </dl>
        </div>
      )}
    </article>
  );
};

export default Users;
