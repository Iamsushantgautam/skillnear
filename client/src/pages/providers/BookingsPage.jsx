import React from 'react';
import AccountPage from '../account/AccountPage';

/**
 * Canonical Service Booked orders page rendered inside the exact same
 * Account shell (persistent left rail on desktop, responsive back stack on mobile).
 */
const BookingsPage = () => <AccountPage initialSection="bookings" />;

export default BookingsPage;
