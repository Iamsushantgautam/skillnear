import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, Plus, Pencil, Trash2, MapPin, Phone } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useIsDesktopViewport from '../../hooks/useIsDesktopViewport';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import ErrorState from '../ui/ErrorState';
import MobileCheckoutSheet from '../booking/MobileCheckoutSheet';
import '../../styles/MobileCheckout.css';
import {
  LoadingBoundary,
  SkeletonButton,
  SkeletonIcon,
  SkeletonMedia,
  SkeletonText,
} from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';
import StatusBadge from '../dashboard/shared/StatusBadge';
import ShopFormModal from './ShopFormModal';
import './ShopFormModal.css';

const mergeShopWithPendingEdit = (shop) => {
  if (!shop || shop.pendingShopEdit?.status !== 'pending' || !shop.pendingShopEdit?.data) {
    return shop;
  }
  const d = shop.pendingShopEdit.data;
  return {
    ...shop,
    title: d.title ?? shop.title,
    category: d.category ?? shop.category,
    categoryId: d.categoryId ?? shop.categoryId,
    description: d.description ?? shop.description,
    images: Array.isArray(d.images) ? d.images : shop.images,
    location: d.location ?? shop.location,
    geoCoordinates: d.geoCoordinates ?? shop.geoCoordinates,
    shopDetails: { ...(shop.shopDetails || {}), ...(d.shopDetails || {}) },
  };
};

const MyShopListingCard = ({ shop = null, onEdit, onDelete, loading }) => {
  const isLoading = useSkeleton(loading);
  if (isLoading || !shop) {
    return (
      <article className="msl-card sn-skel-card--loading" aria-hidden="true">
        <SkeletonMedia loading className="msl-thumb" radius={10} />
        <div className="msl-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="msl-top">
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <SkeletonText loading width="52%" height={16} />
              <SkeletonText loading width="30%" height={12} />
            </div>
            <SkeletonButton loading width={74} height={24} />
          </div>
          <p className="msl-meta" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <SkeletonIcon loading size={13} />
            <SkeletonText loading width="68%" height={12} />
          </p>
          <div className="msl-actions">
            <SkeletonButton loading width={78} height={32} />
          </div>
        </div>
      </article>
    );
  }

  const badge = resolveShopStatus(shop);
  const hasPendingEdit = shop.isApproved && shop.isActive && shop.pendingShopEdit?.status === 'pending';
  const hasRejectedEdit = shop.isApproved && shop.isActive && shop.pendingShopEdit?.status === 'rejected';
  const addrLine = [
    shop.location?.address,
    shop.shopDetails?.area,
    shop.location?.city,
    shop.location?.zipCode,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <article className="msl-card">
      {shop.images?.[0] ? (
        <img src={shop.images[0]} alt={shop.title} className="msl-thumb" />
      ) : (
        <div className="msl-thumb" aria-hidden="true">
          <Store size={22} />
        </div>
      )}

      <div className="msl-body">
        <div className="msl-top">
          <div>
            <h3 className="msl-title">{shop.title}</h3>
            <p className="msl-meta">{shop.category}</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <StatusBadge status={badge.status} label={badge.label} />
            {hasPendingEdit && (
              <StatusBadge status="warning" label="Update pending review" />
            )}
          </div>
        </div>

        {addrLine && (
          <p className="msl-meta" style={{ display: 'flex', alignItems: 'flex-start', gap: 5 }}>
            <MapPin size={13} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{addrLine}</span>
          </p>
        )}

        {shop.shopDetails?.publicPhone && (
          <p className="msl-meta" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Phone size={13} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{shop.shopDetails.publicPhone}</span>
          </p>
        )}

        {shop.moderationStatus === 'rejected' && shop.rejectionReason && (
          <p className="msl-reject">Admin note: {shop.rejectionReason}</p>
        )}

        {hasPendingEdit && (
          <p className="msl-meta" style={{ fontSize: '0.78rem' }}>
            Your approved listing stays live in Nearby Shops while your update is reviewed.
          </p>
        )}

        {hasRejectedEdit && (
          <p className="msl-reject">
            Last update rejected{shop.pendingShopEdit?.rejectionReason ? `: ${shop.pendingShopEdit.rejectionReason}` : '.'} Your approved listing remains live.
          </p>
        )}

        <div className="msl-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="outline" size="sm" onClick={() => onEdit?.(shop)}>
            <Pencil size={13} aria-hidden="true" />
            <span>{shop.moderationStatus === 'rejected' ? 'Edit & resubmit' : hasPendingEdit ? 'Edit pending update' : 'Edit'}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={`Delete ${shop.title}`}
            onClick={() => onDelete?.(shop)}
          >
            <Trash2 size={13} aria-hidden="true" />
            <span>Delete</span>
          </Button>
        </div>
      </div>
    </article>
  );
};

