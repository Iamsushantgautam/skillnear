import express from 'express';
import {
    handleRazorpayWebhook,
    getProviderFinanceSummary,
    getProviderFinanceHistory,
    listProviderSettlements,
    createProviderSettlementOrder,
    cancelProviderSettlementOrder,
    verifyProviderSettlement,
    getSettlementReceipt,
    downloadSettlementReceiptPdf,
} from '../controllers/billingController.js';
import { protect, provider } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const webhookLimiter = createRateLimiter({
    prefix: 'webhook-rzp',
    windowMs: 60 * 1000,
    max: 120,
    message: 'Too many webhook events.',
});

const settlementWriteLimiter = createRateLimiter({
    prefix: 'settlement',
    windowMs: 10 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:${req.path}`,
    message: 'Too many settlement requests. Please wait a moment.',
});

// Gateway webhook (authenticated strictly via HMAC-SHA256 x-razorpay-signature)
router.post('/webhooks/razorpay', webhookLimiter, handleRazorpayWebhook);

// Provider self-service financial & settlement endpoints
router.get('/provider/summary', protect, provider, getProviderFinanceSummary);
router.get('/provider/history', protect, provider, getProviderFinanceHistory);
router.get('/provider/settlements', protect, provider, listProviderSettlements);
router.post('/provider/settlements/create-order', protect, provider, settlementWriteLimiter, createProviderSettlementOrder);
router.post('/provider/settlements/:id/cancel', protect, provider, settlementWriteLimiter, cancelProviderSettlementOrder);
router.post('/provider/settlements/verify', protect, provider, settlementWriteLimiter, verifyProviderSettlement);
router.get('/settlements/:id/receipt', protect, getSettlementReceipt);
router.get('/settlements/:id/receipt/pdf', protect, downloadSettlementReceiptPdf);

export default router;
