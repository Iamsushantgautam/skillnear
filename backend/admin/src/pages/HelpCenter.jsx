import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MessageSquare, RefreshCw, RotateCcw, Send } from 'lucide-react';
import api, { API_URL } from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { formatDateTime } from '../utils/istTime';
import useAuthStore from '../store/useAuthStore';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import { ErrorBanner } from '../components/Feedback';
import './HelpCenter.css';

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
];

const formatRupees = (paise) => {
  const n = Number(paise || 0) / 100;
  return `₹${n.toFixed(n % 1 === 0 ? 0 : 2)}`;
};

const HelpCenter = () => {
  const user = useAuthStore((s) => s.user);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [threads, setThreads] = useState([]);
  const [selectedThreadId, setSelectedThreadId] = useState('');
  const [selectedThread, setSelectedThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [replyDraft, setReplyDraft] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [error, setError] = useState('');
  const [connLive, setConnLive] = useState(false);
  const endRef = useRef(null);
  const selectedIdRef = useRef('');

  useEffect(() => {
    selectedIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  const fetchThreads = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const { data } = await api.get(`/api/admin/support/threads?${params.toString()}`);
      setThreads(Array.isArray(data?.threads) ? data.threads : []);
      setError('');
    } catch (err) {
      if (!silent) {
        setError(formatAdminApiError(err, 'Unable to load support threads.'));
      }
    } finally {
      if (!silent) setLoadingList(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    fetchThreads();
  }, [fetchThreads]);

  const openThread = useCallback(async (threadId) => {
    if (!threadId) return;
    setSelectedThreadId(threadId);
    setLoadingThread(true);
    try {
      const { data } = await api.get(`/api/admin/support/threads/${threadId}`);
      setSelectedThread(data?.thread || null);
      setMessages(Array.isArray(data?.messages) ? data.messages : []);
      setThreads((prev) =>
        prev.map((t) => (t._id === threadId ? { ...t, unreadForAdmin: 0 } : t))
      );
      setError('');
    } catch (err) {
      setError(formatAdminApiError(err, 'Unable to open support conversation.'));
    } finally {
      setLoadingThread(false);
    }
  }, []);

  // Authorized SSE stream for instant incoming customer messages (zero extra deps)
  useEffect(() => {
    if (!user?.token || user.role !== 'admin') return undefined;
    let active = true;
    let retryTimer = null;
    const controller = new AbortController();

    const connect = async () => {
      try {
        const res = await fetch(`${API_URL}/api/admin/support/stream`, {
          headers: { Authorization: `Bearer ${user.token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error('Stream unavailable');
        if (active) setConnLive(true);
        const reader = res.body.getReader();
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
            let eventName = 'message';
            let dataRaw = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
            }
            if (!dataRaw) continue;
            try {
              const payload = JSON.parse(dataRaw);
              if (eventName === 'supportMessage' && payload?.threadId) {
                if (String(payload.threadId) === String(selectedIdRef.current)) {
                  setMessages((prev) =>
                    prev.some((m) => String(m._id) === String(payload._id))
                      ? prev
                      : [...prev, payload]
                  );
                }
              } else if (eventName === 'supportThreadUpdated' && payload?._id) {
                if (String(payload._id) === String(selectedIdRef.current)) {
                  setSelectedThread(payload);
                }
                setThreads((prev) => {
                  const idx = prev.findIndex((t) => String(t._id) === String(payload._id));
                  const next = idx >= 0
                    ? prev.map((t, i) => (i === idx ? payload : t))
                    : [payload, ...prev];
                  return next.sort(
                    (a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0)
                  );
                });
              }
            } catch {
              /* ignore malformed frame */
            }
          }
        }
      } catch {
        if (!active) return;
        setConnLive(false);
        retryTimer = window.setTimeout(connect, 5000);
      }
    };

    connect();
    return () => {
      active = false;
      if (retryTimer) window.clearTimeout(retryTimer);
      controller.abort();
    };
  }, [user?.token, user?.role]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSendReply = async (e) => {
    e?.preventDefault?.();
    const clean = replyDraft.trim();
    if (!clean || !selectedThreadId || sending) return;
    setSending(true);
    try {
      const { data } = await api.post(`/api/admin/support/threads/${selectedThreadId}/messages`, {
        text: clean,
      });
      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => String(m._id) === String(data.message._id))
            ? prev
            : [...prev, data.message]
        );
      }
      if (data?.thread) {
        setSelectedThread(data.thread);
        setThreads((prev) =>
          prev.map((t) => (t._id === data.thread._id ? data.thread : t))
        );
      }
      setReplyDraft('');
      setError('');
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not send reply.'));
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!selectedThread || updatingStatus) return;
    const nextStatus = selectedThread.status === 'resolved' ? 'open' : 'resolved';
    setUpdatingStatus(true);
    try {
      const { data } = await api.patch(`/api/admin/support/threads/${selectedThread._id}/status`, {
        status: nextStatus,
      });
      if (data?.thread) {
        setSelectedThread(data.thread);
        setThreads((prev) =>
          prev.map((t) => (t._id === data.thread._id ? data.thread : t))
        );
      }
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not update ticket status.'));
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Help Center"
        description="Private booking-specific customer support conversations. Providers cannot view these threads."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="hc-pill">{connLive ? 'Live' : 'Reconnecting'}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fetchThreads()}
              icon={<RefreshCw size={14} strokeWidth={1.6} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} />}

      <div className={`hc-shell${selectedThreadId ? ' has-selection' : ''}`}>
        <aside className="hc-list-pane" aria-label="Support conversations">
          <div className="hc-list-controls">
            <input
              type="search"
              className="hc-search"
              placeholder="Search booking ID, customer, or issue…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="hc-tabs" role="tablist" aria-label="Filter support status">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.key}
                  className={`hc-tab${statusFilter === tab.key ? ' is-active' : ''}`}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="hc-thread-list">
            {loadingList && threads.length === 0 ? (
              <div className="hc-empty-pane">Loading support requests…</div>
            ) : threads.length === 0 ? (
              <div className="hc-empty-pane">
                <MessageSquare size={22} style={{ opacity: 0.45, marginBottom: 6 }} />
                <div>No support conversations found.</div>
              </div>
            ) : (
              threads.map((t) => {
                const isSelected = t._id === selectedThreadId;
                return (
                  <button
                    key={t._id}
                    type="button"
                    className={`hc-thread-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => openThread(t._id)}
                  >
                    <div className="hc-thread-top">
                      <span className="hc-thread-title">
                        {t.subject || `${t.customer?.name || 'Customer'} · ${t.booking?.categoryName || 'General support'}`}
                      </span>
                      {t.unreadForAdmin > 0 && (
                        <span className="hc-unread">{t.unreadForAdmin}</span>
                      )}
                    </div>
                    <div className="hc-thread-meta">
                      <span>{t.ticketNumber || 'Ticket'}</span>
                      <span>· {t.customer?.name || 'Customer'}</span>
                      <span>· {t.issueLabel || 'Support request'}</span>
                      {t.booking?.serviceOrderId && <span>· Booking {t.booking.serviceOrderId}</span>}
                    </div>
                    <div className="hc-thread-preview">{t.lastMessageText || 'No messages yet'}</div>
                    <div className="hc-thread-bottom">
                      <span className={`hc-pill${t.status === 'resolved' ? ' hc-pill--resolved' : ''}`}>
                        {t.status === 'resolved' ? 'Resolved' : 'Open'}
                      </span>
                      <span style={{ fontSize: 11, color: '#737373' }}>
                        {t.lastMessageAt ? formatDateTime(t.lastMessageAt) : ''}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="hc-chat-pane" aria-label="Selected support conversation">
          {!selectedThread ? (
            <div className="hc-empty-pane">
              {loadingThread ? 'Loading conversation…' : 'Select a conversation to view details and reply.'}
            </div>
          ) : (
            <>
              <header className="hc-chat-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <button
                    type="button"
                    className="hc-chat-back"
                    aria-label="Back to list"
                    onClick={() => {
                      setSelectedThreadId('');
                      setSelectedThread(null);
                    }}
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14.5, color: '#0f0f0f' }}>
                      {selectedThread.customer?.name || 'Customer'}
                    </div>
                    <div style={{ fontSize: 12, color: '#666666' }}>
                      {[selectedThread.customer?.email, selectedThread.customer?.phone]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={updatingStatus}
                    onClick={handleToggleStatus}
                    icon={
                      selectedThread.status === 'resolved' ? (
                        <RotateCcw size={14} />
                      ) : (
                        <CheckCircle2 size={14} />
                      )
                    }
                  >
                    {selectedThread.status === 'resolved' ? 'Reopen' : 'Mark resolved'}
                  </Button>
                </div>
              </header>

              <div className="hc-chat-booking-bar">
                <div>
                  <strong>{selectedThread.ticketNumber || 'Ticket'}</strong>
                  {selectedThread.subject && ` · ${selectedThread.subject}`}
                  {selectedThread.booking ? (
                    <>
                      {` · ${selectedThread.booking.categoryName || 'Booking'}`}
                      {selectedThread.booking.serviceOrderId && ` (${selectedThread.booking.serviceOrderId})`}
                      {selectedThread.booking.status && ` · Status: ${selectedThread.booking.status}`}
                      {Number.isFinite(Number(selectedThread.booking.totalPricePaise)) &&
                        ` · ${formatRupees(selectedThread.booking.totalPricePaise)}`}
                    </>
                  ) : (
                    ' · General inquiry'
                  )}
                  {selectedThread.issueLabel && ` · ${selectedThread.issueLabel}`}
                </div>
                {selectedThread.booking?._id && (
                  <Link to="/activity" style={{ fontWeight: 600, color: '#0f0f0f' }}>
                    View in Bookings
                  </Link>
                )}
              </div>

              <div className="hc-messages">
                {loadingThread && messages.length === 0 ? (
                  <div className="hc-empty-pane">Loading messages…</div>
                ) : messages.length === 0 ? (
                  <div className="hc-empty-pane">No messages in this thread yet.</div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m._id}
                      className={`hc-msg ${m.senderRole === 'admin' ? 'hc-msg--admin' : 'hc-msg--customer'}`}
                    >
                      <span className="hc-msg__meta">
                        {m.senderRole === 'admin' ? 'SkillNear Support' : m.senderName || 'Customer'}
                      </span>
                      <div className="hc-msg__bubble">{m.text}</div>
                      {m.createdAt && (
                        <span className="hc-msg__meta">{formatDateTime(m.createdAt)}</span>
                      )}
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              <form className="hc-composer" onSubmit={handleSendReply}>
                <textarea
                  rows={1}
                  placeholder="Write a reply to the customer…"
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendReply();
                    }
                  }}
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={sending || !replyDraft.trim()}
                  icon={<Send size={14} />}
                >
                  {sending ? 'Sending…' : 'Reply'}
                </Button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default HelpCenter;
