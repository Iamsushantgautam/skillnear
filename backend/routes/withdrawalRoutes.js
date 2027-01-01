import express from 'express';
import {
    createWithdrawalRequest,
    cancelMyWithdrawal,
    getMyWithdrawals,
} from '../controllers/withdrawalController.js';
import { protect, provider } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/')
    .post(protect, provider, createWithdrawalRequest);

router.get('/my', protect, provider, getMyWithdrawals);
router.post('/:id/cancel', protect, provider, cancelMyWithdrawal);

export default router;
