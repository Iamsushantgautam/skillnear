import React, { useEffect, useState } from 'react';
import { Monitor, Smartphone, Tablet, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../../utils/api';
import Button from '../../ui/Button';
import { formatDateTime } from '../../../utils/bookingTime';
import StatusBadge from '../shared/StatusBadge';
import { LoadingBoundary, SkeletonIcon, SkeletonText } from '../../ui/Skeleton';

const getDeviceIcon = (deviceType) => {
  if (deviceType === 'mobile') return Smartphone;
  if (deviceType === 'tablet') return Tablet;
  return Monitor;
};

const formatDeviceDateTime = (value) => formatDateTime(value, 'Unavailable');

const ProfileLoginDevicesSection = ({ user }) => {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removingId, setRemovingId] = useState('');

  useEffect(() => {
    if (!user?.token) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    api
      .get('/api/users/sessions', { signal: controller.signal })
      .then(({ data }) => {
        if (active) {
          setSessions(Array.isArray(data?.sessions) ? data.sessions : []);
        }
      })
      .catch((err) => {
        if (active && err?.code !== 'ERR_CANCELED') {
          setError(err?.response?.data?.message || 'Could not load login devices.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user?.token]);

  const handleRemove = async (sessionId) => {
    if (!sessionId || removingId) return;
    setRemovingId(sessionId);
    try {
      const { data } = await api.delete(`/api/users/sessions/${sessionId}`);
      setSessions(Array.isArray(data?.sessions) ? data.sessions : []);
      toast.success('Device removed from history.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not remove device.');
    } finally {
      setRemovingId('');
    }
  };

  return (
    <section className="dash-section dash-section--bordered" aria-label="Login devices">
      <div className="dash-section-head">
        <div>
          <h3 className="dash-section-title">Login devices</h3>
          <p className="dash-section-desc">Devices where your account signed in, with date and time.</p>
        </div>
      </div>

      {loading ? (
        <LoadingBoundary loading label="Loading login devices" className="dash-stack" style={{ gap: 'var(--space-2)' }}>
          {[1, 2].map((i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                padding: 'var(--space-3)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-control)',
              }}
              aria-hidden="true"
            >
              <SkeletonIcon loading size={18} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <SkeletonText loading width="46%" height={14} />
                <SkeletonText loading width="34%" height={11} />
              </div>
            </div>
          ))}
        </LoadingBoundary>
      ) : error ? (
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-error)' }}>
          {error}
        </p>
      ) : sessions.length === 0 ? (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-muted)', lineHeight: 1.5 }}>
          No login device history recorded yet. Devices appear here each time you sign in.
        </p>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-control)',
            overflow: 'hidden',
          }}
        >
          {sessions.map((session, idx) => {
            const Icon = getDeviceIcon(session.deviceType);
            const dateTime = formatDeviceDateTime(session.loggedInAt || session.lastActiveAt);
            return (
              <div
                key={session._id || `${session.deviceName}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                  padding: 'var(--space-3)',
                  borderTop: idx > 0 ? '1px solid var(--border-subtle)' : 'none',
                  backgroundColor: 'var(--surface-primary)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0, flex: 1 }}>
                  <Icon
                    size={18}
                    strokeWidth={1.75}
                    style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        style={{
                          fontSize: 'var(--text-sm)',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                        }}
                      >
                        {session.deviceName || 'Unknown device'}
                      </span>
                      {(session.isCurrent || sessions.length === 1) && (
                        <StatusBadge status="success" label="Current device" />
                      )}
                    </div>
                    {dateTime && (
                      <div
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-muted)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {dateTime}
                      </div>
                    )}
                  </div>
                </div>
                {session._id && (
                  <Button
                    variant="icon"
                    size="sm"
                    disabled={removingId === session._id}
                    aria-label={`Remove ${session.deviceName || 'device'} from history`}
                    title="Remove from history"
                    icon={<Trash2 size={14} aria-hidden="true" />}
                    onClick={() => handleRemove(session._id)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default ProfileLoginDevicesSection;
