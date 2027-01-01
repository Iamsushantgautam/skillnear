import React, { useState } from 'react';
import { Download, CheckCircle2, Clock, AlertTriangle, XCircle, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import Button from '../ui/Button';
import StatusBadge from '../dashboard/shared/StatusBadge';
import { formatMoney } from '../../utils/serviceOptions';
import { formatDateOnly } from '../../utils/bookingTime';

const STATUS_META = {
  PENDING_REVIEW: {
    label: 'Pending review',
    badge: 'pending',
    icon: Clock,
    tone: 'po-notice',
    description:
      'Your application has been submitted and is in the admin verification queue. You can continue using SkillNear as a customer while we review it.',
  },
  UNDER_REVIEW: {
    label: 'Under review',
    badge: 'in_progress',
    icon: Clock,
    tone: 'po-notice',
    description:
      'An admin is currently reviewing your application and verification documents. Provider tools and the approval PDF remain hidden until a decision is made.',
  },
  CHANGES_REQUESTED: {
    label: 'Changes requested',
    badge: 'revision_requested',
    icon: AlertTriangle,
    tone: 'po-notice--warning',
    description: 'Please update the requested details and resubmit a new revision.',
  },
  REJECTED: {
    label: 'Rejected',
    badge: 'rejected',
    icon: XCircle,
    tone: 'po-notice--error',
    description: 'This application was not approved.',
  },
  APPROVED: {
    label: 'Approved',
    badge: 'approved',
    icon: CheckCircle2,
    tone: 'po-notice--success',
    description: 'Your provider profile and approved offerings are now active on SkillNear.',
  },
};

const formatDate = (val) => formatDateOnly(val, '—');

const ApplicationStatusView = ({
  application,
  onEditResubmit,
  onStartNewApplication,
  onNavigateTab,
}) => {
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  if (!application) return null;
  const meta = STATUS_META[application.status] || STATUS_META.PENDING_REVIEW;
  const Icon = meta.icon;

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const res = await api.get(`/api/provider-applications/${application._id}/pdf`, {
        responseType: 'blob',
      });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${application.applicationNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      toast.success('Approved application PDF downloaded.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not download application PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="po-wrap">
      <div className="po-status-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Icon size={22} aria-hidden="true" />
            <div>
              <h2 className="po-section__title" style={{ fontSize: 'var(--text-lg)' }}>
                Become a Provider
              </h2>
              <p className="po-section__desc">{meta.description}</p>
            </div>
          </div>
          <StatusBadge status={meta.badge} label={meta.label} />
        </div>

        <dl className="po-status-meta">
          <div>
            <dt>Application ID</dt>
            <dd>{application.applicationNumber} (Rev {application.revision || 1})</dd>
          </div>
          <div>
            <dt>{application.status === 'APPROVED' ? 'Approved date' : 'Submitted date'}</dt>
            <dd>{formatDate(application.status === 'APPROVED' ? application.approvalDate : application.submittedAt)}</dd>
          </div>
          <div>
            <dt>Current status</dt>
            <dd>{meta.label}</dd>
          </div>
        </dl>

        {/* Admin instructions / reasons */}
        {application.status === 'CHANGES_REQUESTED' && application.changeRequestReason && (
          <div className="po-notice po-notice--warning" role="alert">
            <strong>Requested corrections:</strong> {application.changeRequestReason}
          </div>
        )}

        {application.status === 'REJECTED' && application.rejectionReason && (
          <div className="po-notice po-notice--error" role="alert">
            <strong>Decision reason:</strong> {application.rejectionReason}
          </div>
        )}

        {(application.status === 'PENDING_REVIEW' || application.status === 'UNDER_REVIEW') &&
          application.reviewNotes && (
            <div className="po-notice">
              <strong>Admin instructions:</strong> {application.reviewNotes}
            </div>
          )}

        {/* Strict state gate: hide preview & PDF while pending or under review */}
        {(application.status === 'PENDING_REVIEW' || application.status === 'UNDER_REVIEW') && (
          <p className="po-section__desc">
            The full application preview, PDF download, and provider controls unlock automatically once approved by an admin.
          </p>
        )}

        {application.status === 'CHANGES_REQUESTED' && (
          <div>
            <Button variant="primary" onClick={onEditResubmit}>
              Edit &amp; resubmit revision
            </Button>
          </div>
        )}

        {application.status === 'REJECTED' && application.canReapply && (
          <div>
            <Button variant="primary" onClick={onStartNewApplication}>
              Start new application
            </Button>
          </div>
        )}

        {application.status === 'APPROVED' && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button
              variant="primary"
              loading={downloadingPdf}
              icon={<Download size={15} aria-hidden="true" />}
              onClick={handleDownloadPdf}
            >
              Download Application PDF
            </Button>
            {onNavigateTab && (
              <>
                <Button variant="outline" onClick={() => onNavigateTab('services')}>
                  My Services
                </Button>
                <Button variant="outline" onClick={() => onNavigateTab('hourly_offerings')}>
                  Hourly Rates &amp; Schedule
                </Button>
                <Button variant="outline" onClick={() => onNavigateTab('requests')}>
                  Service Requests
                </Button>
                <Button variant="outline" onClick={() => onNavigateTab('payments')}>
                  Earnings &amp; Withdrawals
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Approved summary visible ONLY after approval */}
      {application.status === 'APPROVED' && (
        <>
          <section className="po-section">
            <h3 className="po-section__title">Approved profile &amp; localities</h3>
            <dl className="po-dl">
              <div><dt>Name</dt><dd>{application.personalDetails?.fullName || '—'}</dd></div>
              <div><dt>Title</dt><dd>{application.professionalDetails?.title || '—'}</dd></div>
              <div><dt>Experience</dt><dd>{application.professionalDetails?.experienceYears || 0} years</dd></div>
              <div>
                <dt>Localities</dt>
                <dd>
                  {(application.serviceLocations || [])
                    .map((l) => `${l.localityName} (${l.pincode})`)
                    .join(', ') || '—'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="po-section">
            <h3 className="po-section__title">
              Approved offerings ({(application.selectedOfferings || []).length})
            </h3>
            <div className="po-doc-list">
              {(application.selectedOfferings || []).map((off, idx) => (
                <div key={off._id || idx} className="po-doc-card">
                  <div className="po-doc-card__info">
                    <div className="po-doc-card__name">
                      {[off.categoryName, off.serviceGroupTitle, off.subServiceTitle, off.variantTitle]
                        .filter(Boolean)
                        .join(' › ')}
                    </div>
                    <div className="po-doc-card__meta">
                      {Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0) > 0
                        ? `Service ${formatMoney(Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise) / 100, 'INR')}`
                        : ''}
                      {Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0) > 0 && off.hourlyRateInPaise > 0 ? ' · ' : ''}
                      {off.hourlyRateInPaise > 0 ? `Hourly ${formatMoney(off.hourlyRateInPaise / 100, 'INR')}/hour` : ''}
                    </div>
                  </div>
                  <StatusBadge status="approved" label="Live" />
                </div>
              ))}
            </div>
            {(application.categoryConsultations || []).length > 0 && (
              <div style={{ marginTop: 12 }}>
                <h4 className="po-section__title" style={{ fontSize: 'var(--text-sm)', marginBottom: 8 }}>
                  Consultation services
                </h4>
                <div className="po-doc-list">
                  {application.categoryConsultations.map((c, idx) => (
                    <div key={c.categoryId || idx} className="po-doc-card">
                      <div className="po-doc-card__info">
                        <div className="po-doc-card__name">{c.categoryName || c.categorySlug} consultation</div>
                        <div className="po-doc-card__meta">
                          {c.feeInPaise > 0 ? `${formatMoney(c.feeInPaise / 100, 'INR')}/visit` : 'Free'}
                          {c.description ? ` · ${c.description}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {(application.weeklySchedule || []).length > 0 && (
              <div style={{ marginTop: 12 }}>
                <h4 className="po-section__title" style={{ fontSize: 'var(--text-sm)', marginBottom: 8 }}>
                  Working time
                </h4>
                <div className="po-schedule-summary">
                  {application.weeklySchedule.map((d) => {
                    const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                    return (
                      <div key={d.dayOfWeek} className="po-schedule-summary__item">
                        <strong>{labels[d.dayOfWeek]}</strong>
                        <span>{d.isAvailable ? `${d.startHour}–${d.endHour}` : 'Closed'}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {onNavigateTab && (
              <div style={{ marginTop: 8 }}>
                <Button variant="ghost" size="sm" icon={<ArrowRight size={14} aria-hidden="true" />} onClick={() => onNavigateTab('overview')}>
                  Open Provider Dashboard
                </Button>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default ApplicationStatusView;
