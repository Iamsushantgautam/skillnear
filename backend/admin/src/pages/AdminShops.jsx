import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  Store,
  Plus,
  Pencil,
  Eye,
  EyeOff,
  CheckCircle,
  XCircle,
  Trash2,
  MapPin,
  Tag,
  Phone,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { confirmAction, showToast } from '../components/DialogProvider';
import { formatDateTime } from '../utils/istTime';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import Avatar from '../components/Avatar';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import AdminShopModal from '../components/AdminShopModal';
import { EmptyState, ErrorBanner } from '../components/Feedback';
import { LoadingBoundary, SkeletonTableRows } from '../components/Skeleton';

const isDesktopViewport = () =>
  typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

const hasPendingRevision = (shop) =>
  Boolean(
    shop?.isApproved &&
      shop?.pendingShopEdit?.status === 'pending' &&
      shop?.pendingShopEdit?.data
  );

const isNewPendingShop = (shop) =>
  Boolean(!shop?.isApproved && shop?.moderationStatus !== 'rejected');

const getShopStatus = (shop) => {
  if (!shop?.isApproved && shop?.moderationStatus === 'rejected') {
    return { key: 'rejected', badge: 'rejected', label: 'Rejected' };
  }
  if (!shop?.isApproved) {
    return { key: 'pending', badge: 'pending', label: 'Pending' };
  }
  if (shop?.isApproved && shop?.isActive === false) {
    return { key: 'inactive', badge: 'hidden', label: 'Inactive' };
  }
  return { key: 'live', badge: 'live', label: 'Live' };
};

const formatAddress = (obj) =>
  [obj?.location?.address, obj?.shopDetails?.area, obj?.location?.city, obj?.location?.zipCode]
    .filter(Boolean)
    .join(', ');

const formatShortLocation = (shop) =>
  [shop?.shopDetails?.area, shop?.location?.city, shop?.location?.zipCode]
    .filter(Boolean)
    .join(', ');

const formatCoords = (geo) => {
  const coords = geo?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    (Math.abs(Number(coords[0])) > 0.0001 || Math.abs(Number(coords[1])) > 0.0001)
  ) {
    return `${Number(coords[1]).toFixed(5)}, ${Number(coords[0]).toFixed(5)}`;
  }
  return '—';
};

const resolveCategoryLabel = (shop, categoryMap) => {
  if (shop?.categoryId && typeof shop.categoryId === 'object' && shop.categoryId.name) {
    return shop.categoryId.name;
  }
  if (shop?.categoryId && categoryMap.has(String(shop.categoryId))) {
    return categoryMap.get(String(shop.categoryId));
  }
  return shop?.category || '—';
};

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'live', label: 'Live' },
  { value: 'pending', label: 'Pending review' },
  { value: 'update_pending', label: 'Update pending' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'inactive', label: 'Inactive' },
];

