import { isValidObjectId } from './security.js';

/**
 * Strict Socket.IO room authorization helper.
 * Allows ONLY:
 *   - the authenticated user's own private room (`verifiedUserId`)
 *   - `booking:<objectId>` where DB confirms the caller is booking customer, assigned provider, or active admin
 * Denies `admin:*`, `session:*`, other users' rooms, and arbitrary room names.
 */
export const authorizeSocketRoom = async ({
    roomId,
    verifiedUserId,
    verifiedSessionId,
    BookingModel,
    UserModel,
} = {}) => {
    const cleanRoom = String(roomId || '').trim();
    if (!cleanRoom || !verifiedUserId || !verifiedSessionId) return false;
    if (cleanRoom.startsWith('admin:') || cleanRoom.startsWith('session:')) return false;

    if (cleanRoom === String(verifiedUserId)) return true;

    const bookingMatch = /^booking:([a-f0-9]{24})$/i.exec(cleanRoom);
    if (bookingMatch && BookingModel && UserModel) {
        const bookingId = bookingMatch[1];
        if (!isValidObjectId(bookingId)) return false;
        const [booking, user] = await Promise.all([
            BookingModel.findById(bookingId).select('user provider').lean(),
            UserModel.findById(verifiedUserId).select('role isBanned isActive').lean(),
        ]);
        if (!booking || !user || user.isBanned || user.isActive === false) return false;
        if (user.role === 'admin') return true;
        return (
            String(booking.user || '') === String(verifiedUserId) ||
            String(booking.provider || '') === String(verifiedUserId)
        );
    }

    return false;
};

/**
 * Handshake gate helper: rejects unauthenticated socket connections before calling the validator.
 */
export const authenticateSocketHandshake = async (socket, authenticateAccessTokenFn) => {
    const rawToken =
        socket?.handshake?.auth?.token ||
        socket?.handshake?.headers?.authorization ||
        '';
    if (!rawToken) {
        return { ok: false, code: 'AUTH_TOKEN_MISSING' };
    }
    return authenticateAccessTokenFn(rawToken);
};