const resolveShopStatus = (shop) => {
  if (shop?.moderationStatus === 'rejected') {
    return { status: 'danger', label: 'Rejected' };
  }
  if (shop?.isApproved && shop?.isActive) {
    return { status: 'success', label: 'Approved' };
  }
  return { status: 'warning', label: 'Pending review' };
};

/**
 * Shared My Shop Listings panel rendered inside both Customer Account
 * (`/account/shops`) and Provider Account (`/provider-app/account/shops`).
 * - On desktop (>= 1024px): Add/Edit navigates to a dedicated full-page form.
 * - On mobile (< 1024px): Add/Edit preserves the compact modal/bottom-sheet.
 */
const MyShopListingsPanel = ({
  basePath = '/account/shops',
  routeItemId = '',
  autoOpenAdd = false,
  onAutoOpenHandled,
  eyebrow = '',
  title = 'My Shop Listings',
  subtitle = '',
}) => {
  const navigate = useNavigate();
  const isDesktop = useIsDesktopViewport();
  const [shops, setShops] = useState([]);
  const [quota, setQuota] = useState({ shopCount: 0, maxShops: 3, canAddShop: true });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const isRouteNew = routeItemId === 'new';
  const isRouteEdit = Boolean(routeItemId && routeItemId !== 'new');
  const isPageFormActive = isRouteNew || isRouteEdit;

  const isLimitReached = !loading && !quota.canAddShop;

  useEffect(() => {
    if (!autoOpenAdd || loading) return;
    if (!quota.canAddShop) {
      onAutoOpenHandled?.();
      return;
    }
    if (isDesktop) {
      navigate(`${basePath}/new`, { replace: true });
      return;
    }
    setEditingShop(null);
    setModalOpen(true);
    onAutoOpenHandled?.();
  }, [autoOpenAdd, loading, quota.canAddShop, isDesktop, basePath, navigate, onAutoOpenHandled]);

  const loadShops = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/services/shops/mine', { signal });
      if (!signal?.aborted) {
        const list = Array.isArray(data?.shops) ? data.shops : [];
        setShops(list);
        const maxShops = data?.maxShops === null ? null : Number(data?.maxShops || 3);
        const shopCount = Number.isFinite(Number(data?.shopCount)) ? Number(data.shopCount) : list.length;
        const canAddShop =
          typeof data?.canAddShop === 'boolean'
            ? data.canAddShop
            : maxShops === null
              ? true
              : shopCount < maxShops;
        setQuota({ shopCount, maxShops, canAddShop });
      }
    } catch (err) {
      if (signal?.aborted || err?.code === 'ERR_CANCELED') return;
      setError(err?.response?.data?.message || 'Could not load your shop listings.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadShops(controller.signal);
    return () => controller.abort();
  }, [loadShops]);

  const openAdd = () => {
    if (!quota.canAddShop) return;
    if (isDesktop) {
      navigate(`${basePath}/new`);
      return;
    }
    setEditingShop(null);
    setModalOpen(true);
  };

  const openEdit = (shop) => {
    if (isDesktop) {
      navigate(`${basePath}/${encodeURIComponent(shop._id)}`);
      return;
    }
    setEditingShop(mergeShopWithPendingEdit(shop));
    setModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?._id || deleting) return;
    setDeleting(true);
    try {
      const { data } = await api.delete(`/api/services/shops/${encodeURIComponent(deleteTarget._id)}`);
      setShops((prev) => prev.filter((s) => String(s._id) !== String(deleteTarget._id)));
      const maxShops = data?.maxShops === null ? null : Number(data?.maxShops ?? quota.maxShops ?? 3);
      const shopCount = Number.isFinite(Number(data?.shopCount))
        ? Number(data.shopCount)
        : Math.max(0, quota.shopCount - 1);
      const canAddShop =
        typeof data?.canAddShop === 'boolean'
          ? data.canAddShop
          : maxShops === null
            ? true
            : shopCount < maxShops;
      setQuota({ shopCount, maxShops, canAddShop });
      setDeleteTarget(null);
      toast.success('Shop deleted.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not delete shop listing.');
    } finally {
      setDeleting(false);
    }
  };

  const returnToListings = () => {
    navigate(basePath);
  };

  if (isPageFormActive) {
    if (isRouteEdit) {
      if (loading) {
        return (
          <LoadingBoundary loading label="Loading shop listing" className="msl-list">
            <MyShopListingCard loading />
          </LoadingBoundary>
        );
      }
      const matchedShop = shops.find((s) => String(s._id) === String(routeItemId)) || null;
      if (error || !matchedShop) {
        return (
          <ErrorState
            title="Shop listing not found"
            message={error || 'This shop listing could not be found in your account.'}
            onRetry={returnToListings}
          />
        );
      }
      return (
        <ShopFormModal
          open
          layout="page"
          editingShop={mergeShopWithPendingEdit(matchedShop)}
          backLabel="Back to My Shop Listings"
          onClose={returnToListings}
          onSaved={() => {
            loadShops();
            returnToListings();
          }}
        />
      );
    }

    if (loading) {
      return (
        <LoadingBoundary loading label="Loading shop listing" className="msl-list">
          <MyShopListingCard loading />
        </LoadingBoundary>
      );
    }

    if (!quota.canAddShop) {
      return (
        <ErrorState
          title="Shop limit reached"
          message="You can add up to 3 shops."
          onRetry={returnToListings}
        />
      );
    }

    return (
      <ShopFormModal
        open
        layout="page"
        editingShop={null}
        backLabel="Back to My Shop Listings"
        onClose={returnToListings}
        onSaved={() => {
          loadShops();
          returnToListings();
        }}
      />
    );
  }

  return (
    <section aria-label="My Shop Listings">
      <header className="msl-head">
        {eyebrow && <p className="dash-eyebrow" style={{ margin: 0 }}>{eyebrow}</p>}
        <div className="msl-head__top">
          <h1 className="dash-title" style={{ margin: 0, minWidth: 0 }}>{title}</h1>
          <button
            type="button"
            className="msl-add-icon-btn"
            aria-label="Add Shop"
            title={isLimitReached ? 'You can add up to 3 shops.' : 'Add Shop'}
            disabled={loading || isLimitReached}
            onClick={openAdd}
          >
            <Plus size={22} strokeWidth={2.75} aria-hidden="true" />
          </button>
        </div>
        {subtitle && <p className="dash-subtitle" style={{ margin: 0 }}>{subtitle}</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            {loading
              ? 'Loading listings…'
              : quota.maxShops !== null
                ? `${quota.shopCount} of ${quota.maxShops} shops added`
                : `${quota.shopCount} ${quota.shopCount === 1 ? 'listing' : 'listings'}`}
          </span>
          {isLimitReached && (
            <span role="status" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              You can add up to 3 shops.
            </span>
          )}
        </div>
      </header>

      {error ? (
        <ErrorState
          title="Could not load your shops"
          message={error}
          onRetry={() => loadShops()}
        />
      ) : loading ? (
        <LoadingBoundary loading label="Loading your shop listings" className="msl-list">
          <MyShopListingCard loading />
          <MyShopListingCard loading />
        </LoadingBoundary>
      ) : shops.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No shop listings yet"
          description="Submit your local shop to appear in Nearby Shops after admin approval."
        />
      ) : (
        <div className="msl-list">
          {shops.map((shop) => (
            <MyShopListingCard
              key={shop._id}
              shop={shop}
              onEdit={openEdit}
              onDelete={(target) => setDeleteTarget(target)}
            />
          ))}
        </div>
      )}

      <ShopFormModal
        open={modalOpen}
        layout="modal"
        editingShop={editingShop}
        onClose={() => {
          setModalOpen(false);
          setEditingShop(null);
        }}
        onSaved={() => loadShops()}
      />

      <MobileCheckoutSheet
        open={Boolean(deleteTarget)}
        desktopDialog
        title="Delete this shop?"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={deleting}
              onClick={handleConfirmDelete}
            >
              Delete Shop
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {deleteTarget ? (
            <>
              <strong style={{ color: 'var(--text-primary)' }}>{deleteTarget.title}</strong> will be removed from your listings and will no longer appear in Nearby Shops.
            </>
          ) : (
            'This shop will no longer appear in Nearby Shops.'
          )}
        </p>
      </MobileCheckoutSheet>
    </section>
  );
};

export default MyShopListingsPanel;
