import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader, MessageSquare, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../utils/api';
import { acquireSocket, releaseSocket } from '../utils/socket';
import useAuthStore from '../store/useAuthStore';
import { formatDateTime } from '../utils/bookingTime';

const ChatList = ({ limit, onSelect, activeRoomId }) => {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchRooms = useCallback(async () => {
    if (!user?.token) return;
    try {
      const { data } = await api.get('/api/messages/rooms');
      setRooms(limit ? data.slice(0, limit) : data);
    } catch {
      /* keep existing room list on transient fetch error */
    } finally {
      setLoading(false);
    }
  }, [user?.token, limit]);

  useEffect(() => {
    fetchRooms();

    if (!user?._id) return undefined;
    const socket = acquireSocket(user._id);
    if (!socket) return undefined;

    socket.on('receiveMessage', fetchRooms);
    socket.on('roomDeleted', fetchRooms);

    return () => {
      socket.off('receiveMessage', fetchRooms);
      socket.off('roomDeleted', fetchRooms);
      releaseSocket();
    };
  }, [user?._id, fetchRooms]);

  if (loading) {
    return (
      <div style={{ padding: '40px', textAlign: 'center' }}>
        <Loader className="spin" style={{ color: 'var(--primary)' }} />
      </div>
    );
  }

  if (rooms.length === 0) {
    return (
      <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
        <MessageSquare size={36} style={{ opacity: 0.25, margin: '0 auto 12px' }} />
        <p>No messages yet.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {rooms.map((room) => {
        const isActive = activeRoomId === room.roomId;
        const avatarFallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(
          room.otherUser?.name || 'U'
        )}&background=e0f2fe&color=0369a1`;

        return (
          <div
            key={room.roomId}
            role="button"
            tabIndex={0}
            onClick={() => (onSelect ? onSelect(room) : navigate(`/chat?roomId=${room.roomId}`))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (onSelect) onSelect(room);
                else navigate(`/chat?roomId=${room.roomId}`);
              }
            }}
            style={{
              backgroundColor: isActive ? 'var(--surface-muted)' : 'transparent',
              padding: '12px',
              borderRadius: '10px',
              cursor: 'pointer',
              transition: 'background-color 150ms ease',
            }}
          >
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <img
                src={room.otherUser?.avatar?.startsWith('http') ? room.otherUser.avatar : avatarFallback}
                alt={room.otherUser?.name || 'User'}
                width="44"
                height="44"
                style={{ width: '44px', height: '44px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                onError={(e) => {
                  e.currentTarget.src = avatarFallback;
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', marginBottom: '2px' }}>
                  <h3 style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--text-main)', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {room.otherUser?.name}
                  </h3>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                    {room.updatedAt ? formatDateTime(room.updatedAt, '') : ''}
                  </span>
                </div>
                <p style={{ fontSize: '0.8rem', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: isActive ? 'var(--primary)' : 'var(--text-muted)', fontWeight: isActive ? 500 : 400 }}>
                  {room.lastMessage}
                </p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginRight: '8px' }}>
                    {room.type}: {room.title}
                  </span>
                  <button
                    type="button"
                    aria-label={`Delete conversation with ${room.otherUser?.name || 'user'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      api.delete(`/api/messages/${room.roomId}`)
                        .then(() => {
                          toast.success('Chat deleted');
                          fetchRooms();
                        })
                        .catch(() => {
                          toast.error('Failed to delete chat');
                        });
                    }}
                    style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: '4px' }}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default ChatList;
