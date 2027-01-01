import express from 'express';
import {
    getCatalogLocations,
    getCatalogCategories,
    getCatalogCategoryById,
} from '../controllers/catalogController.js';
import { getPublicHomeSections } from '../controllers/homeSectionController.js';
import { getPublicHeroConfig, getPublicManualConfig } from '../controllers/heroConfigController.js';
import { getPublicServiceItemDetails } from '../controllers/serviceDetailController.js';

const router = express.Router();

router.get('/locations', getCatalogLocations);
router.get('/hero-config', getPublicHeroConfig);
router.get('/manual-pickup-config', getPublicManualConfig);
router.get('/home-sections', getPublicHomeSections);
router.get('/categories', getCatalogCategories);
router.get('/categories/:categoryId/services', getCatalogCategoryById);
router.get('/categories/:categoryId', getCatalogCategoryById);
router.get('/services/:serviceId/items/:subServiceId/details', getPublicServiceItemDetails);

export default router;
