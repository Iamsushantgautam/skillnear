import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import http from 'http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import connectDB from './config/db.js';
import Booking from './models/Booking.js';
import User from './models/User.js';
import { ADMIN_MATCH_MONITOR_ROOM } from './services/matchMonitorService.js';
import { authenticateAccessToken } from './middleware/authMiddleware.js';
import { isSessionExpiredByInactivity } from './utils/generateToken.js';
import { resolveTrustProxy } from './utils/security.js';
import {
    authorizeSocketRoom,
    authenticateSocketHandshake,
} from './utils/socketAuth.js';
import {
    startOfferExpiryScheduler,
    stopOfferExpiryScheduler,
} from './services/offerExpiryService.js';
import {
    syncProjectAssets,
    resolveLocalAssetAlias,
    startProjectAssetsWatcher,
    hasLocalSrcAssetsDir,
    hasLocalPublicDir,
} from './utils/projectAssets.js';
import authRoutes from './routes/authRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import catalogRoutes from './routes/catalogRoutes.js';
import professionRoutes from './routes/professionRoutes.js';
import {
    getCatalogCategories,
    getCatalogCategoryById,
} from './controllers/catalogController.js';
import cartRoutes from './routes/cartRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import userRoutes from './routes/userRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import withdrawalRoutes from './routes/withdrawalRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import providerApplicationRoutes from './routes/providerApplicationRoutes.js';
import {
    publicProviderRouter,
    providerDashboardRouter,
    providerBookingRouter,
} from './routes/providerRoutes.js';
import { preventNoSqlInjection, handleMalformedJson } from './middleware/validationMiddleware.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();

// Connect explicitly to SkillNear-DB
connectDB();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', resolveTrustProxy(process.env.TRUST_PROXY));
const server = http.createServer(app);

// Defensive baseline security headers
app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (process.env.NODE_ENV === 'production' && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
        res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
});

const allowedOrigins = [
    'http://localhost:5000',
    'http://localhost:5173',
    'https://extrospective-hemihedrally-cathryn.ngrok-free.dev',
    'https://skillnear.sushant.online',
    process.env.FRONTEND_URL,
    process.env.ADMIN_FRONTEND_URL,
].filter(Boolean);

const isDevNgrokOrigin = (origin) =>
    process.env.NODE_ENV !== 'production' &&
    typeof origin === 'string' &&
    /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.(dev|app|io)$/i.test(origin);

const corsOptions = {
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || isDevNgrokOrigin(origin)) {
            callback(null, true);
        } else {
            callback(new Error(`CORS: Origin '${origin}' is not allowed`));
        }
    },
    credentials: true,
};

// Socket.IO handles real-time booking updates & notifications (chat lives in Stream Chat)
const io = new Server(server, {
    cors: {
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.includes(origin) || isDevNgrokOrigin(origin)) {
                callback(null, true);
            } else {
                callback(null, false);
            }
        },
        credentials: true,
    },
});

app.use(cors(corsOptions));
app.use(
    express.json({
        limit: '2mb',
        verify: (req, _res, buf) => {
            if (
                req.originalUrl &&
                (req.originalUrl.startsWith('/api/billing/webhooks/') ||
                    req.originalUrl.startsWith('/api/chat/webhooks/'))
            ) {
                req.rawBody = buf.toString('utf8');
            }
        },
    })
);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(handleMalformedJson);
app.use(preventNoSqlInjection);

app.use((req, res, next) => {
    req.io = io;
    next();
});

const activeUserSockets = new Map(); // userId -> Set<socketId>

const verifySocketToken = async (rawToken) => {
    if (!rawToken || !process.env.JWT_SECRET) return null;
    const result = await authenticateAccessToken(rawToken);
    if (!result.ok) return null;
    return {
        userId: String(result.user._id),
        sessionId: String(result.sessionId),
        role: String(result.role || 'customer'),
    };
};

// Track presence strictly server-side; NEVER broadcast user IDs globally.
const addSocketPresence = (userId, socketId) => {
    if (!userId || !socketId) return;
    const set = activeUserSockets.get(userId) || new Set();
    set.add(socketId);
    activeUserSockets.set(userId, set);
    io.to(ADMIN_MATCH_MONITOR_ROOM).emit('presenceSummary', {
        onlineUserCount: activeUserSockets.size,
    });
};

const removeSocketPresence = (userId, socketId) => {
    if (!userId || !socketId) return;
    const set = activeUserSockets.get(userId);
    if (!set) return;
    set.delete(socketId);
    if (set.size === 0) {
        activeUserSockets.delete(userId);
    }
    io.to(ADMIN_MATCH_MONITOR_ROOM).emit('presenceSummary', {
        onlineUserCount: activeUserSockets.size,
    });
};

