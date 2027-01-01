import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, Eye, EyeOff, Check, X } from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import StatusBadge from '../components/StatusBadge';
import { LoadingState, EmptyState, ErrorBanner, NoticeBanner } from '../components/Feedback';

const ProvidersModeration = () => {
  const [tab, setTab] = useState('requests');
  const [requests, setRequests] = useState([]);
  const [providers, setProviders] = useState([]);
  const [offerings, setOfferings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rRes, pRes, oRes] = await Promise.all([
        api.get('/api/admin/category-requests'),
        api.get('/api/admin/providers'),
        api.get('/api/admin/provider-offerings'),
      ]);
      const nextReqs = Array.isArray(rRes.data?.requests) ? rRes.data.requests : [];
      setRequests(nextReqs);
      setProviders(Array.isArray(pRes.data?.providers) ? pRes.data.providers : []);
      setOfferings(Array.isArray(oRes.data?.offerings) ? oRes.data.offerings : []);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load marketplace providers.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleReviewRequest = async (reqItem, action) => {
    const key = `${reqItem.providerId}:${reqItem.categorySlug}`;
    setBusyId(key);
    setError('');
    try {
      await api.put(
        `/api/admin/category-requests/${reqItem.providerId}/${encodeURIComponent(reqItem.categorySlug)}`,
        {
          action,
          rejectionReason:
            action === 'reject' ? 'Please update your details and resubmit.' : '',
        }
      );
      setNotice(
        `${reqItem.categoryName} for ${reqItem.providerName} ${
          action === 'approve' ? 'approved and verified' : 'rejected'
        }.`
      );
      await loadAll();
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not update category request.'));
    } finally {
      setBusyId('');
    }
  };

  const handleVerify = async (prov, nextApproved) => {
    setBusyId(prov._id);
    setError('');
    try {
      await api.put(`/api/admin/providers/${prov._id}/verification`, {
        isApproved: nextApproved,
        verificationStatus: nextApproved ? 'verified' : 'rejected',
      });
      setNotice(`${prov.name} ${nextApproved ? 'verified and approved' : 'unverified'}.`);
      await loadAll();
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not update provider status.'));
    } finally {
      setBusyId('');
    }
  };

  const handleModerateOffering = async (off) => {
    const nextHidden = !off.isModeratedHidden;
    setBusyId(off._id);
    setError('');
    try {
      await api.put(`/api/admin/provider-offerings/${off._id}/status`, {
        isModeratedHidden: nextHidden,
      });
      setNotice(`${off.title} ${nextHidden ? 'hidden from marketplace' : 'restored'}.`);
      await loadAll();
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not update offering status.'));
    } finally {
      setBusyId('');
    }
  };

  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="page-stack">
      <PageHeader
        title="Providers & Hourly Rates"
        description="Approve provider category requests, verify professionals, and moderate hourly offerings without deleting booking history."
      />

      <div className="toolbar">
        <div className="tab-row" role="tablist" aria-label="Marketplace moderation">
          <Button
            variant="tab"
            role="tab"
            aria-selected={tab === 'requests'}
            active={tab === 'requests'}
            count={pendingReqCount > 0 ? pendingReqCount : null}
            countAlert={pendingReqCount > 0}
            onClick={() => setTab('requests')}
          >
            Category requests
          </Button>
          <Button
            variant="tab"
            role="tab"
            aria-selected={tab === 'providers'}
            active={tab === 'providers'}
            count={providers.length}
            onClick={() => setTab('providers')}
          >
            Providers
          </Button>
          <Button
            variant="tab"
            role="tab"
            aria-selected={tab === 'offerings'}
            active={tab === 'offerings'}
            count={offerings.length}
            onClick={() => setTab('offerings')}
          >
            Hourly offerings
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadAll} />}
      {notice && <NoticeBanner message={notice} tone="success" onDismiss={() => setNotice('')} />}

      {loading ? (
        <LoadingState label="Loading provider marketplace data…" />
      ) : tab === 'requests' ? (
        requests.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={28} />}
            title="No category requests yet"
            description="When a provider adds a category card from their dashboard, it appears here for verification."
          />
        ) : (
          <div className="hc-list">
            {requests.map((item) => {
              const key = `${item.providerId}:${item.categorySlug}`;
              return (
                <article
                  key={key}
                  className="hc-list-row"
                  style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto' }}
                >
                  <span className="sub-accordion__thumb" aria-hidden="true">
                    {item.categoryImage ? (
                      <img src={item.categoryImage} alt="" width="38" height="38" />
                    ) : (
                      <ShieldCheck size={16} />
                    )}
                  </span>
                  <div className="hc-list-row__body">
                    <div className="hc-list-row__title-line">
                      <span className="sub-accordion__title">
                        {item.providerName} · {item.categoryName}
                      </span>
                      <StatusBadge
                        status={
                          item.status === 'approved'
                            ? 'active'
                            : item.status === 'rejected'
                            ? 'rejected'
                            : 'pending'
                        }
                        label={
                          item.status === 'approved'
                            ? 'Verified'
                            : item.status === 'rejected'
                            ? 'Rejected'
                            : 'Pending'
                        }
                      />
                    </div>
                    <div className="hc-list-row__meta">
                      <span>{item.providerEmail}</span>
                      <span className="hc-meta-sep">·</span>
                      <span>{item.city}</span>
                      <span className="hc-meta-sep">·</span>
                      <span>
                        {item.selectedOptions.length}{' '}
                        {item.selectedOptions.length === 1 ? 'selection' : 'selections'}
                      </span>
                    </div>
                    {item.selectedOptions.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                        {item.selectedOptions.slice(0, 6).map((o, idx) => (
                          <span key={`${o.variantId}-${idx}`} className="hc-type-pill">
                            {o.variantName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="hc-list-row__actions">
                    {item.status !== 'approved' && (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyId === key}
                        icon={<Check size={14} />}
                        onClick={() => handleReviewRequest(item, 'approve')}
                      >
                        Approve
                      </Button>
                    )}
                    {item.status !== 'rejected' && (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={busyId === key}
                        icon={<X size={14} />}
                        onClick={() => handleReviewRequest(item, 'reject')}
                      >
                        Reject
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : tab === 'providers' ? (
        providers.length === 0 ? (
          <EmptyState icon={<ShieldCheck size={28} />} title="No providers registered yet" description="Providers appear here after onboarding." />
        ) : (
          <div className="hc-list">
            {providers.map((p) => {
              const isApproved = Boolean(p.providerDetails?.isApproved);
              const modes = (p.providerDetails?.enabledBookingModes || ['FIXED_PRICE', 'HOURLY_PROVIDER']).join(', ');
              return (
                <article key={p._id} className="hc-list-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                  <div className="hc-list-row__body">
                    <div className="hc-list-row__title-line">
                      <span className="sub-accordion__title">{p.name}</span>
                      <StatusBadge
                        status={isApproved ? 'active' : 'pending'}
                        label={isApproved ? 'Verified' : 'Pending'}
                      />
                      {['needs_review', 'pending'].includes(p.providerDetails?.professionReviewStatus) && (
                        <Link
                          to={`/users/${encodeURIComponent(p._id)}`}
                          className="sn-status sn-status--warning"
                          style={{ textDecoration: 'none' }}
                        >
                          Review roles
                        </Link>
                      )}
                    </div>
                    <div className="hc-list-row__meta">
                      <span>{p.email}</span>
                      <span className="hc-meta-sep">·</span>
                      <span>{p.address?.city || 'Lucknow'}</span>
                      <span className="hc-meta-sep">·</span>
                      <span>Modes: {modes}</span>
                    </div>
                  </div>
                  <div className="hc-list-row__actions">
                    <Button
                      size="sm"
                      variant={isApproved ? 'outline' : 'primary'}
                      loading={busyId === p._id}
                      onClick={() => handleVerify(p, !isApproved)}
                    >
                      {isApproved ? 'Unverify' : 'Verify & approve'}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : offerings.length === 0 ? (
        <EmptyState icon={<ShieldCheck size={28} />} title="No hourly offerings yet" description="Providers can add hourly rates from their dashboard." />
      ) : (
        <div className="hc-list">
          {offerings.map((off) => (
            <article key={off._id} className={`hc-list-row${off.isModeratedHidden ? ' is-hidden' : ''}`} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
              <div className="hc-list-row__body">
                <div className="hc-list-row__title-line">
                  <span className="sub-accordion__title">{off.title}</span>
                  <span className="hc-type-pill">₹{off.hourlyRate}/hr</span>
                  <StatusBadge
                    status={off.isModeratedHidden ? 'hidden' : off.isActive ? 'active' : 'hidden'}
                    label={off.isModeratedHidden ? 'Hidden by admin' : off.isActive ? 'Active' : 'Paused'}
                  />
                </div>
                <div className="hc-list-row__meta">
                  <span>{off.providerId?.name || 'Provider'}</span>
                  <span className="hc-meta-sep">·</span>
                  <span>{off.categoryId?.name || 'Category'}</span>
                  <span className="hc-meta-sep">·</span>
                  <span>Min {off.minimumBookingMinutes || 60} min</span>
                </div>
              </div>
              <div className="hc-list-row__actions">
                <Button
                  size="sm"
                  variant="outline"
                  loading={busyId === off._id}
                  icon={off.isModeratedHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                  onClick={() => handleModerateOffering(off)}
                >
                  {off.isModeratedHidden ? 'Restore' : 'Hide'}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

export default ProvidersModeration;
