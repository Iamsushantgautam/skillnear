import React, { useEffect, useState, useCallback } from 'react';
import { BadgeCheck, FileDown } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { FieldError } from '../ui/FormField';
import { clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../utils/formErrors';
import '../../provider-app/ProviderApp.css';

const LOC_FIELD_IDS = {
  supportedPincodes: 'prov-loc-pincodes',
  serviceAreas: 'prov-loc-areas',
};

/**
 * Shared provider service localities editor used identically inside:
 * - Provider App (`/provider-app/account/localities`)
 * - Customer App / Website (`/account/localities` for approved providers)
 */
export const ProviderLocalitiesPanel = ({ user }) => {
  const refreshProfile = useAuthStore((s) => s.refreshProfile);
  const [pincodesDraft, setPincodesDraft] = useState(
    (user?.providerDetails?.supportedPincodes || []).join(', ')
  );
  const [areasDraft, setAreasDraft] = useState(
    (user?.providerDetails?.serviceAreas || []).join(', ')
  );
  const [savingLocs, setSavingLocs] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');

  const handleSaveLocalities = async (e) => {
    e.preventDefault();
    const rawPins = pincodesDraft.split(',').map((p) => p.trim()).filter(Boolean);
    const badPin = rawPins.find((p) => !/^\d{6}$/.test(p));
    const nextErrors = {};
    if (badPin) {
      nextErrors.supportedPincodes = `Invalid PIN code "${badPin}". Use 6-digit codes separated by commas.`;
    }
    const supportedPincodes = rawPins.filter((p) => /^\d{6}$/.test(p));
    const serviceAreas = areasDraft
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    if (supportedPincodes.length === 0 && serviceAreas.length === 0) {
      nextErrors.supportedPincodes = nextErrors.supportedPincodes || 'Enter at least one 6-digit PIN code or service area.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError('');
      focusFirstInvalidField(nextErrors, LOC_FIELD_IDS);
      return;
    }

    setFieldErrors({});
    setFormError('');
    setSavingLocs(true);
    try {
      await api.put('/api/provider/settings', { supportedPincodes, serviceAreas });
      await refreshProfile?.();
      toast.success('Service localities updated.');
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Could not update localities.',
        messageMatchers: [
          { field: 'supportedPincodes', pattern: /pin\s*code/i },
          { field: 'serviceAreas', pattern: /area|localit/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setFormError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, LOC_FIELD_IDS);
      }
    } finally {
      setSavingLocs(false);
    }
  };

  return (
    <form onSubmit={handleSaveLocalities} className="pa-card" noValidate>
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Service localities</h3>
      {formError && <p className="sn-field-error" role="alert">{formError}</p>}
      <label htmlFor="prov-loc-pincodes" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
        Supported Lucknow PIN codes (comma-separated)
        <input
          id="prov-loc-pincodes"
          type="text"
          aria-invalid={Boolean(fieldErrors.supportedPincodes)}
          aria-describedby={fieldErrors.supportedPincodes ? 'prov-loc-pincodes-err' : undefined}
          className={`pa-login-field${fieldErrors.supportedPincodes ? ' is-invalid' : ''}`}
          value={pincodesDraft}
          onChange={(e) => {
            setPincodesDraft(e.target.value);
            setFieldErrors((prev) => clearFieldError(prev, 'supportedPincodes'));
          }}
          placeholder="226001, 226010"
        />
        <FieldError id="prov-loc-pincodes-err" error={fieldErrors.supportedPincodes} />
      </label>
      <label htmlFor="prov-loc-areas" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
        Service areas / localities (comma-separated)
        <input
          id="prov-loc-areas"
          type="text"
          aria-invalid={Boolean(fieldErrors.serviceAreas)}
          aria-describedby={fieldErrors.serviceAreas ? 'prov-loc-areas-err' : undefined}
          className={`pa-login-field${fieldErrors.serviceAreas ? ' is-invalid' : ''}`}
          value={areasDraft}
          onChange={(e) => {
            setAreasDraft(e.target.value);
            setFieldErrors((prev) => clearFieldError(prev, 'serviceAreas'));
          }}
          placeholder="Gomti Nagar, Hazratganj"
        />
        <FieldError id="prov-loc-areas-err" error={fieldErrors.serviceAreas} />
      </label>
      <button type="submit" className="pa-btn pa-btn--primary" disabled={savingLocs}>
        {savingLocs ? 'Saving…' : 'Save localities'}
      </button>
    </form>
  );
};

/**
 * Shared provider verification status & approved application PDF download card.
 */
export const ProviderVerificationPanel = ({ application: applicationProp }) => {
  const [application, setApplication] = useState(applicationProp || null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const loadApplication = useCallback(async () => {
    if (applicationProp) {
      setApplication(applicationProp);
      return;
    }
    try {
      const { data } = await api.get('/api/provider-applications/me');
      setApplication(data?.application || null);
    } catch {
      /* ignore if none */
    }
  }, [applicationProp]);

  useEffect(() => {
    loadApplication();
  }, [loadApplication]);

  const handleDownloadPdf = async () => {
    if (!application?._id) {
      toast.error('No approved application PDF available.');
      return;
    }
    setDownloadingPdf(true);
    try {
      const res = await api.get(`/api/provider-applications/${application._id}/pdf`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `SkillNear-Provider-${application.applicationNumber || 'approved'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Unable to download application PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="pa-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <BadgeCheck size={20} color="#0f6b48" aria-hidden="true" />
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Approved &amp; verified</h3>
      </div>
      <p style={{ margin: 0, fontSize: 13.5, color: '#545454' }}>
        Application ID: <strong>{application?.applicationNumber || 'Active partner'}</strong>
      </p>
      {application?.status === 'APPROVED' && (
        <button
          type="button"
          className="pa-btn pa-btn--primary"
          disabled={downloadingPdf}
          onClick={handleDownloadPdf}
        >
          <FileDown size={16} aria-hidden="true" />
          {downloadingPdf ? 'Preparing PDF…' : 'Download Application PDF'}
        </button>
      )}
    </div>
  );
};
