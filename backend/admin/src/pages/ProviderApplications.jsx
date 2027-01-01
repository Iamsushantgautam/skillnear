import React, { useEffect, useState, useCallback } from 'react';
import { showInputDialog, showToast } from '../components/DialogProvider';
import {
  FileText,
  Download,
  Eye,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Settings,
  Search,
  Clock,
} from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatDateOnly } from '../utils/istTime';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Dropdown from '../components/Dropdown';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import { LoadingState, EmptyState, NoticeBanner } from '../components/Feedback';

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING_REVIEW', label: 'Pending' },
  { key: 'UNDER_REVIEW', label: 'Under review' },
  { key: 'CHANGES_REQUESTED', label: 'Changes requested' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
];

const BADGE_STATUS_MAP = {
  DRAFT: 'neutral',
  PENDING_REVIEW: 'pending',
  UNDER_REVIEW: 'in_progress',
  CHANGES_REQUESTED: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const formatDate = (val) => formatDateOnly(val, '—');

const formatInr = (paise) => `₹${(Number(paise || 0) / 100).toLocaleString('en-IN')}`;

const ProviderApplications = () => {
  const [applications, setApplications] = useState([]);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState({ tone: '', text: '' });

  const [statusTab, setStatusTab] = useState('PENDING_REVIEW');
  const [searchQ, setSearchQ] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [localityFilter, setLocalityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [categories, setCategories] = useState([]);

  const [selectedDetail, setSelectedDetail] = useState(null);
  const [revisions, setRevisions] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [decisionModal, setDecisionModal] = useState({ open: false, decision: '', reason: '', notes: '' });
  const [submitting, setSubmitting] = useState(false);

  const [showConfig, setShowConfig] = useState(false);
  const [config, setConfig] = useState(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusTab !== 'ALL') qs.set('status', statusTab);
      if (searchQ.trim()) qs.set('q', searchQ.trim());
      if (cityFilter.trim()) qs.set('city', cityFilter.trim());
      if (localityFilter.trim()) qs.set('locality', localityFilter.trim());
      if (categoryFilter) qs.set('category', categoryFilter);

      const { data } = await api.get(`/api/admin/provider-applications?${qs.toString()}`);
      setApplications(Array.isArray(data?.applications) ? data.applications : []);
      setCounts(data?.counts || {});
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not load applications.') });
    } finally {
      setLoading(false);
    }
  }, [statusTab, searchQ, cityFilter, localityFilter, categoryFilter]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    api.get('/api/admin/catalog/categories')
      .then((res) => setCategories(Array.isArray(res.data?.categories) ? res.data.categories : []))
      .catch(() => {});
  }, []);

  const openDetail = async (appId) => {
    setDetailLoading(true);
    try {
      const { data } = await api.get(`/api/admin/provider-applications/${appId}`);
      setSelectedDetail(data.application);
      setRevisions(Array.isArray(data.revisions) ? data.revisions : []);
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not open application.') });
    } finally {
      setDetailLoading(false);
    }
  };

  const handleMarkUnderReview = async (appId) => {
    try {
      const { data } = await api.put(`/api/admin/provider-applications/${appId}/status`, {});
      setSelectedDetail(data.application);
      setNotice({ tone: 'success', text: 'Marked application under review.' });
      loadList();
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Status update failed.') });
    }
  };

  const handleDocReview = async (appId, docId, status) => {
    const submitReview = async (note = '') => {
      const { data } = await api.put(`/api/admin/provider-applications/${appId}/documents/${docId}`, {
        status,
        note,
      });
      setSelectedDetail(data.application);
      setNotice({ tone: 'success', text: `Document marked ${status}.` });
      showToast({ message: `Document marked ${status}.`, tone: 'success' });
    };

    if (status === 'rejected') {
      await showInputDialog({
        title: 'Reject verification document',
        message: 'Explain clearly why this document was rejected so the applicant can re-upload.',
        label: 'Rejection reason',
        placeholder: 'e.g. Document is blurry or expired',
        required: true,
        minLength: 3,
        maxLength: 500,
        multiline: true,
        tone: 'danger',
        confirmLabel: 'Reject document',
        onSubmit: async (reason) => {
          await submitReview(reason);
        },
      });
      return;
    }

    try {
      await submitReview('');
    } catch (err) {
      const msg = formatAdminApiError(err, 'Document update failed.');
      setNotice({ tone: 'error', text: msg });
      showToast({ message: msg, tone: 'error' });
    }
  };

  const handlePreviewDoc = async (appId, doc) => {
    try {
      const res = await api.get(`/api/provider-applications/${appId}/documents/${doc._id}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not preview document.') });
    }
  };

  const handleDownloadPdf = async (app) => {
    try {
      const res = await api.get(`/api/provider-applications/${app._id}/pdf`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${app.applicationNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not download PDF.') });
    }
  };

  const submitDecision = async () => {
    if (!selectedDetail || submitting) return;
    if (
      (decisionModal.decision === 'CHANGES_REQUESTED' || decisionModal.decision === 'REJECTED') &&
      !decisionModal.reason.trim()
    ) {
      setNotice({ tone: 'error', text: 'Please enter a clear reason for the applicant.' });
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await api.put(
        `/api/admin/provider-applications/${selectedDetail._id}/decision`,
        {
          decision: decisionModal.decision,
          reason: decisionModal.reason.trim(),
          reviewNotes: decisionModal.notes.trim(),
        }
      );
      setSelectedDetail(data.application);
      setDecisionModal({ open: false, decision: '', reason: '', notes: '' });
      setNotice({
        tone: 'success',
        text: `Application ${data.application.applicationNumber} marked ${data.application.status}.`,
      });
      loadList();
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not save decision.') });
    } finally {
      setSubmitting(false);
    }
  };

  const openConfigPanel = async () => {
    setShowConfig(true);
    try {
      const { data } = await api.get('/api/admin/provider-applications/config');
      setConfig(data.config);
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not load document requirement settings.') });
    }
  };

  const saveConfig = async () => {
    if (!config || savingConfig) return;
    setSavingConfig(true);
    try {
      const { data } = await api.put('/api/admin/provider-applications/config', config);
      setConfig(data.config);
      setShowConfig(false);
      setNotice({ tone: 'success', text: 'Document & onboarding policy updated.' });
    } catch (err) {
      setNotice({ tone: 'error', text: formatAdminApiError(err, 'Could not save policy.') });
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Provider Applications"
        description="Review onboarding applications, verify encrypted documents, and approve providers atomically."
        actions={
          <Button variant="secondary" size="sm" icon={<Settings size={15} />} onClick={openConfigPanel}>
            Verification policy
          </Button>
        }
      />

      {notice.text && (
        <NoticeBanner
          tone={notice.tone === 'error' ? 'danger' : 'success'}
          message={notice.text}
          onDismiss={() => setNotice({ tone: '', text: '' })}
        />
      )}

      {/* Status Tabs */}
      <div className="hc-tabs" role="tablist" aria-label="Application status">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={statusTab === t.key}
            className={`hc-tab${statusTab === t.key ? ' is-active' : ''}`}
            onClick={() => setStatusTab(t.key)}
          >
            {t.label}
            {t.key !== 'ALL' && counts[t.key] > 0 ? ` (${counts[t.key]})` : ''}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-ink-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32, width: '100%' }}
            placeholder="Search name, ID, email…"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
        </div>
        <input
          className="input"
          placeholder="City (e.g. Lucknow)"
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
        />
        <input
          className="input"
          placeholder="Locality or PIN"
          value={localityFilter}
          onChange={(e) => setLocalityFilter(e.target.value)}
        />
        <Dropdown
          ariaLabel="Filter by category"
          value={categoryFilter}
          placeholder="All categories"
          onChange={(val) => setCategoryFilter(val)}
          options={[
            { value: '', label: 'All categories' },
            ...categories.map((cat) => ({
              value: String(cat.slug),
              label: cat.title || cat.name,
            })),
          ]}
        />
      </div>

      {loading ? (
        <LoadingState label="Loading provider applications…" />
      ) : applications.length === 0 ? (
        <EmptyState
          icon={<FileText size={28} strokeWidth={1.5} />}
          title="No applications match"
          description="Try switching status tabs or clearing filters."
        />
      ) : (
        <div className="hc-list">
          {applications.map((app) => (
            <div key={app._id} className="hc-list-row" style={{ alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14 }}>{app.personalDetails?.fullName || 'Applicant'}</strong>
                  <span className="hc-type-pill">{app.applicationNumber} · Rev {app.revision}</span>
                  <StatusBadge status={BADGE_STATUS_MAP[app.status] || 'neutral'} label={app.status.replace(/_/g, ' ')} />
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', marginTop: 4 }}>
                  {app.professionalDetails?.title || '—'} · {app.personalDetails?.email || '—'} ·{' '}
                  {(app.serviceLocations || []).map((l) => `${l.localityName} (${l.pincode})`).join(', ') || 'No locality'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                  {(app.selectedOfferings || []).length} offerings · {(app.documents || []).length} documents · Submitted {formatDate(app.submittedAt)}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                {app.status === 'APPROVED' && (
                  <Button variant="ghost" size="sm" icon={<Download size={14} />} onClick={() => handleDownloadPdf(app)}>
                    PDF
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => openDetail(app._id)}>
                  Review
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Application Detail Modal */}
      {selectedDetail && (
        <Modal
          onClose={() => setSelectedDetail(null)}
          title={`${selectedDetail.applicationNumber} — Rev ${selectedDetail.revision}`}
          size="lg"
        >
          {detailLoading ? (
            <LoadingState label="Loading application details…" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <StatusBadge
                  status={BADGE_STATUS_MAP[selectedDetail.status] || 'neutral'}
                  label={selectedDetail.status.replace(/_/g, ' ')}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selectedDetail.status === 'PENDING_REVIEW' && (
                    <Button size="sm" variant="secondary" icon={<Clock size={14} />} onClick={() => handleMarkUnderReview(selectedDetail._id)}>
                      Mark under review
                    </Button>
                  )}
                  {['PENDING_REVIEW', 'UNDER_REVIEW'].includes(selectedDetail.status) && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<AlertTriangle size={14} />}
                        onClick={() => setDecisionModal({ open: true, decision: 'CHANGES_REQUESTED', reason: '', notes: '' })}
                      >
                        Request changes
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<XCircle size={14} />}
                        onClick={() => setDecisionModal({ open: true, decision: 'REJECTED', reason: '', notes: '' })}
                      >
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<CheckCircle size={14} />}
                        onClick={() => setDecisionModal({ open: true, decision: 'APPROVED', reason: '', notes: '' })}
                      >
                        Approve
                      </Button>
                    </>
                  )}
                  {selectedDetail.status === 'APPROVED' && (
                    <Button size="sm" variant="primary" icon={<Download size={14} />} onClick={() => handleDownloadPdf(selectedDetail)}>
                      Download PDF
                    </Button>
                  )}
                </div>
              </div>

              <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Personal &amp; professional details</h4>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  <div><strong>Name:</strong> {selectedDetail.personalDetails?.fullName}</div>
                  <div><strong>Email / Phone:</strong> {selectedDetail.personalDetails?.email} / {selectedDetail.personalDetails?.phone}</div>
                  {selectedDetail.personalDetails?.businessName && (
                    <div><strong>Business:</strong> {selectedDetail.personalDetails.businessName}</div>
                  )}
                  <div><strong>Title:</strong> {selectedDetail.professionalDetails?.title} ({selectedDetail.professionalDetails?.experienceYears || 0} yrs)</div>
                  <div><strong>Description:</strong> {selectedDetail.professionalDetails?.description}</div>
                </div>
              </section>

              <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Service localities</h4>
                {(selectedDetail.serviceLocations || []).map((loc) => (
                  <div key={loc.localityId} style={{ fontSize: 13 }}>
                    {loc.localityName}, {loc.city} ({loc.pincode}) — {loc.radiusKm || 5} km radius
                  </div>
                ))}
              </section>

              <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Documents (encrypted private vault)</h4>
                {(selectedDetail.documents || []).map((doc) => (
                  <div
                    key={doc._id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 0',
                      borderBottom: '1px solid var(--color-rule)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ fontSize: 13 }}>
                      <strong>{doc.label || doc.docType}</strong>
                      {doc.maskedId ? ` · ${doc.maskedId}` : ''}
                      <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                        {doc.originalName} · Status: {doc.verificationStatus}
                        {doc.rejectionNote ? ` — ${doc.rejectionNote}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button size="sm" variant="ghost" icon={<Eye size={13} />} onClick={() => handlePreviewDoc(selectedDetail._id, doc)}>
                        View
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => handleDocReview(selectedDetail._id, doc._id, 'verified')}>
                        Verify
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => handleDocReview(selectedDetail._id, doc._id, 'rejected')}>
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </section>

              <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Selected offerings &amp; pricing</h4>
                {(selectedDetail.selectedOfferings || []).map((off, idx) => (
                  <div key={off._id || idx} style={{ padding: '6px 0', fontSize: 13, borderBottom: '1px solid var(--color-rule)' }}>
                    <strong>{[off.categoryName, off.serviceGroupTitle, off.subServiceTitle, off.variantTitle].filter(Boolean).join(' › ')}</strong>
                    <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                      Mode: {off.bookingMode} · Catalog Fixed: {off.fixedPriceInPaise > 0 ? `${formatInr(off.fixedPriceInPaise)}/service` : 'N/A'}
                      {off.proposedFixedPriceInPaise > 0 && off.proposedFixedPriceInPaise !== off.fixedPriceInPaise
                        ? ` · Proposed: ${formatInr(off.proposedFixedPriceInPaise)}/service`
                        : ''}
                      {off.bookingMode !== 'FIXED_PRICE' ? ` · Hourly: ${formatInr(off.hourlyRateInPaise)}/hour` : ''}
                    </div>
                  </div>
                ))}
              </section>

              {(selectedDetail.categoryConsultations || []).length > 0 && (
                <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 8px' }}>Category consultation services</h4>
                  {selectedDetail.categoryConsultations.map((c, idx) => (
                    <div key={c.categoryId || idx} style={{ padding: '5px 0', fontSize: 13, borderBottom: '1px solid var(--color-rule)' }}>
                      <strong>{c.categoryName || c.categorySlug}</strong> — {c.feeInPaise > 0 ? formatInr(c.feeInPaise) : 'Free'}
                      {c.description && <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>{c.description}</div>}
                    </div>
                  ))}
                </section>
              )}

              {(selectedDetail.weeklySchedule || []).length > 0 && (
                <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 8px' }}>Working time</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 6, fontSize: 12 }}>
                    {selectedDetail.weeklySchedule.map((d) => {
                      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                      return (
                        <div key={d.dayOfWeek} style={{ padding: '4px 8px', border: '1px solid var(--color-rule)', borderRadius: 4 }}>
                          <strong>{dayNames[d.dayOfWeek]}:</strong>{' '}
                          {d.isAvailable ? `${d.startHour}–${d.endHour}` : 'Off'}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {revisions.length > 1 && (
                <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                  <h4 style={{ margin: '0 0 8px' }}>Revision history</h4>
                  {revisions.map((r) => (
                    <div key={r._id} style={{ fontSize: 12, padding: '4px 0' }}>
                      Rev {r.revision} — {r.status} ({formatDate(r.submittedAt)})
                    </div>
                  ))}
                </section>
              )}

              <section style={{ borderTop: '1px solid var(--color-rule)', paddingTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Audit trail</h4>
                {(selectedDetail.auditLog || []).map((entry, idx) => (
                  <div key={idx} style={{ fontSize: 12, color: 'var(--color-ink-muted)', padding: '3px 0' }}>
                    [{formatDate(entry.at)}] <strong>{entry.action}</strong> ({entry.actorRole}) — {entry.note}
                  </div>
                ))}
              </section>
            </div>
          )}
        </Modal>
      )}

      {/* Decision Modal */}
      {decisionModal.open && (
        <Modal
          onClose={() => setDecisionModal({ open: false, decision: '', reason: '', notes: '' })}
          title={`Confirm decision: ${decisionModal.decision.replace(/_/g, ' ')}`}
        >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(decisionModal.decision === 'CHANGES_REQUESTED' || decisionModal.decision === 'REJECTED') && (
            <div>
              <label className="field-label">Reason (shown to applicant) *</label>
              <textarea
                className="input"
                rows={3}
                style={{ width: '100%' }}
                value={decisionModal.reason}
                onChange={(e) => setDecisionModal((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="Explain clearly what needs correction or why it was rejected."
              />
            </div>
          )}
          <div>
            <label className="field-label">Internal / review notes (optional)</label>
            <textarea
              className="input"
              rows={2}
              style={{ width: '100%' }}
              value={decisionModal.notes}
              onChange={(e) => setDecisionModal((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" onClick={() => setDecisionModal({ open: false, decision: '', reason: '', notes: '' })}>
              Cancel
            </Button>
            <Button
              variant={decisionModal.decision === 'REJECTED' ? 'danger' : 'primary'}
              loading={submitting}
              onClick={submitDecision}
            >
              Confirm {decisionModal.decision.replace(/_/g, ' ').toLowerCase()}
            </Button>
          </div>
        </div>
      </Modal>
      )}

      {/* Document & Policy Config Modal */}
      {showConfig && (
        <Modal
          onClose={() => setShowConfig(false)}
          title="Onboarding & verification policy"
        >
        {!config ? (
          <LoadingState label="Loading settings…" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(config.requireIdentityDocument)}
                onChange={(e) => setConfig((prev) => ({ ...prev, requireIdentityDocument: e.target.checked }))}
              />
              Require at least one identity document
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(config.requireSkillCertificate)}
                onChange={(e) => setConfig((prev) => ({ ...prev, requireSkillCertificate: e.target.checked }))}
              />
              Require skill / professional certificate
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(config.allowReapplyAfterReject)}
                onChange={(e) => setConfig((prev) => ({ ...prev, allowReapplyAfterReject: e.target.checked }))}
              />
              Allow reapplication after rejection
            </label>
            <div>
              <label className="field-label">Reapply cooldown (days)</label>
              <input
                type="number"
                min="0"
                max="365"
                className="input"
                value={config.reapplyCooldownDays || 0}
                onChange={(e) => setConfig((prev) => ({ ...prev, reapplyCooldownDays: Number(e.target.value) }))}
              />
            </div>
            <div>
              <label className="field-label">Retention after rejection (days)</label>
              <input
                type="number"
                min="7"
                max="365"
                className="input"
                value={config.retentionDaysAfterReject || 90}
                onChange={(e) => setConfig((prev) => ({ ...prev, retentionDaysAfterReject: Number(e.target.value) }))}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button variant="secondary" onClick={() => setShowConfig(false)}>Cancel</Button>
              <Button variant="primary" loading={savingConfig} onClick={saveConfig}>Save policy</Button>
            </div>
          </div>
        )}
      </Modal>
      )}
    </div>
  );
};

export default ProviderApplications;
