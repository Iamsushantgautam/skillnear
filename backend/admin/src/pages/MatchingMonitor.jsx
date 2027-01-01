import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Radio, RefreshCw, ChevronDown, ChevronUp, MapPin, Clock, CheckCircle2, Settings } from 'lucide-react';
import api, { API_URL } from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatDateTime } from '../utils/istTime';
import { resolveItemLeafName } from '../../../utils/itemName';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import { LoadingState, EmptyState, ErrorBanner } from '../components/Feedback';
import './MatchingMonitor.css';

const STATUS_FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'SEARCHING', label: 'Searching' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'NO_PROVIDER_AVAILABLE', label: 'No Provider' },
  { key: 'EXPIRED', label: 'Expired' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

const STATUS_LABELS = {
  SEARCHING: 'Searching',
  ACCEPTED: 'Accepted',
  NO_PROVIDER_AVAILABLE: 'No provider',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
};

const OFFER_STATUS_LABELS = {
  ELIGIBLE: 'Eligible',
  OFFER_CREATED: 'Offer Created',
  SENT: 'Sent',
  RECEIVED: 'Received / Ack',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
  ACCEPTED: 'Accepted',
  CLOSED: 'Closed',
};

const SOURCE_LABELS = {
  CONFIGURED_SERVICE_AREA: 'Configured area',
  LAST_KNOWN_GPS: 'Last known',
  DEMO_VIRTUAL: 'Demo virtual',
  UNAVAILABLE: 'Unavailable',
};

const isCoordValid = (lat, lng) => {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (Math.abs(a) < 0.0001 && Math.abs(b) < 0.0001) return false;
  return a >= -90 && a <= 90 && b >= -180 && b <= 180;
};

const formatElapsed = (startedAt, endedAt, nowMs) => {
  if (!startedAt) return '—';
  const startMs = new Date(startedAt).getTime();
  const endMs = endedAt ? new Date(endedAt).getTime() : nowMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return '—';
  const totalSec = Math.floor((endMs - startMs) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
};

const formatDistance = (dist) => {
  if (dist === null || dist === undefined || !Number.isFinite(Number(dist))) return 'Unavailable';
  return `${Number(dist).toFixed(1)} km`;
};

const MatchingGeoMap = ({ trace }) => {
  const custLat = Number(trace?.customerLocation?.lat);
  const custLng = Number(trace?.customerLocation?.lng);
  const hasCust = trace?.customerLocation?.source === 'SELECTED_ADDRESS' && isCoordValid(custLat, custLng);

  if (!hasCust) {
    return (
      <div className="mm-map-panel">
        <div className="mm-map-head">
          <h3 className="mm-section-title">Search Area Map</h3>
          <span className="mm-detail__sub">Radius: {trace?.searchRadiusKm || 15} km</span>
        </div>
        <div className="mm-map-empty">
          Customer coordinates are unavailable for this booking request. Map projection is disabled to avoid displaying fabricated locations.
        </div>
      </div>
    );
  }

  const radiusKm = Math.max(1, Number(trace.searchRadiusKm || 15));
  const cosLat = Math.max(0.2, Math.cos((custLat * Math.PI) / 180));
  const offers = Array.isArray(trace.offers) ? trace.offers : [];

  const plotted = offers
    .filter((o) => isCoordValid(o?.coordinates?.lat, o?.coordinates?.lng))
    .map((o) => {
      const dxKm = (Number(o.coordinates.lng) - custLng) * 111.32 * cosLat;
      const dyKm = (Number(o.coordinates.lat) - custLat) * 110.574;
      const rawDist = Math.hypot(dxKm, dyKm);
      return { ...o, dxKm, dyKm, plotDistKm: rawDist };
    });

  const maxSpanKm = Math.max(
    radiusKm * 1.18,
    ...plotted.map((p) => Math.max(Math.abs(p.dxKm), Math.abs(p.dyKm)) * 1.25)
  );
  const width = 620;
  const height = 300;
  const cx = width / 2;
  const cy = height / 2;
  const scale = (Math.min(width, height) * 0.44) / maxSpanKm;
  const radiusPx = radiusKm * scale;

  return (
    <div className="mm-map-panel">
      <div className="mm-map-head">
        <h3 className="mm-section-title">
          Search Area Map {trace.hasVirtualDemoCoords ? '(includes Demo Virtual coordinates)' : ''}
        </h3>
        <span className="mm-detail__sub">
          Configured radius: {radiusKm} km · {plotted.length}/{offers.length} provider(s) mapped
        </span>
      </div>
      <svg
        className="mm-map-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Projected map centered on ${trace.locality || trace.city} with ${radiusKm} km search radius`}
      >
        <line x1="0" y1={cy} x2={width} y2={cy} stroke="#d4d4d8" strokeWidth="1" />
        <line x1={cx} y1="0" x2={cx} y2={height} stroke="#d4d4d8" strokeWidth="1" />

        <circle
          cx={cx}
          cy={cy}
          r={radiusPx * 0.5}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <circle
          cx={cx}
          cy={cy}
          r={radiusPx}
          fill="rgba(17, 24, 39, 0.04)"
          stroke="#111827"
          strokeWidth="1.25"
          strokeDasharray="6 4"
        />
        <text
          x={cx + radiusPx + 4}
          y={cy - 4}
          fill="#374151"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          {radiusKm} km
        </text>

        {plotted.map((p) => {
          const px = cx + p.dxKm * scale;
          const py = cy - p.dyKm * scale;
          const isDemo = p.coordinateSource === 'DEMO_VIRTUAL';
          const isArea = p.coordinateSource === 'CONFIGURED_SERVICE_AREA';
          return (
            <g key={p.providerId}>
              <line
                x1={cx}
                y1={cy}
                x2={px}
                y2={py}
                stroke="#9ca3af"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              {isDemo ? (
                <polygon
                  points={`${px},${py - 7} ${px + 7},${py} ${px},${py + 7} ${px - 7},${py}`}
                  fill="#ffffff"
                  stroke="#111827"
                  strokeWidth="1.6"
                  strokeDasharray="2 1.5"
                />
              ) : isArea ? (
                <rect x={px - 5} y={py - 5} width="10" height="10" fill="#1f2937" stroke="#ffffff" strokeWidth="1.5" />
              ) : (
                <circle cx={px} cy={py} r="5.5" fill="#4b5563" stroke="#ffffff" strokeWidth="1.5" />
              )}
              <text
                x={px + 9}
                y={py + 3}
                fill="#111827"
                fontSize="10"
                fontFamily="IBM Plex Sans, sans-serif"
                fontWeight="600"
              >
                {p.providerName} ({formatDistance(p.distanceKm ?? p.plotDistKm)})
              </text>
            </g>
          );
        })}

        <g>
          <circle cx={cx} cy={cy} r="7" fill="#111827" stroke="#ffffff" strokeWidth="2.5" />
          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            fill="#111827"
            fontSize="10.5"
            fontFamily="IBM Plex Sans, sans-serif"
            fontWeight="700"
          >
            Customer ({trace.locality || trace.city || 'Selected address'})
          </text>
        </g>
      </svg>
      <div className="mm-map-legend">
        <span className="mm-legend-item">
          <span className="mm-legend-swatch mm-legend-swatch--customer" /> Customer request location
        </span>
        <span className="mm-legend-item">
          <span className="mm-legend-swatch mm-legend-swatch--area" /> Configured service area
        </span>
        <span className="mm-legend-item">
          <span className="mm-legend-swatch mm-legend-swatch--gps" /> Last known coordinates
        </span>
        <span className="mm-legend-item">
          <span className="mm-legend-swatch mm-legend-swatch--demo" /> Demo virtual coordinates (not live GPS)
        </span>
      </div>
    </div>
  );
};

const MatchingMonitor = () => {
  const { user } = useAuthStore();
  const [traces, setTraces] = useState([]);
  const [counts, setCounts] = useState({ ALL: 0, SEARCHING: 0, ACCEPTED: 0, NO_PROVIDER_AVAILABLE: 0, EXPIRED: 0, CANCELLED: 0 });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connState, setConnState] = useState('reconnecting');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagData, setDiagData] = useState(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchConfig, setSearchConfig] = useState({
    defaultSearchDurationSeconds: 180,
    extensionDurationSeconds: 120,
    maxExtensions: 2,
    customerDecisionTimeoutSeconds: 60,
  });
  const [configSaving, setConfigSaving] = useState(false);
  const [configMessage, setConfigMessage] = useState('');
  const [configError, setConfigError] = useState('');
  const abortRef = useRef(null);

  const loadSearchConfig = useCallback(async () => {
    try {
      const { data } = await api.get('/api/admin/matching-monitor/config');
      if (data?.config) {
        setSearchConfig({
          defaultSearchDurationSeconds: data.config.defaultSearchDurationSeconds,
          extensionDurationSeconds: data.config.extensionDurationSeconds,
          maxExtensions: data.config.maxExtensions,
          customerDecisionTimeoutSeconds: data.config.customerDecisionTimeoutSeconds,
        });
      }
    } catch {
      /* keep current draft */
    }
  }, []);

  useEffect(() => {
    loadSearchConfig();
  }, [loadSearchConfig]);

  const handleSaveSearchConfig = async (e) => {
    e.preventDefault();
    setConfigSaving(true);
    setConfigMessage('');
    setConfigError('');
    try {
      const { data } = await api.put('/api/admin/matching-monitor/config', {
        defaultSearchDurationSeconds: Number(searchConfig.defaultSearchDurationSeconds),
        extensionDurationSeconds: Number(searchConfig.extensionDurationSeconds),
        maxExtensions: Number(searchConfig.maxExtensions),
        customerDecisionTimeoutSeconds: Number(searchConfig.customerDecisionTimeoutSeconds),
      });
      if (data?.config) {
        setSearchConfig({
          defaultSearchDurationSeconds: data.config.defaultSearchDurationSeconds,
          extensionDurationSeconds: data.config.extensionDurationSeconds,
          maxExtensions: data.config.maxExtensions,
          customerDecisionTimeoutSeconds: data.config.customerDecisionTimeoutSeconds,
        });
      }
      setConfigMessage('Search timeout settings saved. Applied to new bookings immediately.');
    } catch (err) {
      setConfigError(formatAdminApiError(err, 'Could not save search timeout settings.'));
    } finally {
      setConfigSaving(false);
    }
  };

  const fetchTraces = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const params = statusFilter !== 'ALL' ? { status: statusFilter } : {};
      const { data } = await api.get('/api/admin/matching-monitor', { params });
      const list = Array.isArray(data?.traces) ? data.traces : [];
      setTraces(list);
      if (data?.counts) setCounts(data.counts);
      setSelectedBookingId((prev) => {
        if (prev && list.some((t) => t.bookingId === prev)) return prev;
        return list[0]?.bookingId || '';
      });
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load live matching monitor.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchTraces();
    }
  }, [user, fetchTraces]);

  // 1-second tick for live elapsed timers while any visible trace is SEARCHING
  const hasSearching = traces.some((t) => t.matchStatus === 'SEARCHING');
  useEffect(() => {
    if (!hasSearching) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasSearching]);

  // Authenticated SSE stream via fetch + Bearer Authorization header (no token in query string)
  useEffect(() => {
    if (!user?.token || user.role !== 'admin') return undefined;
    let active = true;
    let retryMs = 1500;
    let retryTimer = null;

    const connect = async () => {
      if (!active) return;
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        setConnState('reconnecting');
        const response = await fetch(`${API_URL}/api/admin/matching-monitor/stream`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${user.token}`,
            Accept: 'text/event-stream',
          },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`Stream HTTP ${response.status}`);
        }
        setConnState('live');
        retryMs = 1500;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            if (!frame || frame.startsWith(':')) continue;
            const lines = frame.split('\n');
            let eventName = 'message';
            let dataRaw = '';
            for (const line of lines) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
            }
            if (eventName === 'matchMonitorUpdate' && dataRaw) {
              try {
                const updated = JSON.parse(dataRaw);
                if (!updated?.bookingId) continue;
                setTraces((prev) => {
                  const idx = prev.findIndex((t) => t.bookingId === updated.bookingId);
                  if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = updated;
                    return next;
                  }
                  if (statusFilter === 'ALL' || statusFilter === updated.matchStatus) {
                    return [updated, ...prev];
                  }
                  return prev;
                });
                fetchTraces({ silent: true });
              } catch {
                /* ignore malformed frame */
              }
            }
          }
        }
      } catch (err) {
        if (!active || err?.name === 'AbortError') return;
        setConnState('offline');
        retryTimer = window.setTimeout(() => {
          retryMs = Math.min(15000, retryMs * 2);
          connect();
        }, retryMs);
      }
    };

    connect();
    return () => {
      active = false;
      if (retryTimer) window.clearTimeout(retryTimer);
      abortRef.current?.abort();
    };
  }, [user?.token, user?.role, statusFilter, fetchTraces]);

  const selectedTrace = traces.find((t) => t.bookingId === selectedBookingId) || null;

  useEffect(() => {
    setDiagOpen(false);
    setDiagData(null);
  }, [selectedBookingId]);

  const toggleDiagnostics = async () => {
    if (!selectedTrace?.bookingId) return;
    const nextOpen = !diagOpen;
    setDiagOpen(nextOpen);
    if (nextOpen && !diagData) {
      setDiagLoading(true);
      try {
        const { data } = await api.get(
          `/api/admin/matching-monitor/${selectedTrace.bookingId}`,
          { params: { includeDiagnostics: true } }
        );
        setDiagData(data?.trace || null);
      } catch {
        setDiagData(null);
      } finally {
        setDiagLoading(false);
      }
    }
  };

  const connLabel =
    connState === 'live' ? 'Live' : connState === 'reconnecting' ? 'Connecting…' : 'Reconnecting';

  return (
    <div className="mm-page">
      <PageHeader
        title="Live Matching Monitor"
        description="Admin-only real-time view of customer requests, eligible nearby provider offers, receipt acknowledgments, and final assignment summaries."
        actions={
          <div className="mm-conn-wrap">
            <span className={`mm-conn mm-conn--${connState}`} role="status" aria-live="polite">
              <span className="mm-conn__dot" aria-hidden="true" />
              {connLabel}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSettingsOpen((prev) => !prev)}
              icon={<Settings size={14} strokeWidth={1.6} />}
            >
              Timer settings
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fetchTraces()}
              icon={<RefreshCw size={14} strokeWidth={1.6} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {settingsOpen && (
        <form className="mm-settings-card" onSubmit={handleSaveSearchConfig}>
          <div className="mm-settings-head">
            <div>
              <h2 className="mm-section-title">Search Timeout &amp; Extension Settings</h2>
              <p className="mm-detail__sub" style={{ margin: '2px 0 0' }}>
                Global defaults controlling how long SkillNear searches nearby providers before pausing for extension or auto-cancelling.
              </p>
            </div>
            <Button type="submit" variant="primary" size="sm" disabled={configSaving}>
              {configSaving ? 'Saving…' : 'Save settings'}
            </Button>
          </div>

          <div className="mm-settings-grid">
            <label className="mm-settings-field">
              <span>Default search duration (sec)</span>
              <input
                type="number"
                min={30}
                max={3600}
                step={1}
                value={searchConfig.defaultSearchDurationSeconds}
                onChange={(e) =>
                  setSearchConfig((prev) => ({ ...prev, defaultSearchDurationSeconds: e.target.value }))
                }
              />
              <small>30–3600s ({(Number(searchConfig.defaultSearchDurationSeconds || 0) / 60).toFixed(1)} min)</small>
            </label>

            <label className="mm-settings-field">
              <span>Extension duration (sec)</span>
              <input
                type="number"
                min={30}
                max={1800}
                step={1}
                value={searchConfig.extensionDurationSeconds}
                onChange={(e) =>
                  setSearchConfig((prev) => ({ ...prev, extensionDurationSeconds: e.target.value }))
                }
              />
              <small>30–1800s ({(Number(searchConfig.extensionDurationSeconds || 0) / 60).toFixed(1)} min)</small>
            </label>

            <label className="mm-settings-field">
              <span>Max extensions</span>
              <input
                type="number"
                min={0}
                max={10}
                step={1}
                value={searchConfig.maxExtensions}
                onChange={(e) =>
                  setSearchConfig((prev) => ({ ...prev, maxExtensions: e.target.value }))
                }
              />
              <small>0–10 extensions per booking</small>
            </label>

            <label className="mm-settings-field">
              <span>Decision timeout (sec)</span>
              <input
                type="number"
                min={15}
                max={600}
                step={1}
                value={searchConfig.customerDecisionTimeoutSeconds}
                onChange={(e) =>
                  setSearchConfig((prev) => ({ ...prev, customerDecisionTimeoutSeconds: e.target.value }))
                }
              />
              <small>15–600s before auto-cancel</small>
            </label>
          </div>

          {configMessage && <p className="mm-settings-feedback is-ok">{configMessage}</p>}
          {configError && <p className="mm-settings-feedback is-err">{configError}</p>}
        </form>
      )}

      <div className="mm-toolbar">
        <div className="mm-filters" role="tablist" aria-label="Filter matching requests">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === f.key}
              className={`mm-filter-btn${statusFilter === f.key ? ' is-active' : ''}`}
              onClick={() => setStatusFilter(f.key)}
            >
              <span>{f.label}</span>
              <span className="mm-filter-count">{counts[f.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={fetchTraces} />}

      {loading ? (
        <LoadingState label="Loading matching traces…" />
      ) : traces.length === 0 ? (
        <EmptyState
          icon={<Radio size={28} strokeWidth={1.5} />}
          title="No matching traces yet"
          description="Submit a booking request as a customer to watch real-time provider matching appear here."
        />
      ) : (
        <div className="mm-grid">
          <section className="mm-feed" aria-label="Booking matching feed">
            <div className="mm-feed__head">
              <span>Requests</span>
              <span>{traces.length} shown</span>
            </div>
            <div className="mm-feed__list">
              {traces.map((t) => {
                const isSelected = t.bookingId === selectedBookingId;
                const elapsed = formatElapsed(
                  t.startedAt,
                  t.matchStatus === 'SEARCHING' ? null : t.closedAt || t.acceptedAt,
                  nowMs
                );
                return (
                  <button
                    key={t.bookingId}
                    type="button"
                    className={`mm-feed-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedBookingId(t.bookingId)}
                  >
                    <div className="mm-feed-item__top">
                      <span className="mm-feed-item__id">
                        {t.serviceOrderId || t.bookingId.slice(-8).toUpperCase()}
                      </span>
                      <span className={`mm-feed-item__status mm-feed-item__status--${String(t.matchStatus).toLowerCase()}`}>
                        {STATUS_LABELS[t.matchStatus] || t.matchStatus}
                      </span>
                    </div>
                    <div className="mm-feed-item__cat">{t.categoryName}</div>
                    <div className="mm-feed-item__meta">
                      <span>{t.locality || t.city}</span>
                      <span>{t.searchRadiusKm} km</span>
                      <span>{t.totalUniqueOffers} offered</span>
                      <span>{elapsed}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {selectedTrace && (
            <section className="mm-detail" aria-label="Selected matching trace details">
              <div className="mm-detail__head">
                <div>
                  <h2 className="mm-detail__title">{selectedTrace.categoryName}</h2>
                  <p className="mm-detail__sub">
                    ID: {selectedTrace.serviceOrderId || selectedTrace.bookingId} · Created{' '}
                    {formatDateTime(selectedTrace.startedAt)} IST
                  </p>
                </div>
                <span className={`mm-pill${selectedTrace.matchStatus === 'SEARCHING' ? ' mm-pill--dark' : ''}`}>
                  {selectedTrace.matchStatus === 'ACCEPTED' && <CheckCircle2 size={14} strokeWidth={1.7} />}
                  {STATUS_LABELS[selectedTrace.matchStatus] || selectedTrace.matchStatus}
                </span>
              </div>

              {selectedTrace.matchStatus === 'ACCEPTED' ? (
                <div className="mm-accepted-card" aria-label="Final accepted request summary">
                  <div className="mm-accepted-head">
                    <h3 className="mm-accepted-title">Final Assignment Summary</h3>
                    <span className="mm-detail__sub">Matched & closed</span>
                  </div>
                  <dl className="mm-accepted-rows">
                    <div className="mm-accepted-row">
                      <dt>Requested by</dt>
                      <dd>{selectedTrace.customerLabel}</dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Booking ID</dt>
                      <dd style={{ fontFamily: 'var(--font-outlier)' }}>
                        {selectedTrace.serviceOrderId || selectedTrace.bookingId}
                      </dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Service category</dt>
                      <dd>{selectedTrace.categoryName}</dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Search range</dt>
                      <dd>{selectedTrace.acceptedSummary?.searchRadiusKm ?? selectedTrace.searchRadiusKm} km</dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Accepted provider</dt>
                      <dd>
                        {selectedTrace.acceptedSummary?.providerName || 'Assigned provider'}
                        {selectedTrace.acceptedSummary?.providerId && (
                          <span style={{ display: 'block', fontSize: '11px', fontWeight: 400, color: 'var(--color-muted)', fontFamily: 'var(--font-outlier)' }}>
                            {selectedTrace.acceptedSummary.providerId}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Accepted provider distance</dt>
                      <dd>{formatDistance(selectedTrace.acceptedSummary?.distanceKm)}</dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Requests sent to</dt>
                      <dd>
                        {selectedTrace.acceptedSummary?.uniqueProvidersOffered ?? selectedTrace.totalUniqueOffers}{' '}
                        unique provider(s)
                      </dd>
                    </div>
                    <div className="mm-accepted-row">
                      <dt>Accepted at</dt>
                      <dd>{formatDateTime(selectedTrace.acceptedSummary?.acceptedAt || selectedTrace.acceptedAt)} IST</dd>
                    </div>
                  </dl>
                  <p className="mm-accepted-note">
                    Full recipient list is intentionally hidden after assignment. The matching trace remains preserved in backend records for audit.
                  </p>
                </div>
              ) : (
                <>
                  <div className="mm-meta-grid">
                    <div className="mm-meta-cell">
                      <div className="mm-meta-label">Customer</div>
                      <div className="mm-meta-value">{selectedTrace.customerLabel}</div>
                    </div>
                    <div className="mm-meta-cell">
                      <div className="mm-meta-label">Locality</div>
                      <div className="mm-meta-value">
                        <MapPin size={12} strokeWidth={1.7} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        {[selectedTrace.locality, selectedTrace.city, selectedTrace.pincode].filter(Boolean).join(', ')}
                      </div>
                    </div>
                    <div className="mm-meta-cell">
                      <div className="mm-meta-label">Search Range</div>
                      <div className="mm-meta-value mm-meta-value--mono">{selectedTrace.searchRadiusKm} km</div>
                    </div>
                    <div className="mm-meta-cell">
                      <div className="mm-meta-label">Elapsed Search Time</div>
                      <div className="mm-meta-value mm-meta-value--mono">
                        <Clock size={12} strokeWidth={1.7} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                        {formatElapsed(
                          selectedTrace.startedAt,
                          selectedTrace.matchStatus === 'SEARCHING' ? null : selectedTrace.closedAt,
                          nowMs
                        )}
                      </div>
                    </div>
                    <div className="mm-meta-cell">
                      <div className="mm-meta-label">Distinct Offered</div>
                      <div className="mm-meta-value mm-meta-value--mono">{selectedTrace.totalUniqueOffers}</div>
                    </div>
                  </div>

                  {Array.isArray(selectedTrace.itemsSummary) && selectedTrace.itemsSummary.length > 0 && (
                    <div className="mm-items-line" aria-label="Requested items">
                      {selectedTrace.itemsSummary.map((item, idx) => (
                        <span key={`${item.title}-${idx}`} className="mm-item-tag">
                          {resolveItemLeafName(item, 'Service')} × {item.quantity}
                        </span>
                      ))}
                    </div>
                  )}

                  <MatchingGeoMap trace={selectedTrace} />

                  <div className="mm-table-wrap">
                    <div className="mm-table-head">
                      <h3 className="mm-section-title">
                        Targeted Providers ({Array.isArray(selectedTrace.offers) ? selectedTrace.offers.length : 0})
                      </h3>
                      <span className="mm-detail__sub">
                        Marked “Received / Ack” only after provider client acknowledgment
                      </span>
                    </div>
                    {!Array.isArray(selectedTrace.offers) || selectedTrace.offers.length === 0 ? (
                      <div className="mm-map-empty">
                        No eligible providers matched this request within the configured strict category and location rules.
                      </div>
                    ) : (
                      <table className="mm-table">
                        <thead>
                          <tr>
                            <th>Provider</th>
                            <th>Category</th>
                            <th>Locality</th>
                            <th>Distance</th>
                            <th>Coord Source</th>
                            <th>Status</th>
                            <th>Ack / Updated</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedTrace.offers.map((offer) => (
                            <tr key={offer.providerId}>
                              <td>
                                <strong>{offer.providerName}</strong>
                              </td>
                              <td>{offer.categoryName || '—'}</td>
                              <td>{[offer.locality, offer.pincode].filter(Boolean).join(', ') || '—'}</td>
                              <td style={{ fontFamily: 'var(--font-outlier)' }}>{formatDistance(offer.distanceKm)}</td>
                              <td>{SOURCE_LABELS[offer.coordinateSource] || offer.coordinateSource}</td>
                              <td>
                                <span className={`mm-offer-status mm-offer-status--${String(offer.status).toLowerCase()}`}>
                                  {OFFER_STATUS_LABELS[offer.status] || offer.status}
                                </span>
                              </td>
                              <td style={{ fontFamily: 'var(--font-outlier)', color: 'var(--color-muted)' }}>
                                {offer.acknowledgedAt
                                  ? formatDateTime(offer.acknowledgedAt)
                                  : offer.declinedAt
                                  ? formatDateTime(offer.declinedAt)
                                  : offer.sentAt
                                  ? formatDateTime(offer.sentAt)
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div className="mm-diag">
                    <button
                      type="button"
                      className="mm-diag-toggle"
                      aria-expanded={diagOpen}
                      onClick={toggleDiagnostics}
                    >
                      {diagOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      <span>
                        Excluded candidates & diagnostics ({selectedTrace.excludedCount ?? 0})
                      </span>
                    </button>

                    {diagOpen && (
                      diagLoading ? (
                        <p className="mm-detail__sub">Loading diagnostics…</p>
                      ) : (
                        <>
                          {Array.isArray(diagData?.excludedCandidates) && diagData.excludedCandidates.length > 0 ? (
                            <div className="mm-table-wrap">
                              <table className="mm-table">
                                <thead>
                                  <tr>
                                    <th>Provider</th>
                                    <th>Category</th>
                                    <th>Distance</th>
                                    <th>Exclusion Reasons</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {diagData.excludedCandidates.map((cand) => (
                                    <tr key={cand.providerId}>
                                      <td>{cand.providerName}</td>
                                      <td>{cand.categoryName || '—'}</td>
                                      <td style={{ fontFamily: 'var(--font-outlier)' }}>{formatDistance(cand.distanceKm)}</td>
                                      <td>
                                        {(cand.reasons || []).map((r) => (
                                          <span key={r} className="mm-reason-chip">{r}</span>
                                        ))}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="mm-detail__sub">No excluded candidates recorded for this trace.</p>
                          )}

                          {Array.isArray(diagData?.events) && diagData.events.length > 0 && (
                            <div className="mm-table-wrap">
                              <div className="mm-table-head">
                                <h4 className="mm-section-title">Event Trace</h4>
                              </div>
                              <table className="mm-table">
                                <thead>
                                  <tr>
                                    <th>Time (IST)</th>
                                    <th>Event</th>
                                    <th>Note</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {diagData.events.slice(-15).reverse().map((ev) => (
                                    <tr key={ev.eventId}>
                                      <td style={{ fontFamily: 'var(--font-outlier)', whiteSpace: 'nowrap' }}>
                                        {formatDateTime(ev.at)}
                                      </td>
                                      <td style={{ fontFamily: 'var(--font-outlier)' }}>{ev.type}</td>
                                      <td>{ev.note || '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </>
                      )
                    )}
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export default MatchingMonitor;
