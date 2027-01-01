import express from 'express';
import { getUpiPublicStatus } from '../services/upiPaymentService.js';

const router = express.Router();

// Public non-secret Direct UPI merchant status (never exposes secrets)
router.get('/upi-status', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(getUpiPublicStatus());
});

export default router;