const AdminShops = () => {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'requests' ? 'requests' : 'all';

  const [shops, setShops] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [expandedId, setExpandedId] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [shopModalOpen, setShopModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState(null);
  const [viewingShopId, setViewingShopId] = useState(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'requests' || tabParam === 'all') {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const setTab = (nextTab) => {
    setActiveTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'all') {
      next.delete('tab');
    } else {
      next.set('tab', nextTab);
    }
    setSearchParams(next, { replace: true });
  };

  const fetchShops = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shopsRes, categoriesRes] = await Promise.all([
        api.get('/api/admin/services?businessType=shop'),
        api.get('/api/admin/catalog/categories').catch((catErr) => {
          setActionError(formatAdminApiError(catErr, 'Could not load category filters.'));
          return { data: [] };
        }),
      ]);
      const shopRows = Array.isArray(shopsRes.data)
        ? shopsRes.data.filter((item) => item?.businessType === 'shop')
        : [];
      setShops(shopRows);

      const rawCats = Array.isArray(categoriesRes.data?.categories)
        ? categoriesRes.data.categories
        : Array.isArray(categoriesRes.data)
        ? categoriesRes.data
        : [];
      setCategories(rawCats.filter(Boolean));
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load shops.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) fetchShops();
  }, [user, fetchShops]);

  const categoryMap = useMemo(() => {
    const map = new Map();
    categories.forEach((cat) => {
      if (cat?._id && cat?.name) {
        map.set(String(cat._id), cat.name);
      }
    });
    return map;
  }, [categories]);

  const categoryFilterOptions = useMemo(() => {
    const seen = new Set();
    const opts = [{ value: 'all', label: 'All categories' }];
    categories
      .filter((c) => c.isActive === true)
      .forEach((c) => {
        const key = String(c.name || '').trim().toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        opts.push({ value: c.name, label: c.name });
      });
    shops.forEach((s) => {
      const label = resolveCategoryLabel(s, categoryMap);
      const key = String(label || '').trim().toLowerCase();
      if (!label || label === '—' || seen.has(key)) return;
      seen.add(key);
      opts.push({ value: label, label });
    });
    return opts;
  }, [categories, shops, categoryMap]);

  const openAddShop = () => {
    if (isDesktopViewport()) {
      navigate('/shops/new');
      return;
    }
    setEditingShop(null);
    setShopModalOpen(true);
  };

  const openEditShop = (shop) => {
    setViewingShopId(null);
    if (isDesktopViewport()) {
      navigate(`/shops/${encodeURIComponent(shop._id)}/edit`);
      return;
    }
    setEditingShop(shop);
    setShopModalOpen(true);
  };

  const handleApprove = async (shop) => {
    const id = shop._id;
    setActionLoading(`${id}_approve`);
    setActionError(null);
    try {
      await api.put(`/api/admin/services/${id}/approve`, {});
      setShops((prev) =>
        prev.map((item) =>
          item._id === id
            ? {
                ...item,
                isApproved: true,
                isActive: true,
                moderationStatus: 'approved',
                rejectionReason: '',
                updatedAt: new Date().toISOString(),
              }
            : item
        )
      );
      showToast({ message: 'Shop approved and published to Nearby Shops.', tone: 'success' });
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not approve shop.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectOrDeactivate = async (shop, reason = '') => {
    const id = shop._id;
    const wasLive = Boolean(shop.isApproved && shop.isActive !== false);
    await confirmAction({
      title: wasLive ? 'Deactivate shop?' : 'Reject shop submission?',
      message: wasLive
        ? 'This shop will be hidden from Nearby Shops until approved again.'
        : 'This shop submission will remain unpublished until approved.',
      targetLabel: shop.title || id,
      tone: 'danger',
      confirmLabel: wasLive ? 'Deactivate shop' : 'Reject shop',
      onConfirm: async () => {
        setActionLoading(`${id}_reject`);
        setActionError(null);
        try {
          await api.put(`/api/admin/services/${id}/reject`, {
            reason: String(reason || '').trim(),
          });
          setShops((prev) =>
            prev.map((item) =>
              item._id === id
                ? {
                    ...item,
                    isApproved: false,
                    isActive: false,
                    moderationStatus: 'rejected',
                    rejectionReason: String(reason || '').trim(),
                    updatedAt: new Date().toISOString(),
                  }
                : item
            )
          );
          showToast({
            message: wasLive ? 'Shop deactivated and hidden.' : 'Shop submission rejected.',
            tone: 'success',
          });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const handleApproveRevision = async (shop) => {
    const id = shop._id;
    const revision = shop.pendingShopEdit?.revision;
    setActionLoading(`${id}_approve_rev`);
    setActionError(null);
    try {
      const { data } = await api.put(`/api/admin/shops/${id}/revision/approve`, { revision });
      if (data?.shop) {
        setShops((prev) =>
          prev.map((item) => (item._id === id ? { ...item, ...data.shop } : item))
        );
      } else {
        await fetchShops();
      }
      showToast({ message: 'Pending shop update approved and published.', tone: 'success' });
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not approve pending shop update.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectRevision = async (shop, reason = '') => {
    const id = shop._id;
    const revision = shop.pendingShopEdit?.revision;
    setActionLoading(`${id}_reject_rev`);
    setActionError(null);
    try {
      const { data } = await api.put(`/api/admin/shops/${id}/revision/reject`, {
        revision,
        reason: String(reason || '').trim(),
      });
      if (data?.shop) {
        setShops((prev) =>
          prev.map((item) => (item._id === id ? { ...item, ...data.shop } : item))
        );
      } else {
        await fetchShops();
      }
      showToast({ message: 'Pending update rejected. Live shop preserved.', tone: 'success' });
    } catch (err) {
      const msg = formatAdminApiError(err, 'Could not reject pending shop update.');
      setActionError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async (shop) => {
    const id = shop._id;
    await confirmAction({
      title: 'Delete this shop?',
      message: 'This shop will no longer appear in Nearby Shops and any pending update will be cancelled.',
      targetLabel: shop.title || id,
      consequences: 'Moderation history is preserved internally.',
      tone: 'danger',
      confirmLabel: 'Delete Shop',
      onConfirm: async () => {
        setActionLoading(`${id}_delete`);
        setActionError(null);
        try {
          await api.delete(`/api/admin/services/${id}`);
          setShops((prev) => prev.filter((item) => item._id !== id));
          setViewingShopId((prev) => (prev === id ? null : prev));
          showToast({ message: 'Shop deleted.', tone: 'success' });
        } finally {
          setActionLoading(null);
        }
      },
    });
  };

  const approvalRequests = useMemo(
    () => shops.filter((s) => isNewPendingShop(s) || hasPendingRevision(s)),
    [shops]
  );
  const liveShops = useMemo(
    () => shops.filter((s) => s.isApproved && s.isActive !== false),
    [shops]
  );

  const matchesSearchAndCategory = useCallback(
    (s) => {
      const catLabel = resolveCategoryLabel(s, categoryMap);
      if (categoryFilter !== 'all' && catLabel.toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      return (
        s.title?.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q) ||
        s.shopDetails?.area?.toLowerCase().includes(q) ||
        s.location?.city?.toLowerCase().includes(q) ||
        s.location?.zipCode?.toLowerCase().includes(q) ||
        s.location?.address?.toLowerCase().includes(q) ||
        s.provider?.name?.toLowerCase().includes(q) ||
        s.provider?.email?.toLowerCase().includes(q)
      );
    },
    [categoryFilter, categoryMap, searchTerm]
  );

  const filteredAllShops = useMemo(() => {
    return shops.filter((s) => {
      if (!matchesSearchAndCategory(s)) return false;
      if (statusFilter === 'all') return true;
      if (statusFilter === 'update_pending') return hasPendingRevision(s);
      return getShopStatus(s).key === statusFilter;
    });
  }, [shops, matchesSearchAndCategory, statusFilter]);

  const filteredRequests = useMemo(
    () => approvalRequests.filter(matchesSearchAndCategory),
    [approvalRequests, matchesSearchAndCategory]
  );

  const viewingShop = useMemo(
    () => (viewingShopId ? shops.find((s) => s._id === viewingShopId) || null : null),
    [shops, viewingShopId]
  );

  return (
    <div className="page-stack">
      <PageHeader
        title="Shops"
        description="Manage local shop listings, review new submissions and live updates, and publish approved shops to Nearby Shops."
        actions={
          <Button
            variant="primary"
            icon={<Plus size={16} strokeWidth={1.5} />}
            onClick={openAddShop}
          >
            Add Shop
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={fetchShops} />}
      {actionError && <ErrorBanner message={actionError} />}

      <section className="metric-strip metric-strip--3" aria-label="Shop totals">
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setTab('all');
            setStatusFilter('all');
          }}
        >
          <span className="metric-item__label">Total shops</span>
          <span className="metric-item__value">{loading ? '—' : shops.length}</span>
        </button>
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => setTab('requests')}
        >
          <span className="metric-item__label">Approval requests</span>
          <span
            className={`metric-item__value${
              approvalRequests.length > 0 ? ' metric-item__value--warning' : ''
            }`}
          >
            {loading ? '—' : approvalRequests.length}
          </span>
        </button>
        <button
          type="button"
          className="metric-item metric-item--interactive"
          onClick={() => {
            setTab('all');
            setStatusFilter('live');
          }}
        >
          <span className="metric-item__label">Live in Nearby Shops</span>
          <span className="metric-item__value metric-item__value--success">
            {loading ? '—' : liveShops.length}
          </span>
        </button>
      </section>

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Shop views">
            <Button
              variant="tab"
              role="tab"
              aria-selected={activeTab === 'all'}
              active={activeTab === 'all'}
              count={shops.length}
              onClick={() => setTab('all')}
            >
              All Shops
            </Button>
            <Button
              variant="tab"
              role="tab"
              aria-selected={activeTab === 'requests'}
              active={activeTab === 'requests'}
              count={approvalRequests.length}
              countAlert={approvalRequests.length > 0}
              onClick={() => setTab('requests')}
            >
              Approval Requests
            </Button>
          </div>

          <div className="shop-filters">
            <div className="search-wrap">
              <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
              <label htmlFor="shops-search" className="visually-hidden">
                Search shops
              </label>
              <input
                id="shops-search"
                type="search"
                placeholder="Search shop, area, PIN, or owner"
                className="input-field input-field--search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            <div className="shop-filters__select">
              <Dropdown
                id="shops-category-filter"
                ariaLabel="Filter by category"
                value={categoryFilter}
                options={categoryFilterOptions}
                onChange={setCategoryFilter}
                size="sm"
              />
            </div>

            {activeTab === 'all' && (
              <div className="shop-filters__select">
                <Dropdown
                  id="shops-status-filter"
                  ariaLabel="Filter by status"
                  value={statusFilter}
                  options={STATUS_FILTER_OPTIONS}
                  onChange={setStatusFilter}
                  size="sm"
                />
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <LoadingBoundary loading label="Loading shops…" className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Shop</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Owner</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                <SkeletonTableRows columns={7} rows={6} />
              </tbody>
            </table>
          </LoadingBoundary>
        ) : activeTab === 'requests' ? (
          filteredRequests.length === 0 ? (
            <EmptyState
              icon={<Store size={28} strokeWidth={1.5} />}
              title={
                approvalRequests.length === 0
                  ? 'No approval requests pending'
                  : 'No matching approval requests'
              }
              description={
                approvalRequests.length === 0
                  ? 'New shop submissions and live shop updates awaiting review will appear here.'
                  : 'Try another search query or category filter.'
              }
            />
          ) : (
            <div className="review-list">
              {filteredRequests.map((shop) => (
                <ShopRequestRow
                  key={shop._id}
                  shop={shop}
                  categoryMap={categoryMap}
                  expanded={expandedId === shop._id}
                  onToggle={() => setExpandedId(expandedId === shop._id ? null : shop._id)}
                  onEdit={openEditShop}
                  onApprove={handleApprove}
                  onReject={handleRejectOrDeactivate}
                  onApproveRevision={handleApproveRevision}
                  onRejectRevision={handleRejectRevision}
                  onDelete={handleDelete}
                  actionLoading={actionLoading}
                />
              ))}
            </div>
          )
        ) : filteredAllShops.length === 0 ? (
          <EmptyState
            icon={<Store size={28} strokeWidth={1.5} />}
            title={shops.length === 0 ? 'No shops added yet' : 'No matching shops'}
            description={
              shops.length === 0
                ? 'Add a local shop listing to publish it directly to Nearby Shops.'
                : 'Try adjusting the search, category, or status filter.'
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Shop</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Owner</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredAllShops.map((shop) => {
                  const status = getShopStatus(shop);
                  const pendingEdit = hasPendingRevision(shop);
                  const isLive = status.key === 'live';
                  const catLabel = resolveCategoryLabel(shop, categoryMap);
                  const locText = formatShortLocation(shop) || shop.location?.address || '—';

                  return (
                    <tr key={shop._id}>
                      <td className="cell-primary">
                        <div className="entity-cell">
                          {shop.images?.[0] ? (
                            <img
                              src={shop.images[0]}
                              alt={shop.title}
                              width="44"
                              height="44"
                              className="thumb"
                            />
                          ) : (
                            <Avatar name={shop.title} size={44} />
                          )}
                          <div className="entity-cell__text">
                            <button
                              type="button"
                              className="shop-row-link"
                              onClick={() => setViewingShopId(shop._id)}
                            >
                              {shop.title}
                            </button>
                            <span className="entity-cell__sub">
                              {(shop.images || []).length} photo{(shop.images || []).length === 1 ? '' : 's'}
                              {shop.shopDetails?.publicPhone ? ` · ${shop.shopDetails.publicPhone}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category">{catLabel}</td>
                      <td data-label="Location">{locText}</td>
                      <td data-label="Owner">
                        <div className="entity-cell">
                          <Avatar
                            src={shop.provider?.avatar}
                            name={shop.provider?.name || 'Owner'}
                            size={28}
                            radius="full"
                          />
                          <div className="entity-cell__text">
                            <span className="entity-cell__title">
                              {shop.provider?.name || 'Unknown'}
                            </span>
                            <span className="entity-cell__sub">
                              {shop.provider?.email || ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Status">
                        <div className="shop-status-stack">
                          <StatusBadge status={status.badge} label={status.label} />
                          {pendingEdit && (
                            <StatusBadge status="pending" label="Update pending" />
                          )}
                        </div>
                      </td>
                      <td data-label="Updated" className="num">
                        {formatDateTime(shop.updatedAt || shop.createdAt)}
                      </td>
                      <td data-label="Actions" className="is-right">
                        <div className="row-actions">
                          <Button
                            variant="icon"
                            title="View details"
                            onClick={() => setViewingShopId(shop._id)}
                            icon={<Eye size={15} strokeWidth={1.5} />}
                          />
                          <Button
                            variant="icon"
                            title="Edit shop"
                            onClick={() => openEditShop(shop)}
                            icon={<Pencil size={15} strokeWidth={1.5} />}
                          />
                          {isLive ? (
                            <Button
                              variant="icon"
                              className="sn-btn--icon-warning"
                              loading={actionLoading === `${shop._id}_reject`}
                              title="Deactivate shop"
                              onClick={() => handleRejectOrDeactivate(shop)}
                              icon={<EyeOff size={15} strokeWidth={1.5} />}
                            />
                          ) : (
                            <Button
                              variant="icon"
                              className="sn-btn--icon-success"
                              loading={actionLoading === `${shop._id}_approve`}
                              title="Approve shop"
                              onClick={() => handleApprove(shop)}
                              icon={<CheckCircle size={15} strokeWidth={1.5} />}
                            />
                          )}
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            loading={actionLoading === `${shop._id}_delete`}
                            title="Delete shop"
                            onClick={() => handleDelete(shop)}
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

      {viewingShop && (
        <ShopDetailsModal
          shop={viewingShop}
          categoryMap={categoryMap}
          actionLoading={actionLoading}
          onClose={() => setViewingShopId(null)}
          onEdit={() => openEditShop(viewingShop)}
          onApprove={() => handleApprove(viewingShop)}
          onDeactivate={() => handleRejectOrDeactivate(viewingShop)}
          onDelete={() => handleDelete(viewingShop)}
          onReviewUpdate={() => {
            const targetId = viewingShop._id;
            setViewingShopId(null);
            setTab('requests');
            setExpandedId(targetId);
          }}
        />
      )}

      {shopModalOpen && (
        <AdminShopModal
          editingShop={editingShop}
          onClose={() => {
            setShopModalOpen(false);
            setEditingShop(null);
          }}
          onSaved={() => {
            showToast({
              message: editingShop ? 'Shop listing updated.' : 'Shop created and published.',
              tone: 'success',
            });
            fetchShops();
          }}
        />
      )}
    </div>
  );
};

const ShopRequestRow = ({
  shop,
  categoryMap,
  expanded,
  onToggle,
  onEdit,
  onApprove,
  onReject,
  onApproveRevision,
  onRejectRevision,
  onDelete,
  actionLoading,
}) => {
  const [rejectReason, setRejectReason] = useState('');
  const pendingEdit = hasPendingRevision(shop);
  const proposed = pendingEdit ? shop.pendingShopEdit.data : null;
  const isApproving =
    actionLoading === (pendingEdit ? `${shop._id}_approve_rev` : `${shop._id}_approve`);
  const isRejecting =
    actionLoading === (pendingEdit ? `${shop._id}_reject_rev` : `${shop._id}_reject`);
  const isDeleting = actionLoading === `${shop._id}_delete`;

  const currentCat = resolveCategoryLabel(shop, categoryMap);
  const proposedCat = proposed ? resolveCategoryLabel(proposed, categoryMap) : '';
  const currentAddr = formatAddress(shop) || '—';
  const proposedAddr = proposed ? formatAddress(proposed) || '—' : '';
  const currentPhone = shop.shopDetails?.publicPhone || '—';
  const proposedPhone = proposed?.shopDetails?.publicPhone || '—';
  const currentCoords = formatCoords(shop.geoCoordinates);
  const proposedCoords = proposed ? formatCoords(proposed.geoCoordinates) : '';
  const currentDesc = shop.description || '—';
  const proposedDesc = proposed?.description || '—';
  const currentImgs = Array.isArray(shop.images) ? shop.images : [];
  const proposedImgs = Array.isArray(proposed?.images) ? proposed.images : [];
  const imgsChanged =
    pendingEdit &&
    (currentImgs.length !== proposedImgs.length ||
      currentImgs.some((url, idx) => url !== proposedImgs[idx]));

  return (
    <article className="review-row">
      <div className="review-row__head">
        <div className="review-row__identity">
          {shop.images?.[0] ? (
            <img
              src={shop.images[0]}
              alt={shop.title}
              width="56"
              height="56"
              className="thumb thumb--lg"
            />
          ) : (
            <Avatar name={shop.title} size={56} />
          )}
          <div className="entity-cell__text">
            <span className="entity-cell__title">
              {shop.title}
              <StatusBadge
                status={pendingEdit ? 'pending' : 'info'}
                label={
                  pendingEdit
                    ? `Update pending (rev ${shop.pendingShopEdit.revision})`
                    : 'New shop'
                }
              />
            </span>
            <div className="review-row__meta">
              <span>by {shop.provider?.name || 'Unknown'}</span>
              <span className="review-row__meta-item">
                <Tag size={13} strokeWidth={1.5} aria-hidden="true" />
                {currentCat}
              </span>
              {formatShortLocation(shop) && (
                <span className="review-row__meta-item">
                  <MapPin size={13} strokeWidth={1.5} aria-hidden="true" />
                  {formatShortLocation(shop)}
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
            onClick={() => (pendingEdit ? onApproveRevision(shop) : onApprove(shop))}
            icon={<CheckCircle size={14} strokeWidth={1.5} />}
          >
            {pendingEdit ? 'Approve update' : 'Approve'}
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            loading={isRejecting}
            disabled={isApproving || isDeleting}
            onClick={() =>
              pendingEdit ? onRejectRevision(shop, rejectReason) : onReject(shop, rejectReason)
            }
            icon={<XCircle size={14} strokeWidth={1.5} />}
          >
            {pendingEdit ? 'Reject update' : 'Reject'}
          </Button>
          <Button
            variant="icon"
            title="Edit shop"
            onClick={() => onEdit(shop)}
            icon={<Pencil size={15} strokeWidth={1.5} />}
          />
          <Button
            variant="icon"
            className="sn-btn--icon-danger"
            loading={isDeleting}
            title="Delete shop"
            onClick={() => onDelete(shop)}
            icon={<Trash2 size={15} strokeWidth={1.5} />}
          />
          <Button
            variant="icon"
            title={expanded ? 'Collapse details' : 'Expand details'}
            aria-expanded={expanded}
            onClick={onToggle}
            icon={
              expanded ? (
                <ChevronUp size={16} strokeWidth={1.5} />
              ) : (
                <ChevronDown size={16} strokeWidth={1.5} />
              )
            }
          />
        </div>
      </div>

      {expanded && (
        <div className="review-row__detail">
          {pendingEdit && proposed ? (
            <div className="shop-diff-stack">
              <div className="shop-diff-grid">
                <div className="shop-diff-panel shop-diff-panel--live">
                  <strong className="shop-diff-panel__title">Current (Live in Nearby Shops)</strong>
                  <dl className="detail-dl">
                    <div className={shop.title !== proposed.title ? 'shop-diff-changed' : ''}>
                      <dt>Name</dt>
                      <dd>{shop.title || '—'}</dd>
                    </div>
                    <div className={currentCat !== proposedCat ? 'shop-diff-changed' : ''}>
                      <dt>Category</dt>
                      <dd>{currentCat}</dd>
                    </div>
                    <div className={currentAddr !== proposedAddr ? 'shop-diff-changed' : ''}>
                      <dt>Address</dt>
                      <dd>{currentAddr}</dd>
                    </div>
                    <div className={currentPhone !== proposedPhone ? 'shop-diff-changed' : ''}>
                      <dt>Public phone</dt>
                      <dd className="num">{currentPhone}</dd>
                    </div>
                    <div className={currentCoords !== proposedCoords ? 'shop-diff-changed' : ''}>
                      <dt>Coordinates</dt>
                      <dd className="num">{currentCoords}</dd>
                    </div>
                    <div className={imgsChanged ? 'shop-diff-changed' : ''}>
                      <dt>Photos</dt>
                      <dd>{currentImgs.length}</dd>
                    </div>
                    <div className={currentDesc !== proposedDesc ? 'shop-diff-changed' : ''}>
                      <dt>Description</dt>
                      <dd>{currentDesc}</dd>
                    </div>
                  </dl>
                  {currentImgs.length > 0 && (
                    <div className="portfolio-strip">
                      {currentImgs.map((img, idx) => (
                        <img
                          key={`cur-${idx}`}
                          src={img}
                          alt={`Current ${shop.title} ${idx + 1}`}
                          width="76"
                          height="58"
                          onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="shop-diff-panel shop-diff-panel--proposed">
                  <strong className="shop-diff-panel__title">
                    Proposed Update (rev {shop.pendingShopEdit.revision})
                  </strong>
                  <dl className="detail-dl">
                    <div className={shop.title !== proposed.title ? 'shop-diff-changed' : ''}>
                      <dt>Name</dt>
                      <dd>{proposed.title || '—'}</dd>
                    </div>
                    <div className={currentCat !== proposedCat ? 'shop-diff-changed' : ''}>
                      <dt>Category</dt>
                      <dd>{proposedCat}</dd>
                    </div>
                    <div className={currentAddr !== proposedAddr ? 'shop-diff-changed' : ''}>
                      <dt>Address</dt>
                      <dd>{proposedAddr}</dd>
                    </div>
                    <div className={currentPhone !== proposedPhone ? 'shop-diff-changed' : ''}>
                      <dt>Public phone</dt>
                      <dd className="num">{proposedPhone}</dd>
                    </div>
                    <div className={currentCoords !== proposedCoords ? 'shop-diff-changed' : ''}>
                      <dt>Coordinates</dt>
                      <dd className="num">{proposedCoords}</dd>
                    </div>
                    <div className={imgsChanged ? 'shop-diff-changed' : ''}>
                      <dt>Photos</dt>
                      <dd>{proposedImgs.length}</dd>
                    </div>
                    <div className={currentDesc !== proposedDesc ? 'shop-diff-changed' : ''}>
                      <dt>Description</dt>
                      <dd>{proposedDesc}</dd>
                    </div>
                  </dl>
                  {proposedImgs.length > 0 && (
                    <div className="portfolio-strip">
                      {proposedImgs.map((img, idx) => (
                        <img
                          key={`prop-${idx}`}
                          src={img}
                          alt={`Proposed ${proposed.title || shop.title} ${idx + 1}`}
                          width="76"
                          height="58"
                          onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="form-field shop-reason-field">
                <label htmlFor={`shop-rev-reason-${shop._id}`} className="form-label">
                  Rejection reason (optional)
                </label>
                <input
                  id={`shop-rev-reason-${shop._id}`}
                  type="text"
                  maxLength={300}
                  className="input-field"
                  placeholder="Explain why the proposed update was rejected"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="shop-diff-stack">
              <p>{shop.description || 'No description provided.'}</p>

              {currentImgs.length > 0 && (
                <div className="portfolio-strip">
                  {currentImgs.map((img, idx) => (
                    <img
                      key={idx}
                      src={img}
                      alt={`${shop.title} ${idx + 1}`}
                      width="88"
                      height="68"
                      onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
                    />
                  ))}
                </div>
              )}

              <dl className="detail-dl">
                <div>
                  <dt>Address</dt>
                  <dd>{currentAddr}</dd>
                </div>
                <div>
                  <dt>Public phone</dt>
                  <dd className="num">{currentPhone}</dd>
                </div>
                <div>
                  <dt>Coordinates</dt>
                  <dd className="num">{currentCoords}</dd>
                </div>
                <div>
                  <dt>Submitted</dt>
                  <dd className="num">{formatDateTime(shop.createdAt)}</dd>
                </div>
                <div>
                  <dt>Owner email</dt>
                  <dd>{shop.provider?.email || '—'}</dd>
                </div>
              </dl>

              <div className="form-field shop-reason-field">
                <label htmlFor={`shop-reject-reason-${shop._id}`} className="form-label">
                  Rejection reason (optional)
                </label>
                <input
                  id={`shop-reject-reason-${shop._id}`}
                  type="text"
                  maxLength={300}
                  className="input-field"
                  placeholder="Explain why this shop submission was rejected"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
};

const ShopDetailsModal = ({
  shop,
  categoryMap,
  actionLoading,
  onClose,
  onEdit,
  onApprove,
  onDeactivate,
  onDelete,
  onReviewUpdate,
}) => {
  const status = getShopStatus(shop);
  const pendingEdit = hasPendingRevision(shop);
  const isLive = status.key === 'live';
  const imgs = Array.isArray(shop.images) ? shop.images : [];

  return (
    <Modal title={shop.title || 'Shop details'} onClose={onClose} size="md">
      <div className="shop-details-modal">
        <div className="shop-status-stack shop-status-stack--row">
          <StatusBadge status={status.badge} label={status.label} />
          {pendingEdit && (
            <StatusBadge
              status="pending"
              label={`Update pending (rev ${shop.pendingShopEdit.revision})`}
            />
          )}
        </div>

        {imgs.length > 0 && (
          <div className="portfolio-strip">
            {imgs.map((img, idx) => (
              <img
                key={idx}
                src={img}
                alt={`${shop.title} ${idx + 1}`}
                width="96"
                height="72"
                onClick={() => window.open(img, '_blank', 'noopener,noreferrer')}
              />
            ))}
          </div>
        )}

        <p>{shop.description || 'No description provided.'}</p>

        <dl className="detail-dl">
          <div>
            <dt>Category</dt>
            <dd>{resolveCategoryLabel(shop, categoryMap)}</dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd>{formatAddress(shop) || '—'}</dd>
          </div>
          <div>
            <dt>Public phone</dt>
            <dd className="num">
              {shop.shopDetails?.publicPhone ? (
                <span className="review-row__meta-item">
                  <Phone size={13} strokeWidth={1.5} aria-hidden="true" />
                  {shop.shopDetails.publicPhone}
                </span>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt>Coordinates</dt>
            <dd className="num">{formatCoords(shop.geoCoordinates)}</dd>
          </div>
          <div>
            <dt>Owner</dt>
            <dd>
              {shop.provider?.name || 'Unknown'}
              {shop.provider?.email ? ` (${shop.provider.email})` : ''}
            </dd>
          </div>
          <div>
            <dt>Last updated</dt>
            <dd className="num">{formatDateTime(shop.updatedAt || shop.createdAt)}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd className="num">{formatDateTime(shop.createdAt)}</dd>
          </div>
          {shop.rejectionReason && (
            <div>
              <dt>Rejection note</dt>
              <dd>{shop.rejectionReason}</dd>
            </div>
          )}
        </dl>

        <div className="shop-details-modal__actions">
          {pendingEdit && (
            <Button variant="secondary" size="sm" onClick={onReviewUpdate}>
              Review update
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon={<Pencil size={14} strokeWidth={1.5} />}
            onClick={onEdit}
          >
            Edit
          </Button>
          {isLive ? (
            <Button
              variant="secondary"
              size="sm"
              loading={actionLoading === `${shop._id}_reject`}
              icon={<EyeOff size={14} strokeWidth={1.5} />}
              onClick={onDeactivate}
            >
              Deactivate
            </Button>
          ) : (
            <Button
              variant="success"
              size="sm"
              loading={actionLoading === `${shop._id}_approve`}
              icon={<CheckCircle size={14} strokeWidth={1.5} />}
              onClick={onApprove}
            >
              Approve
            </Button>
          )}
          <Button
            variant="danger-soft"
            size="sm"
            loading={actionLoading === `${shop._id}_delete`}
            icon={<Trash2 size={14} strokeWidth={1.5} />}
            onClick={onDelete}
          >
            Delete
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default AdminShops;
