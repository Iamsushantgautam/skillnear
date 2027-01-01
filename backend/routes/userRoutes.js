import express from 'express';
import {
    getUsers,
    getUserById,
    updateUserProfile,
    confirmEmailChange,
    updateProviderStatus,
    updateUser,
    deleteUser,
    getShops,
    getPublicProfileByUsername,
    updateLocation,
    addUserAddress,
    updateUserAddress,
    deleteUserAddress,
    getMyServiceStartOtp,
    updateMyServiceStartOtp,
    getUserLoginSessions,
    removeUserLoginSession,
    toggleFavorite,
    getFavorites,
    getProviderCatalogSelection,
    updateProviderCatalogSelection,
    getProviderCategoryRequests,
    submitProviderCategoryRequest,
    deleteProviderCategoryRequest,
} from '../controllers/userController.js';
import { protect, optionalProtect, provider, admin } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const router = express.Router();

const sensitiveAccountLimiter = createRateLimiter({
    prefix: 'user-sensitive',
    windowMs: 15 * 60 * 1000,
    max: 20,
    keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user?._id || 'anon'}:${req.path}`,
    message: 'Too many account update attempts. Please try again later.',
});

router.route('/location')
    .put(protect, updateLocation);

router.route('/addresses')
    .post(protect, addUserAddress);

router.route('/addresses/:addressId')
    .put(protect, updateUserAddress)
    .delete(protect, deleteUserAddress);

router.route('/sessions')
    .get(protect, getUserLoginSessions);

router.route('/service-otp')
    .get(protect, getMyServiceStartOtp)
    .put(protect, sensitiveAccountLimiter, updateMyServiceStartOtp);

router.route('/sessions/:sessionId')
    .delete(protect, removeUserLoginSession);

router.route('/favorites')
    .get(protect, getFavorites);

router.route('/favorites/:serviceId')
    .post(protect, toggleFavorite);

router.route('/provider/catalog-selection')
    .get(protect, provider, getProviderCatalogSelection)
    .put(protect, provider, updateProviderCatalogSelection);

router.route('/provider/category-requests')
    .get(protect, provider, getProviderCategoryRequests)
    .post(protect, provider, submitProviderCategoryRequest);

router.route('/provider/category-requests/:categorySlug')
    .delete(protect, provider, deleteProviderCategoryRequest);

router.route('/')
    .get(protect, admin, getUsers);

router.route('/profile')
    .put(protect, sensitiveAccountLimiter, updateUserProfile);

router.post('/profile/confirm-email', protect, sensitiveAccountLimiter, confirmEmailChange);

router.route('/shops')
    .get(getShops);

router.route('/public/:username')
    .get(getPublicProfileByUsername);

router.route('/:id')
    .get(optionalProtect, getUserById)
    .put(protect, admin, updateUser)
    .delete(protect, admin, deleteUser);

router.route('/:id/provider-status')
    .put(protect, admin, updateProviderStatus);

export default router;
