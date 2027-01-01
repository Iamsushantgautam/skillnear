import React, { useCallback, useEffect, useState } from 'react';
import { Check, ArrowLeft, ArrowRight, Save, FileCheck2, ShieldCheck, Briefcase, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { clampPhoneDigits, focusFirstInvalidField } from '../../utils/validationRules';
import { clearFieldError } from '../../utils/formErrors';

const STEP1_FIELD_IDS = {
  fullName: 'po-fullName',
  phone: 'po-phone',
  title: 'po-prof-title',
  description: 'po-bio',
  serviceLocations: 'po-loc-select',
  documents: 'po-doc-num',
};
import Button from '../ui/Button';
import ErrorState from '../ui/ErrorState';
import { LoadingBoundary, SkeletonText } from '../ui/Skeleton';
import StepPersonalLocalityDocs from './StepPersonalLocalityDocs';
import StepServicesPricing from './StepServicesPricing';
import StepWorkingTime, { DEFAULT_WEEKLY_SCHEDULE } from './StepWorkingTime';
import StepReviewSubmit from './StepReviewSubmit';
import ApplicationStatusView from './ApplicationStatusView';
import '../../styles/Dashboard.css';
import '../../styles/ProviderOnboarding.css';

const STEPS = [
  { num: 1, title: 'Details & Docs', meta: 'Profile, locality, ID' },
  { num: 2, title: 'Services & Pricing', meta: 'Catalog & rates' },
  { num: 3, title: 'Working Time', meta: 'Days & shift hours' },
  { num: 4, title: 'Review & Submit', meta: 'Confirm application' },
];

const parseTimeMins = (str = '') => {
  const m = String(str).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
};

const BecomeProviderWizard = ({ onNavigateTab = null }) => {
  const { user } = useAuthStore();
  const [config, setConfig] = useState(null);
  const [professions, setProfessions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const [step, setStep] = useState(1);
  const [editingMode, setEditingMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [step1Errors, setStep1Errors] = useState({});

  const [personalDetails, setPersonalDetails] = useState({
    fullName: user?.name || '',
    email: user?.email || '',
    phone: clampPhoneDigits(user?.phone || ''),
    profileImage: user?.avatar || '',
    businessName: '',
  });
  const [professionalDetails, setProfessionalDetails] = useState({
    title: '',
    experienceYears: 1,
    description: '',
  });
  const [serviceLocations, setServiceLocations] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [selectedProfessionIds, setSelectedProfessionIds] = useState([]);
  const [selectedSkillKeys, setSelectedSkillKeys] = useState([]);
  const [selectedOfferings, setSelectedOfferings] = useState([]);
  const [categoryConsultations, setCategoryConsultations] = useState([]);
  const [weeklySchedule, setWeeklySchedule] = useState(DEFAULT_WEEKLY_SCHEDULE);
  const [accuracyConfirmed, setAccuracyConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [documentConsentAccepted, setDocumentConsentAccepted] = useState(false);

  const hydrateFromApplication = useCallback((app) => {
    if (!app) return;
    setApplication(app);
    if (app.personalDetails) {
      setPersonalDetails({
        fullName: app.personalDetails.fullName || user?.name || '',
        email: app.personalDetails.email || user?.email || '',
        phone: clampPhoneDigits(app.personalDetails.phone || user?.phone || ''),
        profileImage: app.personalDetails.profileImage || user?.avatar || '',
        businessName: app.personalDetails.businessName || '',
      });
    }
    if (app.professionalDetails) {
      setProfessionalDetails({
        title: app.professionalDetails.title || '',
        experienceYears: app.professionalDetails.experienceYears ?? 1,
        description: app.professionalDetails.description || '',
      });
    }
    if (Array.isArray(app.serviceLocations)) setServiceLocations(app.serviceLocations);
    if (Array.isArray(app.documents)) setDocuments(app.documents);
    if (Array.isArray(app.selectedProfessionIds)) {
      setSelectedProfessionIds(app.selectedProfessionIds.map(String));
    }
    if (Array.isArray(app.selectedSkillKeys)) {
      setSelectedSkillKeys(app.selectedSkillKeys);
    }
    if (Array.isArray(app.selectedOfferings)) setSelectedOfferings(app.selectedOfferings);
    if (Array.isArray(app.categoryConsultations)) setCategoryConsultations(app.categoryConsultations);
    if (Array.isArray(app.weeklySchedule) && app.weeklySchedule.length > 0) {
      setWeeklySchedule(app.weeklySchedule);
    }
    if (app.accuracyConfirmed !== undefined) setAccuracyConfirmed(Boolean(app.accuracyConfirmed));
    if (app.termsAccepted !== undefined) setTermsAccepted(Boolean(app.termsAccepted));
    if (app.documentConsentAccepted !== undefined) {
      setDocumentConsentAccepted(Boolean(app.documentConsentAccepted));
    }
  }, [user?.name, user?.email, user?.phone, user?.avatar]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.get('/api/provider-applications/config', { signal: controller.signal }),
      api.get('/api/provider-applications/me', { signal: controller.signal }),
      api.get('/api/provider-applications/catalog', { signal: controller.signal }),
    ])
      .then(([cfgRes, meRes, catalogRes]) => {
        if (controller.signal.aborted) return;
        setConfig(cfgRes.data);
        setProfessions(Array.isArray(catalogRes.data?.professions) ? catalogRes.data.professions : []);
        setCategories(Array.isArray(catalogRes.data?.categories) ? catalogRes.data.categories : []);
        setServices(Array.isArray(catalogRes.data?.services) ? catalogRes.data.services : []);
        const app = meRes.data?.application || null;
        if (app) {
          hydrateFromApplication(app);
          setEditingMode(false);
        } else {
          setApplication(null);
          setEditingMode(false);
        }
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setError(err?.response?.data?.message || 'Unable to load Become a Provider onboarding.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [retryCount, hydrateFromApplication]);

  const buildDraftPayload = () => ({
    personalDetails,
    professionalDetails,
    serviceLocations,
    selectedProfessionIds,
    selectedSkillKeys,
    selectedOfferings: selectedOfferings.map((o) => ({
      categoryId: o.categoryId,
      serviceGroupId: o.serviceGroupId,
      subServiceId: o.subServiceId || '',
      variantId: o.variantId || 'base',
      bookingMode: o.bookingMode || 'BOTH',
      proposedFixedPriceInPaise:
        o.proposedFixedPriceInPaise !== undefined
          ? Number(o.proposedFixedPriceInPaise)
          : Number(o.fixedPriceInPaise || 0),
      hourlyRateInPaise: o.hourlyRateInPaise || 0,
      localityIds: o.localityIds || [],
    })),
    categoryConsultations: categoryConsultations
      .filter((c) => c.enabled !== false)
      .map((c) => ({
        categoryId: c.categoryId,
        categorySlug: c.categorySlug,
        categoryName: c.categoryName,
        ...(c.professionId ? { professionId: c.professionId, professionName: c.professionName || '' } : {}),
        enabled: true,
        feeInPaise: Number(c.feeInPaise || 0),
        description: c.description || '',
      })),
    weeklySchedule,
    accuracyConfirmed,
    termsAccepted,
    documentConsentAccepted,
  });

  const saveDraft = async ({ silent = false } = {}) => {
    setSaving(true);
    try {
      const { data } = await api.post('/api/provider-applications/draft', buildDraftPayload());
      if (data?.application) {
        hydrateFromApplication(data.application);
      }
      if (!silent) toast.success('Draft saved.');
      return data?.application?._id || application?._id || '';
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save draft.');
      return '';
    } finally {
      setSaving(false);
    }
  };

  const ensureDraft = async () => {
    if (application?._id && (application.status === 'DRAFT' || application.status === 'CHANGES_REQUESTED')) {
      return application._id;
    }
    return saveDraft({ silent: true });
  };

  const validateStep1 = () => {
    const nextErrors = {};
    if (!personalDetails.fullName.trim() || personalDetails.fullName.trim().length < 2) {
      nextErrors.fullName = 'Enter your full name.';
    }
    if (!personalDetails.phone.trim() || personalDetails.phone.replace(/\D/g, '').length !== 10) {
      nextErrors.phone = 'Enter a valid 10-digit mobile number.';
    }
    if (!professionalDetails.title.trim()) {
      nextErrors.title = 'Enter your professional title.';
    }
    if (!professionalDetails.description.trim() || professionalDetails.description.trim().length < 10) {
      nextErrors.description = 'Add a short professional description (minimum 10 characters).';
    }
    if (serviceLocations.length === 0) {
      nextErrors.serviceLocations = 'Add at least one Lucknow service locality.';
    }
    const requireId = config?.documents?.requireIdentityDocument !== false;
    const accepted = config?.documents?.acceptedIdentityDocTypes || [
      'aadhaar',
      'pan',
      'driving_licence',
      'voter_id',
    ];
    if (requireId && !documents.some((d) => accepted.includes(d.docType))) {
      nextErrors.documents = 'Upload at least one accepted identity document before continuing.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setStep1Errors(nextErrors);
      setStep(1);
      window.requestAnimationFrame(() => focusFirstInvalidField(nextErrors, STEP1_FIELD_IDS));
      return false;
    }
    setStep1Errors({});
    return true;
  };

  const validateStep2 = () => {
    if (new Set(selectedProfessionIds.map(String)).size > 3) { toast.error("Select at most 3 professional roles."); return false; }
    if (professions.length > 0 && selectedProfessionIds.length === 0) {
      toast.error('Select at least one profession.');
      return false;
    }
    if (selectedOfferings.length === 0) {
      toast.error('Select at least one service or variant.');
      return false;
    }
    const categoryKeys = new Set(
      selectedOfferings
        .map((o) => String(o.categoryId || o.categorySlug || '').toLowerCase())
        .filter(Boolean)
    );
    const badConsult = (categoryConsultations || []).some(
      (c) =>
        c?.enabled !== false &&
        categoryKeys.size > 0 &&
        !categoryKeys.has(String(c.categoryId || c.categorySlug || '').toLowerCase())
    );
    if (badConsult) {
      toast.error('Consultation category must match your selected service category.');
      return false;
    }
    for (const off of selectedOfferings) {
      if (
        (off.bookingMode === 'HOURLY_PROVIDER' || off.bookingMode === 'BOTH') &&
        Number(off.hourlyRateInPaise || 0) < 5000
      ) {
        toast.error(
          `Set an hourly rate of at least ₹50/hour for "${off.variantTitle || off.subServiceTitle || off.serviceGroupTitle}".`
        );
        return false;
      }
      const proposed = Number(off.proposedFixedPriceInPaise ?? off.fixedPriceInPaise ?? 0);
      if (proposed > 0 && proposed < 100) {
        toast.error(
          `Service price must be at least ₹1 for "${off.variantTitle || off.subServiceTitle || off.serviceGroupTitle}".`
        );
        return false;
      }
    }
    return true;
  };

  const validateStep3 = () => {
    const openDays = (weeklySchedule || []).filter((d) => d.isAvailable);
    if (openDays.length === 0) {
      toast.error('Enable at least one working day.');
      return false;
    }
    for (const d of openDays) {
      const s = parseTimeMins(d.startHour);
      const e = parseTimeMins(d.endHour);
      if (s === null || e === null || e <= s) {
        toast.error('End time must be after start time on every open day.');
        return false;
      }
    }
    return true;
  };

  const handleNext = async () => {
    if (step === 1 && !validateStep1()) return;
    if (step === 2 && !validateStep2()) return;
    if (step === 3 && !validateStep3()) return;
    const savedId = await saveDraft({ silent: true });
    if (!savedId) return;
    setStep((prev) => Math.min(4, prev + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitFinal = async () => {
    if (!validateStep1() || !validateStep2() || !validateStep3()) return;
    if (!accuracyConfirmed || !termsAccepted || !documentConsentAccepted) {
      toast.error('Please accept all three confirmations before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const savedId = await saveDraft({ silent: true });
      if (!savedId) return;

      const isResubmit = application?.status === 'CHANGES_REQUESTED';
      const endpoint = isResubmit
        ? `/api/provider-applications/${savedId}/resubmit`
        : `/api/provider-applications/${savedId}/submit`;

      const idempotencyKey = `pa-${savedId}-rev${application?.revision || 1}-${Date.now()}`;
      const { data } = await api.post(endpoint, { idempotencyKey });
      if (data?.application) {
        setApplication(data.application);
        setEditingMode(false);
        toast.success(
          isResubmit
            ? 'Updated revision submitted for admin review.'
            : 'Application submitted! You can track status here.'
        );
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading provider application" className="po-wrap">
        <div style={{ display: 'flex', gap: 10 }}>
          {[1, 2, 3, 4].map((i) => (
            <SkeletonText key={i} loading width="25%" height={40} />
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
          <SkeletonText loading width="36%" height={20} />
          <SkeletonText loading lines={4} width="100%" lastLineWidth="68%" height={16} gap={14} />
        </div>
      </LoadingBoundary>
    );
  }

  if (error) {
    return (
      <div className="po-wrap">
        <ErrorState
          title="Could not load Become a Provider"
          message={error}
          onRetry={() => {
            setLoading(true);
            setRetryCount((c) => c + 1);
          }}
        />
      </div>
    );
  }

  if (application && application.status !== 'DRAFT' && !editingMode) {
    return (
      <ApplicationStatusView
        application={application}
        onNavigateTab={onNavigateTab}
        onEditResubmit={() => {
          setEditingMode(true);
          setStep(1);
        }}
        onStartNewApplication={() => {
          setApplication(null);
          setDocuments([]);
          setSelectedOfferings([]);
          setCategoryConsultations([]);
          setWeeklySchedule(DEFAULT_WEEKLY_SCHEDULE);
          setAccuracyConfirmed(false);
          setTermsAccepted(false);
          setDocumentConsentAccepted(false);
          setEditingMode(true);
          setStep(1);
        }}
      />
    );
  }

  if (!editingMode) {
    const hasDraft = application?.status === 'DRAFT';
    const docLabels = config?.documents?.labels || {};
    const acceptedDocs = (config?.documents?.acceptedIdentityDocTypes || [
      'aadhaar',
      'pan',
      'driving_licence',
      'voter_id',
    ]).map((key) => docLabels[key] || key);
    const maxMb = config?.documents?.maxFileSizeMb || 5;

    return (
      <div className="po-wrap">
        <section className="po-intro-hero" aria-label="Become a Provider overview">
          <div className="po-intro-copy">
            <h2 className="po-intro-title">
              Offer local home services on your existing SkillNear account
            </h2>
            <p className="po-intro-desc">
              Complete a short four-step application to serve customers in Lucknow. Your customer account stays active while our team reviews your details.
            </p>
            <div className="po-intro-cta-row">
              <Button
                variant="primary"
                onClick={() => {
                  setEditingMode(true);
                  setStep(1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                {hasDraft ? 'Continue application' : 'Apply to Become a Provider'}
                <ArrowRight size={15} aria-hidden="true" />
              </Button>
              {hasDraft && (
                <span className="po-section__desc">
                  Saved draft: {application.applicationNumber}
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="po-section" aria-label="Application steps">
          <h3 className="po-section__title">How the 4-step application works</h3>
          <div className="po-quick-grid po-quick-grid--4">
            <div className="po-intro-step">
              <span className="dash-step__num">01</span>
              <h4 className="dash-step__title">Details, locality &amp; ID</h4>
              <p className="dash-step__desc">
                Share your profile, Lucknow service areas (PIN 226xxx), and upload one encrypted identity document.
              </p>
            </div>
            <div className="po-intro-step">
              <span className="dash-step__num">02</span>
              <h4 className="dash-step__title">Services, consultation &amp; pricing</h4>
              <p className="dash-step__desc">
                Pick catalog categories, sub-services &amp; variants, set custom &amp; hourly prices, and add category consultation.
              </p>
            </div>
            <div className="po-intro-step">
              <span className="dash-step__num">03</span>
              <h4 className="dash-step__title">Working time</h4>
              <p className="dash-step__desc">
                Configure your open days and shift hours for incoming bookings and consultations.
              </p>
            </div>
            <div className="po-intro-step">
              <span className="dash-step__num">04</span>
              <h4 className="dash-step__title">Review &amp; admin approval</h4>
              <p className="dash-step__desc">
                Submit once for verification. Provider tools and your downloadable PDF unlock after approval.
              </p>
            </div>
          </div>
        </section>

        <section className="po-section" aria-label="What you will need">
          <h3 className="po-section__title">Before you apply</h3>
          <div className="po-grid-2">
            <div className="po-intro-info-item">
              <FileCheck2 size={18} strokeWidth={1.8} aria-hidden="true" />
              <div>
                <h4 className="dash-step__title">Verification document</h4>
                <p className="dash-step__desc">
                  {config?.documents?.requireIdentityDocument !== false
                    ? `Any one of: ${acceptedDocs.join(', ')}. PDF, JPG, PNG, or WebP up to ${maxMb} MB.`
                    : `Optional supporting documents in PDF, JPG, PNG, or WebP up to ${maxMb} MB.`}
                </p>
              </div>
            </div>

            <div className="po-intro-info-item">
              <ShieldCheck size={18} strokeWidth={1.8} aria-hidden="true" />
              <div>
                <h4 className="dash-step__title">Private &amp; masked</h4>
                <p className="dash-step__desc">
                  Identity files are stored encrypted and never shown publicly. Only the last 4 digits of ID numbers are retained.
                </p>
              </div>
            </div>

            <div className="po-intro-info-item">
              <Briefcase size={18} strokeWidth={1.8} aria-hidden="true" />
              <div>
                <h4 className="dash-step__title">Service &amp; consultation jobs</h4>
                <p className="dash-step__desc">
                  Offer full catalog services plus optional inspection/consultation visits per category.
                </p>
              </div>
            </div>

            <div className="po-intro-info-item">
              <Clock size={18} strokeWidth={1.8} aria-hidden="true" />
              <div>
                <h4 className="dash-step__title">Your schedule &amp; hourly rates</h4>
                <p className="dash-step__desc">
                  Let customers pick you directly on Find a Provider during your configured working hours.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const isResubmit = application?.status === 'CHANGES_REQUESTED';

  return (
    <div className="po-wrap">
      {isResubmit && application.changeRequestReason && (
        <div className="po-notice po-notice--warning" role="alert">
          <strong>Admin requested changes:</strong> {application.changeRequestReason}
        </div>
      )}

      {/* Clean 4-Step Stepper */}
      <nav className="po-stepper po-stepper--4" aria-label="Onboarding progress">
        {STEPS.map((s) => {
          const isActive = step === s.num;
          const isDone = step > s.num;
          return (
            <button
              key={s.num}
              type="button"
              className={`po-step${isActive ? ' is-active' : ''}${isDone ? ' is-done' : ''}`}
              aria-current={isActive ? 'step' : undefined}
              disabled={s.num > step && !application?._id}
              onClick={() => {
                if (s.num < step) setStep(s.num);
              }}
            >
              <span className="po-step__num">
                {isDone ? <Check size={13} strokeWidth={2.5} aria-hidden="true" /> : s.num}
              </span>
              <span className="po-step__text">
                <span className="po-step__title">{s.title}</span>
                <span className="po-step__meta">{s.meta}</span>
              </span>
            </button>
          );
        })}
      </nav>

      {step === 1 && (
        <StepPersonalLocalityDocs
          applicationId={application?._id || ''}
          ensureDraft={ensureDraft}
          personalDetails={personalDetails}
          setPersonalDetails={setPersonalDetails}
          professionalDetails={professionalDetails}
          setProfessionalDetails={setProfessionalDetails}
          serviceLocations={serviceLocations}
          setServiceLocations={setServiceLocations}
          documents={documents}
          onDocumentsUpdated={(updatedApp) => {
            if (updatedApp) hydrateFromApplication(updatedApp);
          }}
          config={config}
          fieldErrors={step1Errors}
          onClearFieldError={(field) => setStep1Errors((prev) => clearFieldError(prev, field))}
        />
      )}

      {step === 2 && (
        <StepServicesPricing
          professions={professions}
          selectedProfessionIds={selectedProfessionIds}
          setSelectedProfessionIds={setSelectedProfessionIds}
          categories={categories}
          services={services}
          serviceLocations={serviceLocations}
          selectedOfferings={selectedOfferings}
          setSelectedOfferings={setSelectedOfferings}
          categoryConsultations={categoryConsultations}
          setCategoryConsultations={setCategoryConsultations}
        />
      )}

      {step === 3 && (
        <StepWorkingTime
          weeklySchedule={weeklySchedule}
          setWeeklySchedule={setWeeklySchedule}
        />
      )}

      {step === 4 && (
        <StepReviewSubmit
          personalDetails={personalDetails}
          professionalDetails={professionalDetails}
          serviceLocations={serviceLocations}
          documents={documents}
          selectedOfferings={selectedOfferings}
          categoryConsultations={categoryConsultations}
          weeklySchedule={weeklySchedule}
          accuracyConfirmed={accuracyConfirmed}
          setAccuracyConfirmed={setAccuracyConfirmed}
          termsAccepted={termsAccepted}
          setTermsAccepted={setTermsAccepted}
          documentConsentAccepted={documentConsentAccepted}
          setDocumentConsentAccepted={setDocumentConsentAccepted}
          onEditStep={setStep}
          isResubmit={isResubmit}
        />
      )}

      {/* Actions Bar */}
      <div className="po-actions">
        <div className="po-actions__group">
          {step === 1 && (
            <Button
              variant="ghost"
              icon={<ArrowLeft size={15} aria-hidden="true" />}
              onClick={() => setEditingMode(false)}
            >
              Overview
            </Button>
          )}
          {step > 1 && (
            <Button
              variant="outline"
              icon={<ArrowLeft size={15} aria-hidden="true" />}
              onClick={() => setStep((prev) => Math.max(1, prev - 1))}
            >
              Back
            </Button>
          )}
          <Button
            variant="ghost"
            loading={saving}
            icon={<Save size={15} aria-hidden="true" />}
            onClick={() => saveDraft({ silent: false })}
          >
            Save Draft
          </Button>
        </div>

        <div className="po-actions__group">
          {step < 4 ? (
            <Button
              variant="primary"
              loading={saving}
              onClick={handleNext}
            >
              Next <ArrowRight size={15} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={submitting}
              onClick={handleSubmitFinal}
            >
              {isResubmit ? 'Resubmit Application' : 'Submit Application'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default BecomeProviderWizard;
