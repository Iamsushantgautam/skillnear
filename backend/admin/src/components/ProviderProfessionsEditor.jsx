import React, { useEffect, useState, useMemo } from 'react';
import { Check, Save, X } from 'lucide-react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import Button from './Button';
import Dropdown from './Dropdown';
import StatusBadge from './StatusBadge';
import { ErrorBanner } from './Feedback';
import { showToast } from './DialogProvider';

const parseSkills = (text = '') =>
  Array.from(
    new Set(
      String(text || '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    )
  );

const ProviderProfessionsEditor = ({
  userId,
  initialInfo = null,
  onSaved,
}) => {
  const [allProfessions, setAllProfessions] = useState([]);
  const [approvedIds, setApprovedIds] = useState(
    () => (Array.isArray(initialInfo?.approvedProfessionIds) ? initialInfo.approvedProfessionIds.map(String) : [])
  );
  const [pendingIds, setPendingIds] = useState(
    () => (Array.isArray(initialInfo?.pendingProfessionIds) ? initialInfo.pendingProfessionIds.map(String) : [])
  );
  const [approvedSkillsText, setApprovedSkillsText] = useState(
    () => (Array.isArray(initialInfo?.approvedSkills) ? initialInfo.approvedSkills.join(', ') : '')
  );
  const [pendingSkills, setPendingSkills] = useState(
    () => (Array.isArray(initialInfo?.pendingSkills) ? initialInfo.pendingSkills : [])
  );
  const [reviewNote, setReviewNote] = useState(initialInfo?.professionReviewNote || '');
  const [rejectedSomething, setRejectedSomething] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setApprovedIds(Array.isArray(initialInfo?.approvedProfessionIds) ? initialInfo.approvedProfessionIds.map(String) : []);
    setPendingIds(Array.isArray(initialInfo?.pendingProfessionIds) ? initialInfo.pendingProfessionIds.map(String) : []);
    setApprovedSkillsText(Array.isArray(initialInfo?.approvedSkills) ? initialInfo.approvedSkills.join(', ') : '');
    setPendingSkills(Array.isArray(initialInfo?.pendingSkills) ? initialInfo.pendingSkills : []);
    setReviewNote(initialInfo?.professionReviewNote || '');
    setRejectedSomething(false);
  }, [initialInfo]);

  useEffect(() => {
    let active = true;
    api
      .get('/api/admin/professions')
      .then(({ data }) => {
        if (active) setAllProfessions(Array.isArray(data?.professions) ? data.professions : []);
      })
      .catch((err) => {
        if (active) {
          setAllProfessions([]);
          setError(formatAdminApiError(err, 'Could not load profession options.'));
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const profMap = useMemo(
    () => new Map(allProfessions.map((p) => [String(p._id), p])),
    [allProfessions]
  );

  const options = useMemo(
    () =>
      allProfessions.map((p) => ({
        value: String(p._id),
        label: `${p.name}${p.isActive === false ? ' (Inactive)' : ''}`,
      })),
    [allProfessions]
  );

  const approvePendingProfession = (pid) => {
    setPendingIds((prev) => prev.filter((id) => id !== pid));
    setApprovedIds((prev) => (prev.includes(pid) ? prev : [...prev, pid]));
  };

  const rejectPendingProfession = (pid) => {
    setPendingIds((prev) => prev.filter((id) => id !== pid));
    setRejectedSomething(true);
  };

  const approvePendingSkill = (skill) => {
    setPendingSkills((prev) => prev.filter((s) => s !== skill));
    const current = parseSkills(approvedSkillsText);
    if (!current.includes(skill)) {
      setApprovedSkillsText([...current, skill].join(', '));
    }
  };

  const rejectPendingSkill = (skill) => {
    setPendingSkills((prev) => prev.filter((s) => s !== skill));
    setRejectedSomething(true);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    const nextApprovedSkills = parseSkills(approvedSkillsText);
    const derivedStatus =
      pendingIds.length > 0 || pendingSkills.length > 0
        ? 'pending'
        : approvedIds.length > 0
          ? 'approved'
          : rejectedSomething
            ? 'rejected'
            : 'none';
    try {
      const { data: resData } = await api.put(
        `/api/admin/users/${encodeURIComponent(userId)}/provider-professions`,
        {
          approvedProfessionIds: approvedIds,
          pendingProfessionIds: pendingIds,
          approvedSkills: nextApprovedSkills,
          pendingSkills,
          professionReviewStatus: derivedStatus,
          professionReviewNote: reviewNote,
        }
      );
      if (resData?.providerDetails) {
        const pd = resData.providerDetails;
        setApprovedIds(Array.isArray(pd.approvedProfessionIds) ? pd.approvedProfessionIds.map(String) : []);
        setPendingIds(Array.isArray(pd.pendingProfessionIds) ? pd.pendingProfessionIds.map(String) : []);
        setApprovedSkillsText(Array.isArray(pd.approvedSkills) ? pd.approvedSkills.join(', ') : '');
        setPendingSkills(Array.isArray(pd.pendingSkills) ? pd.pendingSkills : []);
        setReviewNote(pd.professionReviewNote || '');
        setRejectedSomething(false);
      }
      showToast({ message: 'Provider professions and skills saved.', tone: 'success' });
      onSaved?.();
    } catch (err) {
      const msg = formatAdminApiError(err, 'Unable to save provider professions.');
      setError(msg);
      showToast({ message: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const reviewStatus = initialInfo?.professionReviewStatus || 'none';

  return (
    <section className="section-block" aria-label="Provider professions and skills">
      <div className="section-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="section-title">Professions &amp; approved skills</h2>
          {reviewStatus !== 'none' && (
            <StatusBadge
              status={
                reviewStatus === 'approved'
                  ? 'approved'
                  : reviewStatus === 'rejected'
                    ? 'rejected'
                    : 'pending'
              }
              label={reviewStatus.replace(/_/g, ' ')}
            />
          )}
        </div>
        <Button
          size="sm"
          variant="primary"
          loading={saving}
          icon={<Save size={14} />}
          onClick={handleSave}
        >
          Save professions
        </Button>
      </div>

      {error && <ErrorBanner message={error} />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-grid-2">
          <div className="form-field">
            <label htmlFor={`prov-approved-profs-${userId}`} className="form-label">
              Approved professions (dispatch-eligible)
            </label>
            <Dropdown
              id={`prov-approved-profs-${userId}`}
              multiple
              placeholder={options.length === 0 ? 'Create roles in Provider Roles first' : 'Select approved professions'}
              value={approvedIds}
              options={options}
              onChange={(vals) => setApprovedIds(Array.isArray(vals) ? vals : [])}
            />
          </div>

          <div className="form-field">
            <label htmlFor={`prov-approved-skills-${userId}`} className="form-label">
              Approved skill keys (comma-separated)
            </label>
            <input
              id={`prov-approved-skills-${userId}`}
              className="input-field"
              placeholder="e.g. tv-pcb-repair, ro-membrane"
              value={approvedSkillsText}
              onChange={(e) => setApprovedSkillsText(e.target.value)}
            />
          </div>
        </div>

        {pendingIds.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="form-label">Pending profession requests (not dispatch-eligible until approved)</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {pendingIds.map((pid) => (
                <span
                  key={pid}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#f5f5f5',
                    border: '1px solid #e2e3e6',
                    fontSize: 12.5,
                  }}
                >
                  <span>{profMap.get(pid)?.name || pid}</span>
                  <button
                    type="button"
                    className="sn-btn sn-btn--icon"
                    title="Approve profession"
                    aria-label="Approve profession"
                    style={{ width: 22, height: 22, padding: 0 }}
                    onClick={() => approvePendingProfession(pid)}
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    className="sn-btn sn-btn--icon"
                    title="Reject profession"
                    aria-label="Reject profession"
                    style={{ width: 22, height: 22, padding: 0 }}
                    onClick={() => rejectPendingProfession(pid)}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {pendingSkills.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="form-label">Pending skill requests</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {pendingSkills.map((sk) => (
                <span
                  key={sk}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px',
                    borderRadius: 999,
                    background: '#f5f5f5',
                    border: '1px solid #e2e3e6',
                    fontSize: 12.5,
                  }}
                >
                  <span>{sk}</span>
                  <button
                    type="button"
                    className="sn-btn sn-btn--icon"
                    title="Approve skill"
                    aria-label="Approve skill"
                    style={{ width: 22, height: 22, padding: 0 }}
                    onClick={() => approvePendingSkill(sk)}
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    className="sn-btn sn-btn--icon"
                    title="Reject skill"
                    aria-label="Reject skill"
                    style={{ width: 22, height: 22, padding: 0 }}
                    onClick={() => rejectPendingSkill(sk)}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="form-field" style={{ maxWidth: 480 }}>
          <label htmlFor={`prov-review-note-${userId}`} className="form-label">Review note (internal)</label>
          <input
            id={`prov-review-note-${userId}`}
            className="input-field"
            maxLength={400}
            placeholder="Optional note about profession or skill approval"
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
          />
        </div>
      </div>
    </section>
  );
};

export default ProviderProfessionsEditor;
