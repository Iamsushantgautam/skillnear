import express from 'express';
import {
    getServices,
    getServiceById,
    getNearbyServices,
    getMyShops,
    createShopListing,
    updateShopListing,
    deleteShopListing,
} from '../controllers/serviceController.js';
import { getSubServiceById } from '../controllers/catalogController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Authenticated shop listing submission & management (customers & providers; admin approval required)
router.get('/shops/mine', protect, getMyShops);
router.post('/shops', protect, createShopListing);
router.put('/shops/:id', protect, updateShopListing);
router.delete('/shops/:id', protect, deleteShopListing);

// Read-only catalog endpoints (providers select from existing categories/options instead of creating gigs)
router.get('/nearby', getNearbyServices);
router.get('/:groupId/sub-services/:subServiceId', getSubServiceById);
router.get('/', getServices);
router.get('/:id', getServiceById);

export default router;
