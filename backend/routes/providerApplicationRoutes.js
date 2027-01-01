import express from 'express';
import {
    getOnboardingConfig,
    getOnboardingCatalog,
    getMyApplication,
    saveDraft,
    uploadSingleDocumentMiddleware,
    uploadApplicationDocument,
    deleteApplicationDocument,
    downloadApplicationDocument,
    submitApplication,
    resubmitApplication,
    downloadApprovedApplicationPdf,
} from '../controllers/providerApplicationController.js';
import { protect } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const uploadRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many document uploads. Please wait a few minutes.',
});

const submitRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many submission attempts. Please wait a moment.',
});

router.get('/config', protect, getOnboardingConfig);
router.get('/catalog', protect, getOnboardingCatalog);
router.get('/me', protect, getMyApplication);
router.post('/draft', protect, saveDraft);
router.post('/:id/documents', protect, uploadRateLimit, uploadSingleDocumentMiddleware, uploadApplicationDocument);
router.delete('/:id/documents/:docId', protect, deleteApplicationDocument);
router.get('/:id/documents/:docId', protect, downloadApplicationDocument);
router.post('/:id/submit', protect, submitRateLimit, submitApplication);
router.post('/:id/resubmit', protect, submitRateLimit, resubmitApplication);
router.get('/:id/pdf', protect, downloadApprovedApplicationPdf);

export default router;