io.use(async (socket, next) => {
    const result = await authenticateSocketHandshake(socket, authenticateAccessToken);
    if (!result.ok) {
        return next(new Error(result.code || 'AUTH_TOKEN_INVALID'));
    }
    socket.data.verifiedUserId = String(result.user._id);
    socket.data.verifiedSessionId = String(result.sessionId);
    socket.data.verifiedRole = String(result.role || 'customer');
    return next();
});

io.on('connection', (socket) => {
    // Auto-join strictly verified user's private room & session-scoped revocation room
    if (socket.data.verifiedUserId && socket.data.verifiedSessionId) {
        socket.join(socket.data.verifiedUserId);
        socket.join(`session:${socket.data.verifiedSessionId}`);
        addSocketPresence(socket.data.verifiedUserId, socket.id);
    } else {
        socket.disconnect(true);
        return;
    }

    // Never trust a client-supplied userId: only allow joining the JWT + session-verified rooms
    socket.on('setup', async (payload, ack) => {
        const tokenToCheck = payload && typeof payload === 'object' ? payload.token : '';
        if (tokenToCheck) {
            const verified = await verifySocketToken(tokenToCheck);
            if (!verified) {
                ack?.({ ok: false, code: 'AUTH_SESSION_REVOKED', message: 'Invalid or revoked auth token.' });
                socket.disconnect(true);
                return;
            }
            if (socket.data.verifiedUserId && socket.data.verifiedUserId !== verified.userId) {
                socket.leave(socket.data.verifiedUserId);
                removeSocketPresence(socket.data.verifiedUserId, socket.id);
            }
            if (socket.data.verifiedSessionId && socket.data.verifiedSessionId !== verified.sessionId) {
                socket.leave(`session:${socket.data.verifiedSessionId}`);
            }
            socket.data.verifiedUserId = verified.userId;
            socket.data.verifiedSessionId = verified.sessionId;
            socket.data.verifiedRole = verified.role;
        }
        if (!socket.data.verifiedUserId || !socket.data.verifiedSessionId) {
            ack?.({ ok: false, message: 'Authentication required to join user room.' });
            socket.disconnect(true);
            return;
        }
        socket.join(socket.data.verifiedUserId);
        socket.join(`session:${socket.data.verifiedSessionId}`);
        addSocketPresence(socket.data.verifiedUserId, socket.id);
        ack?.({ ok: true, userId: socket.data.verifiedUserId });
    });

    socket.on('joinRoom', async (roomId, ack) => {
        try {
            const allowed = await authorizeSocketRoom({
                roomId,
                verifiedUserId: socket.data.verifiedUserId,
                verifiedSessionId: socket.data.verifiedSessionId,
                BookingModel: Booking,
                UserModel: User,
            });
            if (!allowed) {
                ack?.({ ok: false, code: 'ROOM_FORBIDDEN', message: 'Not authorized to join this room.' });
                return;
            }
            socket.join(String(roomId).trim());
            ack?.({ ok: true });
        } catch {
            ack?.({ ok: false, code: 'ROOM_FORBIDDEN', message: 'Unable to verify room access.' });
        }
    });

    socket.on('admin:subscribeMatchMonitor', async (payload = {}, ack) => {
        try {
            const rawToken = typeof payload === 'string' ? payload : payload?.token;
            let userId = socket.data.verifiedUserId;
            let currentRole = null;
            if (rawToken) {
                const verified = await verifySocketToken(rawToken);
                if (!verified) {
                    ack?.({ ok: false, message: 'Admin authorization required.' });
                    socket.disconnect(true);
                    return;
                }
                userId = verified.userId;
                currentRole = verified.role;
            } else if (userId && socket.data.verifiedSessionId) {
                // Re-read current role & session active status from DB instead of trusting stale socket.data.verifiedRole
                const user = await User.findById(userId)
                    .select('role isBanned isActive loginSessions')
                    .lean();
                const sessionActive =
                    user &&
                    !user.isBanned &&
                    user.isActive !== false &&
                    Array.isArray(user.loginSessions) &&
                    user.loginSessions.some(
                        (s) =>
                            s &&
                            s.sessionId === socket.data.verifiedSessionId &&
                            !s.revokedAt &&
                            !isSessionExpiredByInactivity(s, Date.now())
                    );
                if (!sessionActive) {
                    ack?.({ ok: false, code: 'AUTH_SESSION_REVOKED', message: 'Session is no longer active.' });
                    socket.disconnect(true);
                    return;
                }
                currentRole = user.role;
            }
            if (currentRole !== 'admin') {
                ack?.({ ok: false, message: 'Admin authorization required.' });
                return;
            }
            socket.data.verifiedRole = 'admin';
            socket.join(ADMIN_MATCH_MONITOR_ROOM);
            ack?.({ ok: true, room: ADMIN_MATCH_MONITOR_ROOM });
        } catch {
            ack?.({ ok: false, message: 'Invalid or expired token.' });
        }
    });

    socket.on('admin:unsubscribeMatchMonitor', () => {
        socket.leave(ADMIN_MATCH_MONITOR_ROOM);
    });

    socket.on('disconnect_user', () => {
        if (socket.data.verifiedUserId) {
            socket.leave(socket.data.verifiedUserId);
            removeSocketPresence(socket.data.verifiedUserId, socket.id);
        }
        if (socket.data.verifiedSessionId) {
            socket.leave(`session:${socket.data.verifiedSessionId}`);
        }
    });

    socket.on('disconnect', () => {
        if (socket.data.verifiedUserId) {
            removeSocketPresence(socket.data.verifiedUserId, socket.id);
        }
    });
});

