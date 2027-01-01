import express from 'express';
import {
    getProvidersHome,
    listProviders,
    getProviderProfile,
    getProviderAvailability,
    toggleSavedProvider,
    getSavedProviders,
    quoteHourlyBooking,
    createHourlyBooking,
    acceptHourlyBooking,
    rejectHourlyBooking,
    getMyOfferings,
    createMyOffering,
    updateMyOffering,
    deleteMyOffering,
    updateMyProviderSettings,
    getProviderAppSummary,
} from '../controllers/providerMarketplaceController.js';
import {
    getMyProviderProfessions,
    requestProviderProfessions,
} from '../controllers/professionController.js';
import {
    getMyConsultations,
    createMyConsultation,
    updateMyConsultation,
    deleteMyConsultation,
} from '../controllers/providerConsultationController.js';
import { protect, provider } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../utils/security.js';

const bookingLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 30,
    message: 'Too many booking requests. Please wait before trying again.',
});

// Public / customer discovery routes (/api/providers)
export const publicProviderRouter = express.Router();
publicProviderRouter.get('/home', getProvidersHome);
publicProviderRouter.get('/saved', protect, getSavedProviders);
publicProviderRouter.post('/saved/:providerId', protect, toggleSavedProvider);
publicProviderRouter.get('/', listProviders);
publicProviderRouter.get('/:providerId/availability', getProviderAvailability);
publicProviderRouter.get('/:providerId', getProviderProfile);

// Provider dashboard routes (/api/provider)
export const providerDashboardRouter = express.Router();
providerDashboardRouter.get('/dashboard-summary', protect, provider, getProviderAppSummary);
providerDashboardRouter.get('/offerings', protect, provider, getMyOfferings);
providerDashboardRouter.post('/offerings', protect, provider, createMyOffering);
providerDashboardRouter.put('/offerings/:id', protect, provider, updateMyOffering);
providerDashboardRouter.delete('/offerings/:id', protect, provider, deleteMyOffering);
providerDashboardRouter.put('/settings', protect, provider, updateMyProviderSettings);
providerDashboardRouter.get('/professions', protect, provider, getMyProviderProfessions);
providerDashboardRouter.post('/professions/request', protect, provider, requestProviderProfessions);
providerDashboardRouter.get('/consultations', protect, provider, getMyConsultations);
providerDashboardRouter.post('/consultations', protect, provider, createMyConsultation);
providerDashboardRouter.put('/consultations/:id', protect, provider, updateMyConsultation);
providerDashboardRouter.delete('/consultations/:id', protect, provider, deleteMyConsultation);

// Direct hourly booking routes (/api/provider-bookings)
export const providerBookingRouter = express.Router();
providerBookingRouter.post('/quote', protect, quoteHourlyBooking);
providerBookingRouter.post('/', protect, bookingLimiter, createHourlyBooking);
providerBookingRouter.post('/:id/accept', protect, provider, acceptHourlyBooking);
providerBookingRouter.post('/:id/reject', protect, provider, rejectHourlyBooking);
