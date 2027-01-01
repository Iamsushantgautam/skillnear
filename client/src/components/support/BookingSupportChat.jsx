import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Send, Lock, MessageSquare, RefreshCw, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { acquireSocket, releaseSocket } from '../../utils/socket';
import { formatDateTime } from '../../utils/bookingTime';
import { SUPPORT_ISSUE_OPTIONS, SUPPORT_MESSAGE_MAX_LENGTH } from '../../utils/supportIssues';
import { BookingStatusText } from '../booking/BookingStatusText';
import Button from '../ui/Button';
import '../../styles/BookingSupportChat.css';

const BookingSupportChat = ({
  bookingId = '',
  threadId = '',
  user,
  onBack,
  onCreateTicket,
}) => {
  const [booking, setBooking] = useState(null);
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [selectedIssue, setSelectedIssue] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  const loadEndpoint = threadId
    ? `/api/support/threads/${threadId}`
    : bookingId
      ? `/api/support/bookings/${bookingId}`
      : '';

  const loadThread = useCallback(
    async ({ silent = false } = {}) => {
      if (!loadEndpoint) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const { data } = await api.get(loadEndpoint);
        setBooking(data?.booking || null);
        setThread(data?.thread || null);
        setMessages(Array.isArray(data?.messages) ? data.messages : []);
        if (data?.thread?.issueCode) {
          setSelectedIssue((prev) => prev || data.thread.issueCode);
        }
        setError('');
      } catch (err) {
        if (!silent) {
          const status = err?.response?.status;
          const serverMsg = err?.response?.data?.message;
          setError(
            status === 404 && /route not found/i.test(String(serverMsg || ''))
              ? 'Support API route is unavailable on the running server. Please restart the backend server and retry.'
              : serverMsg || 'Unable to open support chat right now.'
          );
          setBooking(null);
          setThread(null);
          setMessages([]);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [loadEndpoint]
  );

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  useEffect(() => {
    if (!user?._id || (!bookingId && !threadId)) return undefined;
    const socket = acquireSocket(user._id, user.token);
    if (!socket) return undefined;

    const matchesCurrent = (obj) => {
      if (!obj) return false;
      if (threadId && String(obj.threadId || obj._id) === String(threadId)) return true;
      if (thread?._id && String(obj.threadId || obj._id) === String(thread._id)) return true;
      if (bookingId && obj.bookingId && String(obj.bookingId) === String(bookingId)) return true;
      return false;
    };

    const onSupportMessage = (msg) => {
      if (!matchesCurrent(msg)) return;
      setMessages((prev) => {
        if (prev.some((m) => String(m._id) === String(msg._id))) return prev;
        return [...prev, msg];
      });
    };

    const onThreadUpdated = (updated) => {
      if (!matchesCurrent(updated)) return;
      setThread(updated);
      if (updated.issueCode) setSelectedIssue((prev) => prev || updated.issueCode);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadThread({ silent: true });
      }
    };

    socket.on('supportMessage', onSupportMessage);
    socket.on('supportThreadUpdated', onThreadUpdated);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      socket.off('supportMessage', onSupportMessage);
      socket.off('supportThreadUpdated', onThreadUpdated);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseSocket();
    };
  }, [user?._id, user?.token, bookingId, threadId, thread?._id, loadThread]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e) => {
    e?.preventDefault?.();
    const cleanText = draft.trim();
    if (!cleanText || sending) return;
    if (!thread && !selectedIssue) {
      toast.error('Please select an issue option first.');
      return;
    }
    const postUrl = thread?._id
      ? `/api/support/threads/${thread._id}/messages`
      : `/api/support/bookings/${bookingId}/messages`;

    setSending(true);
    setError('');
    try {
      const { data } = await api.post(postUrl, {
        issueCode: selectedIssue || thread?.issueCode || '',
        text: cleanText,
      });
      if (data?.thread) setThread(data.thread);
      if (data?.message) {
        setMessages((prev) => {
          if (prev.some((m) => String(m._id) === String(data.message._id))) return prev;
          return [...prev, data.message];
        });
      }
      setDraft('');
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not send message. Please try again.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (loading) {
    return (
      <section className="bsup-wrap bsup-wrap--compact" aria-busy="true">
        <header className="bsup-head">
          <div className="bsup-head__left">
            <button type="button" className="bsup-back-btn" onClick={onBack} aria-label="Back">
              <ArrowLeft size={17} aria-hidden="true" />
            </button>
            <h2 className="bsup-head__title">SkillNear Support</h2>
          </div>
        </header>
        <div className="bsup-empty">Loading support conversation…</div>
      </section>
    );
  }

  if (!booking && !thread) {
    return (
      <section className="bsup-wrap bsup-wrap--compact" aria-label="Support chat unavailable">
        <header className="bsup-head">
          <div className="bsup-head__left">
            <button type="button" className="bsup-back-btn" onClick={onBack} aria-label="Back">
              <ArrowLeft size={17} aria-hidden="true" />
            </button>
            <div>
              <h2 className="bsup-head__title">SkillNear Support</h2>
              <p className="bsup-head__sub">Unable to load this conversation</p>
            </div>
          </div>
        </header>
        <div className="bsup-empty">
          <Lock size={24} style={{ opacity: 0.55 }} aria-hidden="true" />
          <div>{error || 'This support conversation is unavailable.'}</div>
          <div className="bsup-empty__actions">
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={14} aria-hidden="true" />}
              onClick={() => loadThread()}
            >
              Retry
            </Button>
            {typeof onCreateTicket === 'function' && (
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={14} aria-hidden="true" />}
                onClick={onCreateTicket}
              >
                Create Support Ticket
              </Button>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="bsup-wrap" aria-label="Booking support chat">
      <header className="bsup-head">
        <div className="bsup-head__left">
          <button type="button" className="bsup-back-btn" onClick={onBack} aria-label="Back">
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
          <div style={{ minWidth: 0 }}>
            <h2 className="bsup-head__title">
              {thread?.subject || 'SkillNear Support'}
            </h2>
            <p className="bsup-head__sub">
              {thread?.ticketNumber
                ? `Ticket ${thread.ticketNumber} · Private support chat`
                : 'Private chat between you and our support team'}
            </p>
          </div>
        </div>
        {thread && (
          <span className={`bsup-status-pill${thread.status === 'resolved' ? ' is-resolved' : ''}`}>
            {thread.status === 'resolved' ? 'Resolved' : 'Open'}
          </span>
        )}
      </header>

      {booking ? (
        <div className="bsup-booking-ref">
          <div className="bsup-booking-ref__main">
            <span className="bsup-booking-ref__cat">{booking.categoryName}</span>
            {booking.serviceOrderId && (
              <span className="bsup-booking-ref__id">Booking ID: {booking.serviceOrderId}</span>
            )}
          </div>
          <BookingStatusText status={booking.status} />
        </div>
      ) : (
        <div className="bsup-booking-ref">
          <div className="bsup-booking-ref__main">
            <span className="bsup-booking-ref__cat">General Support Ticket</span>
            {thread?.issueLabel && (
              <span className="bsup-booking-ref__id">{thread.issueLabel}</span>
            )}
          </div>
        </div>
      )}

      <div className="bsup-issues" role="group" aria-label="Select issue">
        <p className="bsup-issues__label">
          {thread?.issueLabel ? `Issue: ${thread.issueLabel}` : 'What do you need help with?'}
        </p>
        <div className="bsup-issues__grid">
          {SUPPORT_ISSUE_OPTIONS.map((opt) => {
            const active = selectedIssue === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                aria-pressed={active}
                className={`bsup-issue-chip${active ? ' is-selected' : ''}`}
                onClick={() => setSelectedIssue(opt.code)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <p className="bsup-error" role="alert">
          {error}
        </p>
      )}

      <div className="bsup-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="bsup-empty">
            <MessageSquare size={22} style={{ opacity: 0.45 }} aria-hidden="true" />
            <div>Select an issue above and describe what happened. Our support team will reply here in real time.</div>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderRole === 'customer';
            return (
              <div
                key={msg._id}
                className={`bsup-msg ${isMine ? 'bsup-msg--customer' : 'bsup-msg--admin'}`}
              >
                <span className="bsup-msg__sender">
                  {isMine ? 'You' : 'SkillNear Support'}
                </span>
                <div className="bsup-msg__bubble">{msg.text}</div>
                {msg.createdAt && (
                  <span className="bsup-msg__time">{formatDateTime(msg.createdAt)}</span>
                )}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <form className="bsup-composer" onSubmit={handleSend}>
        <textarea
          className="bsup-composer__input"
          rows={1}
          maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
          placeholder={
            !thread && !selectedIssue
              ? 'Select an issue above, then type your message…'
              : 'Write your message to SkillNear Support…'
          }
          aria-label="Message to SkillNear Support"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleComposerKeyDown}
        />
        <button
          type="submit"
          className="bsup-composer__send"
          disabled={sending || !draft.trim() || (!thread && !selectedIssue)}
          aria-label="Send support message"
        >
          <Send size={15} aria-hidden="true" />
          <span>{sending ? 'Sending…' : 'Send'}</span>
        </button>
      </form>
    </section>
  );
};

export default BookingSupportChat;
