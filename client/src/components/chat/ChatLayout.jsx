import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Send,
  Paperclip,
  Check,
  CheckCheck,
  Lock,
  RefreshCw,
  FileText,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { connectStreamUser } from '../../services/streamChatClient';
import useChatUnreadStore from '../../store/useChatUnreadStore';
import { formatDateTime } from '../../utils/bookingTime';
import { formatBookingStatusLabel } from '../../utils/bookingStatus';
import { getUserAvatarSrc, createInitialsAvatar } from '../../utils/userProfile';
import { LoadingBoundary, SkeletonBlock } from '../ui/Skeleton';
import Button from '../ui/Button';
import '../../styles/ChatLayout.css';

const MAX_MESSAGE_LEN = 2000;
const NEAR_BOTTOM_PX = 120;

const isSafeUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Dedicated full-screen 1-to-1 booking chat layout for mobile and desktop.
 * Uses Stream Chat SDK as the authoritative source for history, typing, read receipts,
 * attachments, and unread counts. Renders ZERO website header/footer/sidebar/bottom-nav chrome.
 */
const ChatLayout = ({ user, bookingId = '', role = 'customer' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const setActiveOpenBookingId = useChatUnreadStore((s) => s.setActiveOpenBookingId);

  const [bookingMeta, setBookingMeta] = useState(null);
  const [otherParty, setOtherParty] = useState(null);
  const [messages, setMessages] = useState([]);
  const [otherLastReadMs, setOtherLastReadMs] = useState(0);
  const [isOtherTyping, setIsOtherTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [closedReason, setClosedReason] = useState('');
  const [error, setError] = useState('');
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(null);

  const channelRef = useRef(null);
  const scrollRef = useRef(null);
  const nearBottomRef = useRef(true);
  const fileInputRef = useRef(null);
  const typingTimerRef = useRef(null);

  const currentUserId = user?._id ? String(user._id) : '';
  const backTarget =
    location.state?.from ||
    (role === 'provider'
      ? bookingId
        ? `/jobs/${bookingId}`
        : '/jobs'
      : bookingId
      ? `/finding/${bookingId}`
      : '/bookings');

  // Keep fixed-bottom composer visible above mobile virtual keyboard without page scroll
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return undefined;
    const onResize = () => {
      setViewportHeight(vv.height);
      if (nearBottomRef.current && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    };
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onResize);
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    };
  }, []);

  // Mark this conversation active so unread store suppresses duplicate bubbles
  useEffect(() => {
    if (!bookingId) return undefined;
    setActiveOpenBookingId(bookingId);
    return () => setActiveOpenBookingId('');
  }, [bookingId, setActiveOpenBookingId]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    nearBottomRef.current = true;
    setShowJumpToBottom(false);
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance <= NEAR_BOTTOM_PX;
    nearBottomRef.current = near;
    if (near && showJumpToBottom) {
      setShowJumpToBottom(false);
    }
  };

  const syncOtherReadTimestamp = useCallback(
    (ch) => {
      const readMap = ch?.state?.read || {};
      let latest = 0;
      for (const [uid, entry] of Object.entries(readMap)) {
        if (String(uid) === currentUserId) continue;
        const ms = entry?.last_read ? new Date(entry.last_read).getTime() : 0;
        if (Number.isFinite(ms) && ms > latest) latest = ms;
      }
      if (latest > 0) setOtherLastReadMs(latest);
    },
    [currentUserId]
  );

  const loadAndWatchChannel = useCallback(async () => {
    if (!bookingId || !currentUserId) return;
    setLoading(true);
    setError('');
    setClosedReason('');

    try {
      // 1. Strict server-side authorization & deterministic channel lookup
      const { data } = await api.get(`/api/chat/bookings/${bookingId}`);
      setBookingMeta(data.booking || null);
      setOtherParty(data.booking?.otherParty || null);

      // 2. Connect authenticated user via short-lived server token
      const client = await connectStreamUser(user);
      const channel = client.channel(data.channelType || 'booking', data.channelId);
      channelRef.current = channel;

      // 3. Watch channel directly from Stream (authoritative history & unread reset)
      await channel.watch({ presence: false });
      await channel.markRead().catch(() => {});

      setMessages([...(channel.state?.messages || [])]);
      syncOtherReadTimestamp(channel);

      const onMessageNew = (event) => {
        if (!event?.message) return;
        const incoming = event.message;
        setMessages((prev) =>
          prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
        );
        const fromOther = String(incoming.user?.id || '') !== currentUserId;
        if (fromOther && nearBottomRef.current) {
          channel.markRead().catch(() => {});
          window.requestAnimationFrame(() => scrollToBottom(true));
        } else if (fromOther) {
          setShowJumpToBottom(true);
        } else {
          window.requestAnimationFrame(() => scrollToBottom(true));
        }
      };

      const onMessageUpdated = (event) => {
        if (!event?.message) return;
        setMessages((prev) =>
          prev.map((m) => (m.id === event.message.id ? event.message : m))
        );
      };

      const onMessageRead = () => {
        syncOtherReadTimestamp(channel);
      };

      const onTypingStart = (event) => {
        if (String(event?.user?.id || '') !== currentUserId) {
          setIsOtherTyping(true);
        }
      };

      const onTypingStop = (event) => {
        if (String(event?.user?.id || '') !== currentUserId) {
          setIsOtherTyping(false);
        }
      };

      channel.on('message.new', onMessageNew);
      channel.on('message.updated', onMessageUpdated);
      channel.on('message.read', onMessageRead);
      channel.on('typing.start', onTypingStart);
      channel.on('typing.stop', onTypingStop);

      window.requestAnimationFrame(() => scrollToBottom(false));

      return () => {
        channel.off('message.new', onMessageNew);
        channel.off('message.updated', onMessageUpdated);
        channel.off('message.read', onMessageRead);
        channel.off('typing.start', onTypingStart);
        channel.off('typing.stop', onTypingStop);
      };
    } catch (err) {
      const code = err?.response?.data?.code;
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Unable to open this booking conversation.';
      if (
        code === 'CHAT_HIDDEN_AFTER_SERVICE_END' ||
        code === 'CHAT_LOCKED_PENDING_BOOKING' ||
        code === 'CHAT_FORBIDDEN'
      ) {
        setClosedReason(msg);
      } else {
        setError(msg);
      }
      return undefined;
    } finally {
      setLoading(false);
    }
  }, [bookingId, currentUserId, user, scrollToBottom, syncOtherReadTimestamp]);

  useEffect(() => {
    let cleanup;
    let active = true;
    loadAndWatchChannel().then((fn) => {
      if (!active && typeof fn === 'function') {
        fn();
      } else {
        cleanup = fn;
      }
    });
    return () => {
      active = false;
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (typeof cleanup === 'function') cleanup();
      channelRef.current = null;
    };
  }, [loadAndWatchChannel]);

  const handleSendText = async (textToSend, retryTempId = '') => {
    const clean = String(textToSend || '').trim().slice(0, MAX_MESSAGE_LEN);
    const channel = channelRef.current;
    if (!clean || !channel || sending) return;

    const tempId = retryTempId || `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!retryTempId) {
      setDraft('');
      setMessages((prev) => [
        ...prev,
        {
          id: tempId,
          text: clean,
          user: { id: currentUserId, name: user?.name || 'You' },
          created_at: new Date().toISOString(),
          status: 'sending',
        },
      ]);
      window.requestAnimationFrame(() => scrollToBottom(true));
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, status: 'sending' } : m))
      );
    }

    setSending(true);
    try {
      await channel.stopTyping().catch(() => {});
      const resp = await channel.sendMessage({ text: clean });
      const serverMsg = resp?.message;
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempId);
        if (!serverMsg) return filtered;
        return filtered.some((m) => m.id === serverMsg.id)
          ? filtered
          : [...filtered, serverMsg];
      });
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, status: 'failed' } : m))
      );
      toast.error(err?.message || 'Message failed to send. Tap retry.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e?.preventDefault?.();
    if (!draft.trim()) return;
    handleSendText(draft);
  };

  const handleDraftChange = (e) => {
    const next = e.target.value.slice(0, MAX_MESSAGE_LEN);
    setDraft(next);
    const ch = channelRef.current;
    if (ch) {
      ch.keystroke().catch(() => {});
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        ch.stopTyping().catch(() => {});
      }, 2200);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const ch = channelRef.current;
    if (!file || !ch || uploading) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Attachment must be 10 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const isImg = file.type.startsWith('image/');
      const uploadRes = isImg ? await ch.sendImage(file) : await ch.sendFile(file);
      if (!uploadRes?.file) throw new Error('Upload failed.');
      await ch.sendMessage({
        text: '',
        attachments: [
          isImg
            ? { type: 'image', image_url: uploadRes.file, fallback: file.name }
            : {
                type: 'file',
                asset_url: uploadRes.file,
                title: file.name,
                mime_type: file.type,
              },
        ],
      });
      window.requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      toast.error(err?.message || 'Could not upload attachment.');
    } finally {
      setUploading(false);
    }
  };

  const otherName = otherParty?.name || (role === 'provider' ? 'Customer' : 'Provider');
  const statusLabel = bookingMeta?.status ? formatBookingStatusLabel(bookingMeta.status) : '';

  return (
    <div
      className="chat-shell"
      style={viewportHeight ? { height: `${viewportHeight}px` } : undefined}
    >
      <div className="chat-frame">
        {/* Compact dedicated header — zero site chrome */}
        <header className="chat-header">
          <button
            type="button"
            className="chat-back-btn"
            aria-label="Back"
            onClick={() => navigate(backTarget)}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>

          <img
            src={getUserAvatarSrc(otherParty)}
            alt=""
            width={38}
            height={38}
            className="chat-header__avatar"
            onError={(e) => {
              e.currentTarget.src = createInitialsAvatar(otherName);
            }}
          />

          <div className="chat-header__info">
            <h1 className="chat-header__name">{otherName}</h1>
            <div className="chat-header__meta">
              {statusLabel && <span>{statusLabel}</span>}
              {statusLabel && bookingMeta?.reference && <span aria-hidden="true">·</span>}
              {bookingMeta?.reference && <span>{bookingMeta.reference}</span>}
            </div>
          </div>
        </header>

        {/* Scrollable message list */}
        <main
          ref={scrollRef}
          className="chat-messages"
          onScroll={handleScroll}
          aria-label="Booking messages"
        >
          {loading ? (
            <LoadingBoundary loading label="Loading messages" className="chat-state-center">
              <SkeletonBlock loading width="70%" height={42} radius={12} />
              <SkeletonBlock loading width="55%" height={42} radius={12} />
            </LoadingBoundary>
          ) : closedReason ? (
            <div className="chat-state-center" role="status">
              <Lock size={28} color="#6b7280" aria-hidden="true" />
              <h2 className="chat-state-title">Chat unavailable</h2>
              <p className="chat-state-desc">{closedReason}</p>
              <Button variant="primary" size="sm" onClick={() => navigate(backTarget)}>
                Go back
              </Button>
            </div>
          ) : error ? (
            <div className="chat-state-center" role="alert">
              <AlertCircle size={28} color="#6b7280" aria-hidden="true" />
              <h2 className="chat-state-title">Unable to connect</h2>
              <p className="chat-state-desc">{error}</p>
              <Button
                variant="primary"
                size="sm"
                icon={<RefreshCw size={14} aria-hidden="true" />}
                onClick={() => loadAndWatchChannel()}
              >
                Retry
              </Button>
            </div>
          ) : (
            <>
              {messages.length === 0 && (
                <div className="chat-empty">
                  Private booking conversation with {otherName}. Say hello to coordinate your service.
                </div>
              )}

              {messages.map((msg) => {
                const isMine = String(msg.user?.id || '') === currentUserId;
                const isFailed = msg.status === 'failed';
                const createdMs = msg.created_at ? new Date(msg.created_at).getTime() : 0;
                const isReadByOther = isMine && !isFailed && otherLastReadMs > 0 && createdMs <= otherLastReadMs;
                const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];

                return (
                  <div
                    key={msg.id}
                    className={`chat-row ${isMine ? 'chat-row--sent' : 'chat-row--recv'}`}
                  >
                    <div
                      className={`chat-bubble ${isMine ? 'chat-bubble--sent' : 'chat-bubble--recv'}${
                        isFailed ? ' chat-bubble--failed' : ''
                      }`}
                    >
                      {attachments.map((att, idx) => {
                        if (att.type === 'image' && isSafeUrl(att.image_url)) {
                          return (
                            <a key={idx} href={att.image_url} target="_blank" rel="noreferrer">
                              <img
                                src={att.image_url}
                                alt={att.fallback || 'Shared image'}
                                className="chat-attachment-img"
                              />
                            </a>
                          );
                        }
                        const href = att.asset_url || att.og_scrape_url || '';
                        if (isSafeUrl(href)) {
                          return (
                            <a
                              key={idx}
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="chat-attachment-file"
                            >
                              <FileText size={15} aria-hidden="true" />
                              <span>{att.title || att.fallback || 'Attachment'}</span>
                            </a>
                          );
                        }
                        return null;
                      })}
                      {msg.text && <span>{msg.text}</span>}
                    </div>

                    <div className="chat-meta">
                      <span>{msg.created_at ? formatDateTime(msg.created_at, '') : ''}</span>
                      {isMine && !isFailed && msg.status !== 'sending' && (
                        isReadByOther ? (
                          <CheckCheck size={13} color="#0f0f0f" aria-label="Read" />
                        ) : (
                          <Check size={13} color="#6b7280" aria-label="Sent" />
                        )
                      )}
                      {msg.status === 'sending' && <span>Sending…</span>}
                      {isFailed && (
                        <button
                          type="button"
                          className="chat-retry-btn"
                          onClick={() => handleSendText(msg.text, msg.id)}
                        >
                          <RefreshCw size={11} aria-hidden="true" />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {isOtherTyping && (
                <div className="chat-typing" role="status" aria-live="polite">
                  {otherName} is typing…
                </div>
              )}

              {showJumpToBottom && (
                <button
                  type="button"
                  className="chat-jump-btn"
                  onClick={() => scrollToBottom(true)}
                >
                  New messages ↓
                </button>
              )}
            </>
          )}
        </main>

        {/* Fixed-bottom composer */}
        {!closedReason && !error && (
          <form className="chat-composer" onSubmit={handleSubmit}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="chat-attach-btn"
              disabled={loading || uploading}
              aria-label="Attach image or PDF"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={18} aria-hidden="true" />
            </button>

            <textarea
              rows={1}
              className="chat-input"
              placeholder="Write a message…"
              aria-label="Message"
              maxLength={MAX_MESSAGE_LEN}
              value={draft}
              onChange={handleDraftChange}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />

            <button
              type="submit"
              className="chat-send-btn"
              disabled={!draft.trim() || sending || loading}
              aria-label="Send message"
            >
              <Send size={18} aria-hidden="true" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default ChatLayout;
