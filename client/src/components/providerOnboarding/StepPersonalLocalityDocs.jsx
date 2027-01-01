import React, { useState } from 'react';
import { Upload, Trash2, Eye, Plus, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { prepareProfilePhoto } from '../../utils/profilePhoto';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import { FieldError } from '../ui/FormField';
import {
  FIELD_LIMITS,
  DOCUMENT_ID_SPECS,
  clampPhoneDigits,
  sanitizeDocumentIdInput,
  validateDocumentIdFormat,
  validateUploadFile,
} from '../../utils/validationRules';

const StepPersonalLocalityDocs = ({
  applicationId,
  ensureDraft,
  personalDetails,
  setPersonalDetails,
  professionalDetails,
  setProfessionalDetails,
  serviceLocations,
  setServiceLocations,
  documents,
  onDocumentsUpdated,
  config,
  fieldErrors = {},
  onClearFieldError,
}) => {
  const [selectedPin, setSelectedPin] = useState(
    config?.location?.localities?.[0]?.pincode || '226001'
  );
  const [radiusKm, setRadiusKm] = useState(5);
  const [customPin, setCustomPin] = useState('');
  const [customLocality, setCustomLocality] = useState('');
  const [customPinError, setCustomPinError] = useState('');
  const [customLocalityError, setCustomLocalityError] = useState('');
  const [avatarError, setAvatarError] = useState('');
  const [docUploadError, setDocUploadError] = useState('');
  const [docType, setDocType] = useState(
    config?.documents?.acceptedIdentityDocTypes?.[0] || 'aadhaar'
  );
  const [docNumber, setDocNumber] = useState('');
  const [docNumberError, setDocNumberError] = useState('');
  const [docLabel, setDocLabel] = useState('');
  const docSpec = DOCUMENT_ID_SPECS[docType] || DOCUMENT_ID_SPECS.supporting_document;
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState('');

  const localities = config?.location?.localities || [];
  const docLabels = config?.documents?.labels || {
    aadhaar: 'Aadhaar Card',
    pan: 'PAN Card',
    driving_licence: 'Driving Licence',
    voter_id: 'Voter ID',
    skill_certificate: 'Skill / Professional Certificate',
    supporting_document: 'Supporting Document',
  };
  const maxMb = config?.documents?.maxFileSizeMb || 10;
  const acceptedIdentity = config?.documents?.acceptedIdentityDocTypes || [
    'aadhaar',
    'pan',
    'driving_licence',
    'voter_id',
  ];

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const imgErr = validateUploadFile(file, {
      allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxBytes: 20 * 1024 * 1024,
    });
    if (imgErr) {
      setAvatarError(imgErr);
      e.target.value = '';
      return;
    }
    setAvatarError('');
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('file', await prepareProfilePhoto(file));
      const { data } = await api.post('/api/upload?purpose=profile', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (data?.url) {
        setPersonalDetails((prev) => ({ ...prev, profileImage: data.url }));
        toast.success('Profile photo updated.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Photo upload failed.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleAddPresetLocality = () => {
    const match = localities.find((l) => l.pincode === selectedPin);
    if (!match) return;
    if (serviceLocations.some((l) => l.localityId === match.localityId)) {
      toast('That locality is already added.');
      return;
    }
    setServiceLocations((prev) => [
      ...prev,
      {
        localityId: match.localityId,
        state: match.state || 'Uttar Pradesh',
        city: match.city || 'Lucknow',
        pincode: match.pincode,
        localityName: match.localityName,
        radiusKm: Number(radiusKm) || 5,
      },
    ]);
    onClearFieldError?.('serviceLocations');
  };

  const handleAddCustomLocality = () => {
    const pin = customPin.trim();
    const area = customLocality.trim();
    let bad = false;
    if (!/^\d{6}$/.test(pin) || !pin.startsWith('226')) {
      setCustomPinError('Enter a valid Lucknow 6-digit PIN code (starting with 226).');
      bad = true;
    } else {
      setCustomPinError('');
    }
    if (!area) {
      setCustomLocalityError('Enter the area or locality name.');
      bad = true;
    } else {
      setCustomLocalityError('');
    }
    if (bad) return;
    const localityId = `lucknow-${pin}-${area.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    if (serviceLocations.some((l) => l.localityId === localityId)) {
      toast('That locality is already added.');
      return;
    }
    setServiceLocations((prev) => [
      ...prev,
      {
        localityId,
        state: 'Uttar Pradesh',
        city: 'Lucknow',
        pincode: pin,
        localityName: area,
        radiusKm: Number(radiusKm) || 5,
      },
    ]);
    onClearFieldError?.('serviceLocations');
    setCustomPin('');
    setCustomLocality('');
  };

  const handleDocumentUpload = async (e, targetDocId = '') => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileErr = validateUploadFile(file, {
      allowedTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
      maxBytes: maxMb * 1024 * 1024,
    });
    if (fileErr) {
      setDocUploadError(fileErr);
      e.target.value = '';
      return;
    }
    if (docNumber.trim()) {
      const idErr = validateDocumentIdFormat(docType, docNumber);
      if (idErr) {
        setDocNumberError(idErr);
        e.target.value = '';
        return;
      }
    }
    setDocNumberError('');
    setDocUploadError('');
    onClearFieldError?.('documents');

    setUploadingDoc(true);
    setUploadProgress(10);
    try {
      const id = applicationId || (await ensureDraft());
      if (!id) {
        toast.error('Could not initialize your draft. Please save details first.');
        return;
      }

      const formData = new FormData();
      formData.append('file', file);
      formData.append('docType', docType);
      formData.append('label', docLabel.trim() || docLabels[docType] || docType);
      formData.append('documentNumber', docNumber.trim());
      if (targetDocId) formData.append('replaceDocId', targetDocId);

      const { data } = await api.post(`/api/provider-applications/${id}/documents`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadProgress(Math.min(99, Math.round((evt.loaded * 100) / evt.total)));
          }
        },
      });
      setUploadProgress(100);
      setDocNumber('');
      setDocLabel('');
      setReplaceTargetId('');
      onDocumentsUpdated(data.application);
      toast.success(targetDocId ? 'Document replaced.' : 'Document uploaded securely.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Document upload failed.');
    } finally {
      setUploadingDoc(false);
      setTimeout(() => setUploadProgress(0), 600);
      e.target.value = '';
    }
  };

  const handleRemoveDocument = async (docId) => {
    if (!applicationId) return;
    try {
      const { data } = await api.delete(`/api/provider-applications/${applicationId}/documents/${docId}`);
      onDocumentsUpdated(data.application);
      toast.success('Document removed.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not remove document.');
    }
  };

  const handlePreviewDocument = async (doc) => {
    if (!applicationId) return;
    try {
      const res = await api.get(
        `/api/provider-applications/${applicationId}/documents/${doc._id}`,
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not open preview.');
    }
  };

  const avatarFallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    personalDetails.fullName || 'P'
  )}&background=e9eaed&color=000000&size=128`;

  return (
    <div className="dash-stack" style={{ gap: 'var(--space-4)' }}>
      {/* Personal & Professional Details */}
      <section className="po-section" aria-labelledby="po-personal-title">
        <div className="po-section__head">
          <div>
            <h2 id="po-personal-title" className="po-section__title">Personal &amp; professional details</h2>
            <p className="po-section__desc">Used for verification and your public provider profile once approved.</p>
          </div>
        </div>

        <div className="po-avatar-row">
          <img
            src={personalDetails.profileImage || avatarFallback}
            alt="Profile preview"
            className="po-avatar-preview"
            onError={(e) => { e.currentTarget.src = avatarFallback; }}
          />
          <div>
            <label className="dash-upload-label">
              <Upload size={14} aria-hidden="true" />
              <span>{uploadingAvatar ? 'Uploading…' : 'Upload profile photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                disabled={uploadingAvatar}
                onChange={handleAvatarUpload}
              />
            </label>
            <p className="po-section__desc" style={{ marginTop: 4 }}>JPG, PNG, or WebP. Clear headshot recommended.</p>
            <FieldError id="po-avatar-err" error={avatarError} />
          </div>
        </div>

        <div className="po-grid-2">
          <div className="dash-field">
            <label htmlFor="po-fullName" className="dash-field__label">Full name *</label>
            <input
              id="po-fullName"
              aria-invalid={Boolean(fieldErrors.fullName)}
              aria-describedby={fieldErrors.fullName ? 'po-fullName-err' : undefined}
              className={`dash-input${fieldErrors.fullName ? ' is-invalid' : ''}`}
              required
              value={personalDetails.fullName}
              onChange={(e) => {
                setPersonalDetails((prev) => ({ ...prev, fullName: e.target.value }));
                onClearFieldError?.('fullName');
              }}
              placeholder="Your full name"
            />
            <FieldError id="po-fullName-err" error={fieldErrors.fullName} />
          </div>

          <div className="dash-field">
            <label htmlFor="po-email" className="dash-field__label">Email address</label>
            <input
              id="po-email"
              className="dash-input"
              readOnly
              value={personalDetails.email}
            />
          </div>

          <div className="dash-field">
            <label htmlFor="po-phone" className="dash-field__label">Mobile number *</label>
            <input
              id="po-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              pattern="[0-9]{10}"
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? 'po-phone-err' : undefined}
              className={`dash-input${fieldErrors.phone ? ' is-invalid' : ''}`}
              required
              value={personalDetails.phone}
              onChange={(e) => {
                setPersonalDetails((prev) => ({
                  ...prev,
                  phone: clampPhoneDigits(e.target.value),
                }));
                onClearFieldError?.('phone');
              }}
              onPaste={(e) => {
                e.preventDefault();
                setPersonalDetails((prev) => ({
                  ...prev,
                  phone: clampPhoneDigits(e.clipboardData.getData('text')),
                }));
                onClearFieldError?.('phone');
              }}
              placeholder="10-digit mobile number"
            />
            <FieldError id="po-phone-err" error={fieldErrors.phone} />
          </div>

          <div className="dash-field">
            <label htmlFor="po-business" className="dash-field__label">Business name (optional)</label>
            <input
              id="po-business"
              className="dash-input"
              value={personalDetails.businessName}
              onChange={(e) => setPersonalDetails((prev) => ({ ...prev, businessName: e.target.value }))}
              placeholder="e.g. Sharma Plumbing Works"
            />
          </div>

          <div className="dash-field">
            <label htmlFor="po-prof-title" className="dash-field__label">Professional title *</label>
            <input
              id="po-prof-title"
              aria-invalid={Boolean(fieldErrors.title)}
              aria-describedby={fieldErrors.title ? 'po-prof-title-err' : undefined}
              className={`dash-input${fieldErrors.title ? ' is-invalid' : ''}`}
              required
              value={professionalDetails.title}
              onChange={(e) => {
                setProfessionalDetails((prev) => ({ ...prev, title: e.target.value }));
                onClearFieldError?.('title');
              }}
              placeholder="e.g. Certified Plumber"
            />
            <FieldError id="po-prof-title-err" error={fieldErrors.title} />
          </div>

          <div className="dash-field">
            <label htmlFor="po-exp" className="dash-field__label">Experience (years) *</label>
            <input
              id="po-exp"
              type="number"
              min="0"
              max="60"
              className="dash-input"
              value={professionalDetails.experienceYears}
              onChange={(e) =>
                setProfessionalDetails((prev) => ({
                  ...prev,
                  experienceYears: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)),
                }))
              }
            />
          </div>
        </div>

        <div className="dash-field">
          <label htmlFor="po-bio" className="dash-field__label">Short professional description *</label>
          <textarea
            id="po-bio"
            rows="3"
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={fieldErrors.description ? 'po-bio-err' : undefined}
            className={`dash-textarea${fieldErrors.description ? ' is-invalid' : ''}`}
            minLength={FIELD_LIMITS.PROFESSIONAL_DESC_MIN}
            maxLength={FIELD_LIMITS.PROFESSIONAL_DESC_MAX}
            value={professionalDetails.description}
            onChange={(e) => {
              setProfessionalDetails((prev) => ({ ...prev, description: e.target.value }));
              onClearFieldError?.('description');
            }}
            placeholder="Summarize your skills, tools, and work experience (at least 10 characters)."
          />
          <FieldError id="po-bio-err" error={fieldErrors.description} />
          <div className="sn-field-meta-row">
            <span className="sn-field-hint">Min {FIELD_LIMITS.PROFESSIONAL_DESC_MIN} characters</span>
            <span className={`sn-char-counter${professionalDetails.description.length >= FIELD_LIMITS.PROFESSIONAL_DESC_MAX ? ' is-limit' : ''}`}>
              {professionalDetails.description.length}/{FIELD_LIMITS.PROFESSIONAL_DESC_MAX}
            </span>
          </div>
        </div>
      </section>

      {/* Service Localities */}
      <section className="po-section" aria-labelledby="po-locality-title">
        <div className="po-section__head">
          <div>
            <h2 id="po-locality-title" className="po-section__title">Service localities *</h2>
            <p className="po-section__desc">
              Currently accepting Lucknow, Uttar Pradesh (PIN 226xxx). Private residential addresses are never shown publicly.
            </p>
          </div>
        </div>

        <div className="po-loc-add">
          <div className="dash-field">
            <label htmlFor="po-loc-select" className="dash-field__label">Lucknow area</label>
            <Dropdown
              id="po-loc-select"
              value={selectedPin}
              searchable
              onChange={(val) => setSelectedPin(val)}
              options={localities.map((loc) => ({
                value: String(loc.pincode),
                label: `${loc.localityName} (${loc.pincode})`,
              }))}
            />
          </div>

          <div className="dash-field">
            <label htmlFor="po-loc-radius" className="dash-field__label">Radius (km)</label>
            <Dropdown
              id="po-loc-radius"
              value={String(radiusKm)}
              onChange={(val) => setRadiusKm(Number(val))}
              options={[2, 5, 8, 10, 15, 20].map((r) => ({
                value: String(r),
                label: `${r} km`,
              }))}
            />
          </div>

          <div className="dash-field">
            <span className="dash-field__label">City / State</span>
            <span className="po-fixed-badge">Lucknow, UP</span>
          </div>

          <Button variant="outline" icon={<Plus size={15} aria-hidden="true" />} onClick={handleAddPresetLocality}>
            Add area
          </Button>
        </div>

        <details>
          <summary style={{ fontSize: 'var(--text-xs)', color: 'var(--color-accent)', cursor: 'pointer', fontWeight: 600 }}>
            Add another Lucknow PIN code (226xxx)
          </summary>
          <div className="po-loc-add" style={{ marginTop: 10 }}>
            <div className="dash-field">
              <label htmlFor="po-custom-area" className="dash-field__label">Area / locality name</label>
              <input
                id="po-custom-area"
                aria-invalid={Boolean(customLocalityError)}
                aria-describedby={customLocalityError ? 'po-custom-area-err' : undefined}
                className={`dash-input${customLocalityError ? ' is-invalid' : ''}`}
                placeholder="e.g. Chinhat"
                value={customLocality}
                onChange={(e) => {
                  setCustomLocality(e.target.value);
                  if (customLocalityError) setCustomLocalityError('');
                }}
              />
              <FieldError id="po-custom-area-err" error={customLocalityError} />
            </div>
            <div className="dash-field">
              <label htmlFor="po-custom-pin" className="dash-field__label">PIN code</label>
              <input
                id="po-custom-pin"
                aria-invalid={Boolean(customPinError)}
                aria-describedby={customPinError ? 'po-custom-pin-err' : undefined}
                className={`dash-input${customPinError ? ' is-invalid' : ''}`}
                inputMode="numeric"
                maxLength={6}
                placeholder="226028"
                value={customPin}
                onChange={(e) => {
                  setCustomPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (customPinError) setCustomPinError('');
                }}
              />
              <FieldError id="po-custom-pin-err" error={customPinError} />
            </div>
            <div className="dash-field">
              <span className="dash-field__label">State</span>
              <span className="po-fixed-badge">Uttar Pradesh</span>
            </div>
            <Button variant="outline" onClick={handleAddCustomLocality}>Add PIN</Button>
          </div>
        </details>

        {serviceLocations.length === 0 ? (
          fieldErrors.serviceLocations ? (
            <FieldError id="po-loc-err" error={fieldErrors.serviceLocations} />
          ) : (
            <p className="po-notice">No service locality added yet. Add at least one Lucknow area.</p>
          )
        ) : (
          <div className="po-loc-list">
            {serviceLocations.map((loc) => (
              <div key={loc.localityId} className="po-loc-row">
                <div>
                  <strong style={{ fontSize: 'var(--text-sm)' }}>{loc.localityName}</strong>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                    {loc.city}, {loc.state} · PIN {loc.pincode} · Radius {loc.radiusKm || 5} km
                  </div>
                </div>
                <Button
                  variant="icon"
                  size="sm"
                  aria-label={`Remove ${loc.localityName}`}
                  onClick={() =>
                    setServiceLocations((prev) => prev.filter((item) => item.localityId !== loc.localityId))
                  }
                  icon={<Trash2 size={15} aria-hidden="true" />}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Private Encrypted Document Verification */}
      <section className="po-section" aria-labelledby="po-docs-title">
        <div className="po-section__head">
          <div>
            <h2 id="po-docs-title" className="po-section__title">Document verification</h2>
            <p className="po-section__desc">
              {config?.documents?.requireIdentityDocument !== false
                ? `Upload at least one accepted identity document (${acceptedIdentity.map((t) => docLabels[t] || t).join(', ')}). `
                : 'Identity documents are optional under current admin policy. '}
              PDF, JPG, PNG, or WebP up to {maxMb} MB. Stored privately and encrypted; ID numbers are masked.
            </p>
          </div>
        </div>

        <div className="po-grid-2">
          <div className="dash-field">
            <label htmlFor="po-doc-type" className="dash-field__label">Document type</label>
            <Dropdown
              id="po-doc-type"
              value={docType}
              onChange={(val) => {
                setDocType(val);
                setDocNumber('');
                setDocNumberError('');
              }}
              options={Object.entries(docLabels).map(([key, label]) => ({
                value: key,
                label,
              }))}
            />
          </div>

          <div className="dash-field">
            <label htmlFor="po-doc-num" className="dash-field__label">Document ID number (masked automatically)</label>
            <input
              id="po-doc-num"
              className={`dash-input${docNumberError ? ' is-invalid' : ''}`}
              inputMode={docSpec.inputMode}
              maxLength={docSpec.maxLength}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={Boolean(docNumberError)}
              aria-describedby={docNumberError ? 'po-doc-num-err' : 'po-doc-num-hint'}
              value={docNumber}
              onChange={(e) => {
                const cleaned = sanitizeDocumentIdInput(docType, e.target.value);
                setDocNumber(cleaned);
                if (docNumberError) {
                  setDocNumberError(cleaned ? validateDocumentIdFormat(docType, cleaned) || '' : '');
                }
              }}
              onPaste={(e) => {
                e.preventDefault();
                const cleaned = sanitizeDocumentIdInput(docType, e.clipboardData.getData('text'));
                setDocNumber(cleaned);
                setDocNumberError(cleaned ? validateDocumentIdFormat(docType, cleaned) || '' : '');
              }}
              onBlur={() => {
                setDocNumberError(docNumber ? validateDocumentIdFormat(docType, docNumber) || '' : '');
              }}
              placeholder={docSpec.placeholder}
            />
            {docNumberError ? (
              <span id="po-doc-num-err" role="alert" className="sn-field-error">
                {docNumberError}
              </span>
            ) : (
              <span id="po-doc-num-hint" className="sn-field-hint">
                Optional · {docSpec.hint}
              </span>
            )}
          </div>
        </div>

        <div className="po-grid-2">
          <div className="dash-field">
            <label htmlFor="po-doc-label" className="dash-field__label">Label (optional)</label>
            <input
              id="po-doc-label"
              className="dash-input"
              value={docLabel}
              onChange={(e) => setDocLabel(e.target.value)}
              placeholder="e.g. ITI Plumbing Certificate"
            />
          </div>
          <div className="dash-field" style={{ justifyContent: 'flex-end' }}>
            <label className="dash-upload-label" style={{ minHeight: 42 }}>
              <Upload size={15} aria-hidden="true" />
              <span>{uploadingDoc ? `Uploading ${uploadProgress}%…` : replaceTargetId ? 'Select replacement file' : 'Upload document'}</span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                hidden
                disabled={uploadingDoc}
                onChange={(e) => handleDocumentUpload(e, replaceTargetId)}
              />
            </label>
            <FieldError id="po-doc-file-err" error={docUploadError || fieldErrors.documents} />
          </div>
        </div>

        {uploadProgress > 0 && (
          <div className="po-progress" role="progressbar" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}>
            <div className="po-progress__bar" style={{ width: `${uploadProgress}%` }} />
          </div>
        )}

        {documents.length === 0 ? (
          <p className="po-notice">No documents uploaded yet.</p>
        ) : (
          <div className="po-doc-list">
            {documents.map((doc) => (
              <div key={doc._id} className="po-doc-card">
                <div className="po-doc-card__info">
                  <div className="po-doc-card__name">
                    {doc.label || docLabels[doc.docType] || doc.docType}
                    {doc.maskedId ? ` · ${doc.maskedId}` : ''}
                  </div>
                  <div className="po-doc-card__meta">
                    {doc.originalName} · {(doc.sizeBytes / 1024).toFixed(0)} KB · Status: {doc.verificationStatus}
                    {doc.rejectionNote ? ` — ${doc.rejectionNote}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Eye size={14} aria-hidden="true" />}
                    onClick={() => handlePreviewDocument(doc)}
                  >
                    Preview
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<RefreshCw size={14} aria-hidden="true" />}
                    onClick={() => {
                      setDocType(doc.docType);
                      setDocLabel(doc.label || '');
                      setReplaceTargetId(doc._id);
                      toast('Choose the replacement file above to replace this document.');
                    }}
                  >
                    Replace
                  </Button>
                  <Button
                    variant="icon"
                    size="sm"
                    aria-label={`Remove ${doc.label || doc.docType}`}
                    onClick={() => handleRemoveDocument(doc._id)}
                    icon={<Trash2 size={15} aria-hidden="true" />}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default StepPersonalLocalityDocs;
