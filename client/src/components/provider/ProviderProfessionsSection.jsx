import React, { useState, useCallback, useMemo, useRef } from 'react';
import { BadgeCheck, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import useAuthStore from '../../store/useAuthStore';
import { useProviderProfessionsSync } from '../../store/useProviderProfessionsStore';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import MobileCheckoutSheet from '../booking/MobileCheckoutSheet';
import '../../styles/MobileCheckout.css';

const STATUS_META = {
  approved: { label: 'Approved', bg: '#ecfdf3', color: '#065f46' },
  pending: { label: 'Pending review', bg: '#fff7ed', color: '#9a3412' },
  needs_review: { label: 'Under admin review', bg: '#fff7ed', color: '#9a3412' },
  rejected: { label: 'Action needed', bg: '#fef2f2', color: '#991b1b' },
  none: { label: 'Unassigned', bg: '#f0f1f3', color: '#52525b' },
};

const ProviderProfessionsSection = () => {
  const user = useAuthStore((s) => s.user);
  const { data, loading, error, refresh } = useProviderProfessionsSync(
    user,
    user?.role === 'provider'
  );

  const [requestOpen, setRequestOpen] = useState(false);
  const [reqProfIds, setReqProfIds] = useState([]);
  const [reqNote, setReqNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [formError, setFormError] = useState('');

  const approvedProfessions = useMemo(
    () => (Array.isArray(data?.approvedProfessions) ? data.approvedProfessions : []),
    [data?.approvedProfessions]
  );
  const pendingProfessions = useMemo(
    () => (Array.isArray(data?.pendingProfessions) ? data.pendingProfessions : []),
    [data?.pendingProfessions]
  );
  const availableProfessions = useMemo(
    () => (Array.isArray(data?.availableProfessions) ? data.availableProfessions : []),
    [data?.availableProfessions]
  );

  const roleCount = new Set([...approvedProfessions, ...pendingProfessions].map((p) => String(p._id))).size;
  const remainingSlots = Math.max(0, 3 - roleCount);
  const statusKey = data?.professionReviewStatus || 'none';
  const statusInfo = STATUS_META[statusKey] || STATUS_META.none;

  const requestableOptions = useMemo(() => {
    const approvedSet = new Set(approvedProfessions.map((p) => String(p._id)));
    const pendingSet = new Set(pendingProfessions.map((p) => String(p._id)));
    return availableProfessions
      .filter((p) => !approvedSet.has(String(p._id)) && !pendingSet.has(String(p._id)))
      .map((p) => ({
        value: String(p._id),
        label: p.name,
        hint: p.description || '',
      }));
  }, [availableProfessions, approvedProfessions, pendingProfessions]);

  const handleCloseRequest = useCallback(() => {
    if (submittingRef.current) return;
    setRequestOpen(false);
    setFormError('');
  }, []);

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!reqProfIds.length || new Set(reqProfIds.map(String)).size > remainingSlots) { setFormError(remainingSlots ? "Select up to " + remainingSlots + " additional role(s)." : "Maximum 3 professional roles allowed."); return; }
    submittingRef.current = true;
    setSubmitting(true);
    setFormError('');
    try {
      await api.post('/api/provider/professions/request', {
        requestedProfessionIds: reqProfIds,
        note: reqNote.trim(),
      });
      toast.success('Request submitted for admin verification.');
      setReqProfIds([]);
      setReqNote('');
      setRequestOpen(false);
      await refresh({ silent: true, force: true });
    } catch (err) {
      setFormError(err.response?.data?.message || 'Could not submit request.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Professional roles">
      <div className="dash-section-head" style={{ alignItems: 'center' }}>
        <div style={{ minWidth: 0, flex: '1 1 220px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h3 className="dash-section-title">Professional Roles</h3>
            {!loading && data && (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '2px 9px',
                  borderRadius: 999,
                  background: statusInfo.bg,
                  color: statusInfo.color,
                }}
              >
                {statusInfo.label}
              </span>
            )}
          </div>
        </div>

        {!loading && !error && (
          <button
            type="button"
            className="mco-text-btn"
            onClick={() => {
              setRequestOpen(true);
              setFormError('');
            }}
          >
            Request role
          </button>
        )}
      </div>

      {loading ? (
        <p style={{ fontSize: 13, color: '#666970', margin: 0 }}>Loading professions…</p>
      ) : error ? (
        <div style={{ fontSize: 13, color: '#b91c1c' }}>
          {error}{' '}
          <button
            type="button"
            onClick={() => refresh()}
            style={{
              background: 'none',
              border: 0,
              textDecoration: 'underline',
              cursor: 'pointer',
              color: 'inherit',
              fontWeight: 600,
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Approved Professions */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#52525b', marginBottom: 6 }}>
              Approved professions
            </div>
            {approvedProfessions.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: '#666970' }}>
                No professions approved yet. Submit a request or wait for admin verification.
              </p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {approvedProfessions.map((prof) => (
                  <span
                    key={prof._id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 11px',
                      borderRadius: 999,
                      background: '#0f0f0f',
                      color: '#ffffff',
                      fontSize: 12.5,
                      fontWeight: 600,
                    }}
                  >
                    <BadgeCheck size={13} aria-hidden="true" />
                    {prof.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Pending Requests */}
          {pendingProfessions.length > 0 && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#9a3412', marginBottom: 6 }}>
                Pending admin approval (not yet dispatch-eligible)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {pendingProfessions.map((prof) => (
                  <span
                    key={prof._id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 10px',
                      borderRadius: 999,
                      background: '#fff7ed',
                      border: '1px solid #fed7aa',
                      color: '#9a3412',
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    <Clock size={12} aria-hidden="true" />
                    {prof.name}
                  </span>
                ))}

              </div>
            </div>
          )}

          {data?.professionReviewNote && statusKey !== 'approved' && (
            <p
              style={{
                margin: 0,
                padding: '8px 12px',
                borderRadius: 10,
                background: '#f5f5f5',
                fontSize: 12.5,
                color: '#52525b',
              }}
            >
              <strong>Review note:</strong> {data.professionReviewNote}
            </p>
          )}
        </div>
      )}

      <MobileCheckoutSheet
        open={requestOpen}
        desktopDialog
        title="Request additional professional role"
        onClose={handleCloseRequest}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={handleCloseRequest}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="prov-req-form"
              variant="primary"
              size="sm"
              loading={submitting}
            >
              Submit for approval
            </Button>
          </>
        }
      >
        <form
          id="prov-req-form"
          onSubmit={handleSubmitRequest}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
          noValidate
        >
          <div className="dash-field">
            <label htmlFor="prov-req-profs" className="dash-field__label">
              Professional roles ({roleCount} of 3 used)
            </label>
            <Dropdown
              id="prov-req-profs"
              multiple
              value={reqProfIds}
              placeholder={
                remainingSlots === 0 ? "Maximum 3 roles reached" : requestableOptions.length === 0
                  ? 'All active professions are already approved or pending'
                  : 'Select one or more professions'
              }
              disabled={requestableOptions.length === 0 || remainingSlots === 0}
              options={requestableOptions}
              error={formError}
              onChange={(vals) => {
                if (Array.isArray(vals) && new Set(vals.map(String)).size > remainingSlots) { setFormError("Maximum 3 roles including pending requests."); return; }
                setReqProfIds(Array.isArray(vals) ? vals : []);
                setFormError('');
              }}
            />
          </div>


          <div className="dash-field">
            <label htmlFor="prov-req-note" className="dash-field__label">
              Experience / note for admin review (optional)
            </label>
            <textarea
              id="prov-req-note"
              rows={3}
              maxLength={400}
              className="dash-input"
              placeholder="Briefly share your relevant experience or certifications"
              value={reqNote}
              onChange={(e) => setReqNote(e.target.value)}
            />
          </div>
        </form>
      </MobileCheckoutSheet>
    </section>
  );
};

export default ProviderProfessionsSection;
