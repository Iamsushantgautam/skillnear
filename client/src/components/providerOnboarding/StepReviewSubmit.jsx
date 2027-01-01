import React from 'react';
import { Pencil } from 'lucide-react';
import Button from '../ui/Button';
import { formatMoney } from '../../utils/serviceOptions';

const DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const StepReviewSubmit = ({
  personalDetails,
  professionalDetails,
  serviceLocations = [],
  documents = [],
  selectedOfferings = [],
  categoryConsultations = [],
  weeklySchedule = [],
  accuracyConfirmed,
  setAccuracyConfirmed,
  termsAccepted,
  setTermsAccepted,
  documentConsentAccepted,
  setDocumentConsentAccepted,
  onEditStep,
  isResubmit = false,
}) => (
  <div className="dash-stack" style={{ gap: 'var(--space-4)' }}>
    {/* Personal & Professional */}
    <section className="po-section">
      <div className="po-section__head">
        <div>
          <h2 className="po-section__title">Personal &amp; professional summary</h2>
        </div>
        <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(1)}>
          Edit
        </Button>
      </div>
      <dl className="po-dl">
        <div><dt>Full name</dt><dd>{personalDetails.fullName || '—'}</dd></div>
        <div><dt>Email</dt><dd>{personalDetails.email || '—'}</dd></div>
        <div><dt>Mobile</dt><dd>{personalDetails.phone || '—'}</dd></div>
        <div><dt>Business name</dt><dd>{personalDetails.businessName || '—'}</dd></div>
        <div><dt>Title</dt><dd>{professionalDetails.title || '—'}</dd></div>
        <div><dt>Experience</dt><dd>{professionalDetails.experienceYears || 0} years</dd></div>
      </dl>
      {professionalDetails.description && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {professionalDetails.description}
        </p>
      )}
    </section>

    {/* Service Localities */}
    <section className="po-section">
      <div className="po-section__head">
        <h2 className="po-section__title">Service localities ({serviceLocations.length})</h2>
        <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(1)}>
          Edit
        </Button>
      </div>
      <div className="po-loc-list">
        {serviceLocations.map((loc) => (
          <div key={loc.localityId} className="po-loc-row">
            <div>
              <strong style={{ fontSize: 'var(--text-sm)' }}>{loc.localityName}</strong>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                {loc.city}, {loc.state} · PIN {loc.pincode} · Radius {loc.radiusKm || 5} km
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>

    {/* Documents Checklist */}
    <section className="po-section">
      <div className="po-section__head">
        <h2 className="po-section__title">Uploaded documents ({documents.length})</h2>
        <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(1)}>
          Edit
        </Button>
      </div>
      {documents.length === 0 ? (
        <p className="po-notice">No documents uploaded.</p>
      ) : (
        <div className="po-doc-list">
          {documents.map((doc) => (
            <div key={doc._id} className="po-doc-card">
              <div className="po-doc-card__info">
                <div className="po-doc-card__name">
                  {doc.label || doc.docType}
                  {doc.maskedId ? ` · ${doc.maskedId}` : ''}
                </div>
                <div className="po-doc-card__meta">{doc.originalName}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>

    {/* Selected Services & Pricing */}
    <section className="po-section">
      <div className="po-section__head">
        <h2 className="po-section__title">Selected services &amp; pricing ({selectedOfferings.length})</h2>
        <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(2)}>
          Edit
        </Button>
      </div>
      <div className="po-doc-list">
        {selectedOfferings.map((off) => {
          const label = [off.categoryName, off.serviceGroupTitle, off.subServiceTitle, off.variantTitle]
            .filter(Boolean)
            .join(' › ');
          return (
            <div key={`${off.serviceGroupId}-${off.subServiceId}-${off.variantId}`} className="po-doc-card">
              <div className="po-doc-card__info">
                <div className="po-doc-card__name">{label}</div>
                <div className="po-doc-card__meta">
                  Mode: {off.bookingMode === 'FIXED_PRICE' ? 'Service price only' : off.bookingMode === 'HOURLY_PROVIDER' ? 'Hourly' : 'Fixed + Hourly'}
                  {' · '}
                  Service: {Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0) > 0
                    ? `${formatMoney(Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise) / 100, 'INR')}`
                    : 'Catalog rate'}
                  {off.proposedFixedPriceInPaise > 0 && off.fixedPriceInPaise > 0 && off.proposedFixedPriceInPaise !== off.fixedPriceInPaise
                    ? ` (Catalog ${formatMoney(off.fixedPriceInPaise / 100, 'INR')})`
                    : ''}
                  {off.bookingMode !== 'FIXED_PRICE'
                    ? ` · Hourly: ${formatMoney((off.hourlyRateInPaise || 0) / 100, 'INR')}/hour`
                    : ''}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>

    {/* Category Consultation Services */}
    {categoryConsultations.length > 0 && (
      <section className="po-section">
        <div className="po-section__head">
          <h2 className="po-section__title">Category consultation services ({categoryConsultations.length})</h2>
          <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(2)}>
            Edit
          </Button>
        </div>
        <div className="po-doc-list">
          {categoryConsultations.map((c) => (
            <div key={c.categoryId || c.categorySlug} className="po-doc-card">
              <div className="po-doc-card__info">
                <div className="po-doc-card__name">{c.categoryName || c.categorySlug} consultation</div>
                <div className="po-doc-card__meta">
                  {c.feeInPaise > 0 ? `${formatMoney(c.feeInPaise / 100, 'INR')}/visit` : 'Free consultation'}
                  {c.description ? ` · ${c.description}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    )}

    {/* Working Time */}
    <section className="po-section">
      <div className="po-section__head">
        <h2 className="po-section__title">Working time</h2>
        <Button variant="ghost" size="sm" icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onEditStep(3)}>
          Edit
        </Button>
      </div>
      <div className="po-schedule-summary">
        {weeklySchedule.map((d) => (
          <div key={d.dayOfWeek} className="po-schedule-summary__item">
            <strong>{DAY_LABELS[d.dayOfWeek]}</strong>
            <span>{d.isAvailable ? `${d.startHour}–${d.endHour}` : 'Closed'}</span>
          </div>
        ))}
      </div>
    </section>

    {/* Required Confirmations */}
    <section className="po-section">
      <h2 className="po-section__title">
        {isResubmit ? 'Confirm corrections & resubmit' : 'Confirm & submit'}
      </h2>
      <div className="po-consent-list">
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={accuracyConfirmed}
            onChange={(e) => setAccuracyConfirmed(e.target.checked)}
          />
          <span>I confirm all personal, locality, service, and pricing details are accurate.</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
          />
          <span>I agree to the SkillNear provider terms and fixed catalog pricing policy.</span>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={documentConsentAccepted}
            onChange={(e) => setDocumentConsentAccepted(e.target.checked)}
          />
          <span>I consent to encrypted private verification processing of my uploaded documents.</span>
        </label>
      </div>
    </section>
  </div>
);

export default StepReviewSubmit;
