import express from 'express';
import {
    getProviderFinanceSummary,
    getProviderFinanceHistory,
    listProviderSettlements,
    createProviderSettlementOrder,
    submitProviderSettlementUtr,
    cancelProviderSettlementOrder,
    getSettlementReceipt,
    downloadSettlementReceiptPdf,
} from '../controllers/billingController.js';
import { protect, provider } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const settlementWriteLimiter = createRateLimiter({
    prefix: 'settlement',
    windowMs: 10 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:${req.path}`,
    message: 'Too many settlement requests. Please wait a moment.',
});

// Provider self-service financial & Direct UPI settlement endpoints
router.get('/provider/summary', protect, provider, getProviderFinanceSummary);
router.get('/provider/history', protect, provider, getProviderFinanceHistory);
router.get('/provider/settlements', protect, provider, listProviderSettlements);
router.post('/provider/settlements/create-order', protect, provider, settlementWriteLimiter, createProviderSettlementOrder);
router.post('/provider/settlements/:id/utr', protect, provider, settlementWriteLimiter, submitProviderSettlementUtr);
router.post('/provider/settlements/:id/cancel', protect, provider, settlementWriteLimiter, cancelProviderSettlementOrder);
router.get('/settlements/:id/receipt', protect, getSettlementReceipt);
router.get('/settlements/:id/receipt/pdf', protect, downloadSettlementReceiptPdf);

export default router;
