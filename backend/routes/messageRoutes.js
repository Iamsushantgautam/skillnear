import express from 'express';
import { protect } from '../middleware/authMiddleware.js';

/**
 * MongoDB messages collection has been retired in SkillNear-DB.
 * Stream Chat is the single source of truth for real-time messaging and history.
 */
const router = express.Router();

router.get('/conversations', protect, (req, res) => res.json([]));
router.get('/:roomId', protect, (req, res) => res.json([]));
router.post('/', protect, (req, res) =>
    res.status(410).json({
        code: 'CHAT_MOVED_TO_STREAM',
        message: 'Messaging has moved to Stream Chat (/api/chat/*).',
    })
);

export default router;
