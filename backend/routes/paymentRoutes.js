import express from 'express';
import { getGatewayPublicStatus } from '../services/paymentGatewayService.js';

const router = express.Router();

// Public non-secret Razorpay configuration status (never exposes key secret or webhook secret)
router.get('/gateway-status', (_req, res) => {
    const status = getGatewayPublicStatus();
    res.set('Cache-Control', 'no-store');
    res.json({
        gateway: status.gateway,
        configured: status.configured,
        mode: status.mode,
        isTestMode: status.isTestMode,
        realMoney: status.realMoney,
        webhookConfigured: status.webhookConfigured,
        qrSupported: status.qrSupported,
    });
});

export default router;
