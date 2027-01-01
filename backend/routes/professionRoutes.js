import express from 'express';
import {
    listActiveProfessions,
    getProfessionServices,
} from '../controllers/professionController.js';

const router = express.Router();

router.get('/', listActiveProfessions);
router.get('/:id/services', getProfessionServices);

export default router;
