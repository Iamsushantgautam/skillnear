import React from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import useAuthStore from '../../store/useAuthStore';
import ChatLayout from '../../components/chat/ChatLayout';
import { CUSTOMER_ROUTES } from '../../utils/routes';

const Chat = () => {
  const { user } = useAuthStore();
  const { bookingId: paramBookingId } = useParams();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const bookingId = paramBookingId || params.get('booking') || params.get('roomId') || '';

  // No standalone messaging inbox — direct access only from an active accepted order.
  if (!bookingId) {
    return <Navigate to={CUSTOMER_ROUTES.BOOKINGS} replace />;
  }

  const chatRole =
    location.state?.role === 'provider' && user?.role === 'provider'
      ? 'provider'
      : 'customer';

  return <ChatLayout user={user} bookingId={bookingId} role={chatRole} />;
};

export default Chat;
