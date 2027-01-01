import BookingMatchTrace from '../models/BookingMatchTrace.js';
import { isValidObjectId } from '../utils/security.js';
import {
    serializeTraceForAdmin,
    registerAdminSseClient,
    reconcileExpiredTraces,
    finalizeTraceClosed,
} from '../services/matchMonitorService.js';
import {
    getSearchTimeoutConfig,
    updateSearchTimeoutConfig,
    SEARCH_CONFIG_LIMITS,
} from '../services/searchTimeoutService.js';

// @desc    List live & recent booking match traces (Admin only)
// @route   GET /api/admin/matching-monitor
// @access  Private/Admin
export const listMatchTraces = async (req, res) => {
    try {
        await reconcileExpiredTraces(req.io);

        const rawStatus = String(req.query.status || '').trim().toUpperCase();
        const allowedStatuses = new Set([
            'SEARCHING',
            'ACCEPTED',
            'NO_PROVIDER_AVAILABLE',
            'CANCELLED',
            'EXPIRED',
        ]);
        const filter = allowedStatuses.has(rawStatus) ? { matchStatus: rawStatus } : {};
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

        const [traces, countsAgg] = await Promise.all([
            BookingMatchTrace.find(filter).sort({ startedAt: -1 }).limit(limit).lean(),
            BookingMatchTrace.aggregate([
                { $group: { _id: '$matchStatus', count: { $sum: 1 } } },
            ]),
        ]);

        const counts = {
            ALL: 0,
            SEARCHING: 0,
            ACCEPTED: 0,
            NO_PROVIDER_AVAILABLE: 0,
            CANCELLED: 0,
            EXPIRED: 0,
        };
        for (const row of countsAgg) {
            if (row._id && Object.prototype.hasOwnProperty.call(counts, row._id)) {
                counts[row._id] = row.count;
            }
            counts.ALL += row.count;
        }

        res.json({
            traces: traces.map((t) => serializeTraceForAdmin(t, { includeDiagnostics: false })),
            counts,
            serverTime: new Date().toISOString(),
        });
    } catch (error) {
        console.error('listMatchTraces error:', error.message);
        res.status(500).json({ message: 'Failed to load matching monitor traces.' });
    }
};

// @desc    Get single booking match trace (Admin only; ?includeDiagnostics=true reveals excluded candidates/audit)
// @route   GET /api/admin/matching-monitor/:bookingId
// @access  Private/Admin
export const getMatchTraceByBookingId = async (req, res) => {
    try {
        const bookingId = String(req.params.bookingId || '').trim();
        if (!isValidObjectId(bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        await reconcileExpiredTraces(req.io);

        const trace = await BookingMatchTrace.findOne({ bookingId }).lean();
        if (!trace) {
            return res.status(404).json({ message: 'Matching trace not found for this booking.' });
        }

        const includeDiagnostics =
            String(req.query.includeDiagnostics || '').toLowerCase() === 'true';

        res.json({
            trace: serializeTraceForAdmin(trace, { includeDiagnostics }),
            serverTime: new Date().toISOString(),
        });
    } catch (error) {
        console.error('getMatchTraceByBookingId error:', error.message);
        res.status(500).json({ message: 'Failed to load matching trace.' });
    }
};

// @desc    Explicitly expire a SEARCHING trace whose server expiry window has passed (Admin only)
// @route   POST /api/admin/matching-monitor/:bookingId/expire
// @access  Private/Admin
export const expireMatchTrace = async (req, res) => {
    try {
        const bookingId = String(req.params.bookingId || '').trim();
        if (!isValidObjectId(bookingId)) {
            return res.status(400).json({ message: 'Invalid booking ID.' });
        }
        const trace = await BookingMatchTrace.findOne({ bookingId }).lean();
        if (!trace) {
            return res.status(404).json({ message: 'Matching trace not found.' });
        }
        if (trace.matchStatus !== 'SEARCHING') {
            return res.status(409).json({
                message: `Cannot expire trace in ${trace.matchStatus} state.`,
            });
        }
        const expiresMs = trace.expiresAt ? new Date(trace.expiresAt).getTime() : 0;
        if (!expiresMs || Date.now() < expiresMs) {
            return res.status(409).json({
                message: 'Search window has not elapsed yet.',
            });
        }

        const updated = await finalizeTraceClosed({
            bookingId,
            status: 'EXPIRED',
            note: 'Expired after search window elapsed',
            io: req.io,
        });
        res.json({
            trace: serializeTraceForAdmin(updated, { includeDiagnostics: false }),
        });
    } catch (error) {
        console.error('expireMatchTrace error:', error.message);
        res.status(500).json({ message: 'Could not expire matching trace.' });
    }
};

// @desc    Get global nearby provider search timeout settings (Admin only)
// @route   GET /api/admin/matching-monitor/config
// @access  Private/Admin
export const getSearchConfig = async (_req, res) => {
    try {
        const config = await getSearchTimeoutConfig({ forceFresh: true });
        res.json({ config, limits: SEARCH_CONFIG_LIMITS });
    } catch (error) {
        console.error('getSearchConfig error:', error.message);
        res.status(500).json({ message: 'Failed to load search timeout configuration.' });
    }
};

// @desc    Update global nearby provider search timeout settings (Admin only)
// @route   PUT /api/admin/matching-monitor/config
// @access  Private/Admin
export const updateSearchConfig = async (req, res) => {
    try {
        const result = await updateSearchTimeoutConfig(req.body || {}, req.user?._id || null);
        if (!result.ok) {
            return res.status(400).json({
                message: 'Please correct the highlighted search timeout fields.',
                errors: result.errors,
            });
        }
        res.json({ config: result.value, limits: SEARCH_CONFIG_LIMITS });
    } catch (error) {
        console.error('updateSearchConfig error:', error.message);
        res.status(500).json({ message: 'Failed to save search timeout configuration.' });
    }
};

// @desc    Authenticated Server-Sent Events stream for real-time Admin Live Matching Monitor
// @route   GET /api/admin/matching-monitor/stream
// @access  Private/Admin
export const streamMatchMonitor = async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
    }

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, at: new Date().toISOString() })}\n\n`);
    const unregister = registerAdminSseClient(res);

    const keepAlive = setInterval(() => {
        try {
            res.write(': ping\n\n');
        } catch {
            clearInterval(keepAlive);
            unregister();
        }
    }, 25000);

    req.on('close', () => {
        clearInterval(keepAlive);
        unregister();
    });
};