// API routes
app.use('/api', (_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
});

app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/professions', professionRoutes);
// Direct prompt API contract aliases
app.get('/api/categories', getCatalogCategories);
app.get('/api/categories/:slug/services', getCatalogCategoryById);
app.get('/api/categories/:categoryId', getCatalogCategoryById);
app.use('/api/cart', cartRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/providers', publicProviderRouter);
app.use('/api/provider', providerDashboardRouter);
app.use('/api/provider-bookings', providerBookingRouter);
app.use('/api/provider-applications', providerApplicationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/withdrawals', withdrawalRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/payments', paymentRoutes);

app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'ok',
        database: process.env.MONGODB_DB_NAME || 'SkillNear-DB',
        message: 'SkillNear API and Admin Console are running',
    });
});

app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API route not found' });
});

// Read-only image-only static mount for allowlisted customer public assets (supports Admin previews in dev/monorepo)
const clientPublicPath = path.resolve(__dirname, '..', 'client', 'public');
const ALLOWED_PREVIEW_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.avif']);
const serveAllowlistedImagesOnly = (subDir) => (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const ext = path.extname(req.path || '').toLowerCase();
    if (!ALLOWED_PREVIEW_EXTS.has(ext)) return res.status(403).end();
    express.static(path.join(clientPublicPath, subDir), { dotfiles: 'ignore', index: false })(req, res, next);
};
app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const target = resolveLocalAssetAlias(req.path);
    return target ? res.redirect(302, target) : next();
});
if (fs.existsSync(clientPublicPath)) {
    for (const subDir of ['images', 'icons', 'project-assets']) {
        const fullSub = path.join(clientPublicPath, subDir);
        if (fs.existsSync(fullSub)) {
            app.use(`/${subDir}`, serveAllowlistedImagesOnly(subDir));
        }
    }
    const aboutStoryPath = path.join(clientPublicPath, 'about-story.png');
    if (fs.existsSync(aboutStoryPath)) {
        app.get('/about-story.png', (_req, res) => res.sendFile(aboutStoryPath));
    }
}

// Unified Admin Dashboard served from backend/dist
const adminDistPath = path.join(__dirname, 'dist');
if (fs.existsSync(adminDistPath)) {
    app.use(express.static(adminDistPath));
    app.use((req, res, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/socket.io')) {
            return res.sendFile(path.join(adminDistPath, 'index.html'));
        }
        next();
    });
} else {
    console.warn('Admin UI build not found at backend/dist. Run "npm run build" inside backend/.');
}

// Centralized error handler (never leaks stack traces in production)
app.use((err, req, res, _next) => {
    const statusCode = res.statusCode === 200 ? 500 : res.statusCode;
    console.error('Unhandled API error:', err.message);
    res.status(statusCode).json({
        message: process.env.NODE_ENV === 'production' ? 'Server error' : err.message,
        ...(process.env.NODE_ENV === 'production' ? {} : { stack: err.stack }),
    });
});

const PORT = process.env.PORT || 5000;

let assetsWatcher = null;
server.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
    startOfferExpiryScheduler(io);
    if (hasLocalSrcAssetsDir() || hasLocalPublicDir()) {
        try {
            const initial = syncProjectAssets();
            if (initial.reconciledMoves.length > 0 || initial.missingCount > 0 || initial.ambiguousCount > 0) {
                console.log(
                    `[projectAssets] Startup sync: ${initial.registryCount} tracked (moves: ${initial.reconciledMoves.length}, missing: ${initial.missingCount}, ambiguous: ${initial.ambiguousCount})`
                );
            }
            assetsWatcher = startProjectAssetsWatcher({
                debounceMs: 200,
                onSync(result) {
                    io.to(ADMIN_MATCH_MONITOR_ROOM).emit('projectAssetsUpdated', {
                        generatedAt: result.generatedAt,
                        moves: result.reconciledMoves.length,
                        replaced: result.replacedInPlace.length,
                        missingCount: result.missingCount,
                        ambiguousCount: result.ambiguousCount,
                    });
                },
            });
        } catch (err) {
            console.warn('[projectAssets] Startup sync/watch warning:', err?.message || err);
        }
    }
});

const shutdownGracefully = () => {
    assetsWatcher?.close();
    assetsWatcher = null;
    stopOfferExpiryScheduler();
    server.close(() => process.exit(0));
};
process.on('SIGTERM', shutdownGracefully);
process.on('SIGINT', shutdownGracefully);
