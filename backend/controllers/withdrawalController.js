import Withdrawal from '../models/Withdrawal.js';
import { toPaise } from '../utils/security.js';
import {
    createAtomicWithdrawal,
    ledgerModeFilter,
    resolveServerLedgerMode,
    transitionWithdrawalStatus,
} from '../services/settlementLedgerService.js';
import {
    FIELD_LIMITS,
    validateInrAmount,
    validateTextLength,
    collectErrors,
} from '../utils/validationRules.js';
import { sendValidationError } from '../middleware/validationMiddleware.js';

const ALLOWED_WITHDRAWAL_METHODS = ['Bank Transfer', 'UPI', 'Wallet'];

// @desc    Create an atomic, idempotent withdrawal request validated against real available online balance
// @route   POST /api/withdrawals
// @access  Private/Provider
export const createWithdrawalRequest = async (req, res) => {
    try {
        const amount = Number(req.body?.amount);
        const method = String(req.body?.method || req.body?.payoutMethodReference || 'Bank Transfer').trim();
        const details = String(req.body?.details || '').trim();
        const ledgerMode = resolveServerLedgerMode();
        const idempotencyKey =
            typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
                ? req.body.idempotencyKey.trim().slice(0, 128)
                : '';

        // A request is always created in the server-configured ledger; a client cannot choose it.
        if (req.body?.expectedLedgerMode && req.body.expectedLedgerMode !== ledgerMode) {
            return res.status(409).json({
                code: 'LEDGER_MODE_CHANGED',
                message: 'Payment environment changed. Refresh your earnings and try again.',
            });
        }

        const fieldErrors = collectErrors({
            amount: validateInrAmount(req.body?.amount, {
                label: 'Withdrawal amount',
                min: FIELD_LIMITS.WITHDRAWAL_MIN_INR,
                max: FIELD_LIMITS.WITHDRAWAL_MAX_INR,
            }),
            method: !ALLOWED_WITHDRAWAL_METHODS.includes(method)
                ? 'Choose a supported withdrawal method (Bank Transfer, UPI, or Wallet).'
                : null,
            details: validateTextLength(details, {
                label: 'Payout details',
                required: true,
                min: 3,
                max: FIELD_LIMITS.CUSTOMER_NOTES_MAX,
            }),
        });
        if (Object.keys(fieldErrors).length > 0) {
            return sendValidationError(res, fieldErrors);
        }

        const requestedPaise = toPaise(amount);
        const result = await createAtomicWithdrawal({
            providerId: req.user._id,
            amount,
            requestedPaise,
            method,
            details,
            idempotencyKey,
            ledgerMode,
            io: req.io,
        });

        return res.status(result.reused ? 200 : 201).json(result.withdrawal);
    } catch (error) {
        if (error?.statusCode) {
            return res.status(error.statusCode).json({
                code: error.code,
                message: error.message,
                ...(error.availableOnlineWithdrawalPaise !== undefined
                    ? { availableOnlineWithdrawalPaise: error.availableOnlineWithdrawalPaise }
                    : {}),
            });
        }
        console.error('createWithdrawalRequest error:', error.message);
        return res.status(500).json({ message: 'Unable to submit withdrawal request.' });
    }
};

// @desc    Cancel own pending withdrawal and return reserved balance atomically once
// @route   POST /api/withdrawals/:id/cancel
// @access  Private/Provider
export const cancelMyWithdrawal = async (req, res) => {
    try {
        const result = await transitionWithdrawalStatus({
            withdrawalId: req.params.id,
            nextStatus: 'cancelled',
            rejectionReason: 'Cancelled by provider before processing',
            actorId: req.user._id,
            actorRole: 'provider',
            providerOwnerId: req.user._id,
            io: req.io,
        });
        return res.json(result.withdrawal);
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            code: error.code,
            message: error.message || 'Unable to cancel withdrawal request.',
        });
    }
};

// @desc    Get my withdrawal requests for the server-configured ledger environment
// @route   GET /api/withdrawals/my
// @access  Private/Provider
export const getMyWithdrawals = async (req, res) => {
    try {
        const mode = resolveServerLedgerMode();
        const withdrawals = await Withdrawal.find({
            $or: [{ user: req.user._id }, { providerId: req.user._id }],
            ...ledgerModeFilter(mode),
            isDeleted: { $ne: true },
        }).sort({ createdAt: -1 });
        res.set('Cache-Control', 'no-store');
        return res.json(withdrawals);
    } catch (error) {
        return res.status(500).json({ message: 'Unable to load withdrawals.' });
    }
};
