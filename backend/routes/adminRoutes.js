import express from 'express';
import {
    getAnalytics,
    getAdminServices,
    approveService,
    rejectService,
    deleteAdminService,
    getAllUsers,
    updateUserRole,
    toggleUserBan,
    getUserFullDetails,
    updateAdminProviderServices,
    getGlobalMedia,
    getProjectAssets,
    refreshProjectAssets,
    resolveProjectAsset,
    deleteMedia,
    createNewUser,
    getWithdrawals,
    updateWithdrawalStatus,
    deleteWithdrawal
} from '../controllers/adminController.js';
import {
    createAdminShop,
    updateAdminShop,
    approveShopRevision,
    rejectShopRevision,
} from '../controllers/serviceController.js';
import {
    listAdminCategories,
    createCategory,
    updateCategory,
    reorderCategories,
    updateCategoryStatus,
    deleteCategory,
    listAdminCatalogServices,
    createCatalogService,
    updateCatalogService,
    reorderCatalogServices,
    updateCatalogServiceStatus,
    deleteCatalogService,
    bulkImportCatalogGroups,
} from '../controllers/adminCatalogController.js';
import {
    getAdminServiceItemDetails,
    upsertAdminServiceItemDetails,
    deleteAdminServiceItemDetails,
    moderateAdminReview,
} from '../controllers/serviceDetailController.js';
import {
    listAdminProfessions,
    createProfession,
    updateProfession,
    reorderProfessions,
    updateProfessionStatus,
    deleteProfession,
    updateProfessionServiceMappings,
    getServiceProfessionPreview,
    updateAdminProviderProfessions,
} from '../controllers/professionController.js';
import { assignBookingProviderByAdmin } from '../controllers/bookingController.js';
import {
    listAdminHomeSections,
    createHomeSection,
    updateHomeSection,
    reorderHomeSections,
    updateHomeSectionStatus,
    deleteHomeSection,
} from '../controllers/homeSectionController.js';
import {
    getAdminHeroConfig,
    updateHeroConfig,
    getAdminManualConfig,
    updateManualConfig,
} from '../controllers/heroConfigController.js';
import {
    listAdminProviderOfferings,
    updateAdminOfferingStatus,
    listAdminProviders,
    updateAdminProviderVerification,
    listAdminCategoryRequests,
    reviewAdminCategoryRequest,
} from '../controllers/providerMarketplaceController.js';
import {
    getAdminOnboardingConfig,
    updateAdminOnboardingConfig,
    listAdminApplications,
    getAdminApplicationById,
    markApplicationUnderReview,
    reviewApplicationDocument,
    decideApplication,
} from '../controllers/providerApplicationController.js';
import {
    listAdminBillingRules,
    seedAdminDefaultBillingRules,
    createAdminBillingRule,
    updateAdminBillingRule,
    publishAdminBillingRule,
    deactivateAdminBillingRule,
    archiveAdminBillingRule,
    listAdminRuleVersions,
    previewAdminBilling,
    getAdminBillingSettings,
    updateAdminBillingSettings,
    listAdminProviderSettlements,
    getAdminProviderStatement,
    getAdminCustomerPayments,
    exportAdminProviderCsv,
    listAdminSettlementOrders,
    reconcileAdminFinanceLedger,
    reconcileAdminSettlement,
    createAdminLedgerAdjustment,
    sendAdminSettlementReminder,
    createAdminBookingRefund,
    verifyAdminBookingUtr,
    rejectAdminBookingUtr,
    verifyAdminSettlementUtr,
    rejectAdminSettlementUtr,
    listAdminBillingTransactions,
    previewAdminTransactionDeletion,
    deleteAdminNonBookingTransaction,
    listAdminBillingAuditLogs,
} from '../controllers/billingController.js';
import {
    listMatchTraces,
    getMatchTraceByBookingId,
    expireMatchTrace,
    streamMatchMonitor,
    getSearchConfig,
    updateSearchConfig,
} from '../controllers/matchMonitorController.js';
import {
    streamAdminSupport,
    getAdminSupportUnreadCount,
    listAdminSupportThreads,
    getAdminSupportThread,
    sendAdminSupportReply,
    updateAdminSupportThreadStatus,
} from '../controllers/supportController.js';
import { protect, admin } from '../middleware/authMiddleware.js';

const router = express.Router();

// Provider Applications & Onboarding Config (Admin only)
router.get('/provider-applications/config', protect, admin, getAdminOnboardingConfig);
router.put('/provider-applications/config', protect, admin, updateAdminOnboardingConfig);
router.get('/provider-applications', protect, admin, listAdminApplications);
router.get('/provider-applications/:id', protect, admin, getAdminApplicationById);
router.put('/provider-applications/:id/status', protect, admin, markApplicationUnderReview);
router.put('/provider-applications/:id/documents/:docId', protect, admin, reviewApplicationDocument);
router.put('/provider-applications/:id/decision', protect, admin, decideApplication);

// Provider Marketplace Moderation (Admin only)
router.get('/providers', protect, admin, listAdminProviders);
router.put('/providers/:id/verification', protect, admin, updateAdminProviderVerification);
router.get('/provider-offerings', protect, admin, listAdminProviderOfferings);
router.put('/provider-offerings/:id/status', protect, admin, updateAdminOfferingStatus);
router.get('/category-requests', protect, admin, listAdminCategoryRequests);
router.put('/category-requests/:providerId/:categorySlug', protect, admin, reviewAdminCategoryRequest);

// Hero Category Slots (Admin only)
router.get('/hero-config', protect, admin, getAdminHeroConfig);
router.put('/hero-config', protect, admin, updateHeroConfig);
router.get('/manual-pickup-config', protect, admin, getAdminManualConfig);
router.put('/manual-pickup-config', protect, admin, updateManualConfig);

// Homepage Carousel Sections (Admin only)
router.get('/home-sections', protect, admin, listAdminHomeSections);
router.post('/home-sections', protect, admin, createHomeSection);
router.put('/home-sections/reorder', protect, admin, reorderHomeSections);
router.put('/home-sections/:id/status', protect, admin, updateHomeSectionStatus);
router.put('/home-sections/:id', protect, admin, updateHomeSection);
router.delete('/home-sections/:id', protect, admin, deleteHomeSection);

// Centralized Category & Service Catalog Management (Admin only)
router.get('/catalog/categories', protect, admin, listAdminCategories);
router.post('/catalog/categories', protect, admin, createCategory);
router.put('/catalog/categories/reorder', protect, admin, reorderCategories);
router.put('/catalog/categories/:id/status', protect, admin, updateCategoryStatus);
router.put('/catalog/categories/:id', protect, admin, updateCategory);
router.delete('/catalog/categories/:id', protect, admin, deleteCategory);

router.get('/catalog/services', protect, admin, listAdminCatalogServices);
router.post('/catalog/services', protect, admin, createCatalogService);
router.post('/catalog/import', protect, admin, bulkImportCatalogGroups);
router.put('/catalog/services/reorder', protect, admin, reorderCatalogServices);
router.get('/catalog/services/:id/profession-preview', protect, admin, getServiceProfessionPreview);
router.put('/catalog/services/:id/status', protect, admin, updateCatalogServiceStatus);

// Dynamic Provider Professions / Roles (Admin only)
router.get('/professions', protect, admin, listAdminProfessions);
router.post('/professions', protect, admin, createProfession);
router.put('/professions/reorder', protect, admin, reorderProfessions);
router.put('/professions/:id/status', protect, admin, updateProfessionStatus);
router.put('/professions/:id/services', protect, admin, updateProfessionServiceMappings);
router.put('/professions/:id', protect, admin, updateProfession);
router.delete('/professions/:id', protect, admin, deleteProfession);

// Admin manual provider assignment / reassignment (strict eligibility revalidation)
router.post('/bookings/:id/assign-provider', protect, admin, assignBookingProviderByAdmin);
router.put('/catalog/services/:id', protect, admin, updateCatalogService);
router.delete('/catalog/services/:id', protect, admin, deleteCatalogService);
router.get('/catalog/services/:serviceId/items/:subServiceId/details', protect, admin, getAdminServiceItemDetails);
router.put('/catalog/services/:serviceId/items/:subServiceId/details', protect, admin, upsertAdminServiceItemDetails);
router.delete('/catalog/services/:serviceId/items/:subServiceId/details', protect, admin, deleteAdminServiceItemDetails);
router.patch('/reviews/:reviewId/moderation', protect, admin, moderateAdminReview);

// Global Billing Rules, Settlements, Limits & Audit (Admin only)
router.get('/billing/rules', protect, admin, listAdminBillingRules);
router.post('/billing/rules/seed-defaults', protect, admin, seedAdminDefaultBillingRules);
router.post('/billing/rules', protect, admin, createAdminBillingRule);
router.put('/billing/rules/:id', protect, admin, updateAdminBillingRule);
router.post('/billing/rules/:id/publish', protect, admin, publishAdminBillingRule);
router.post('/billing/rules/:id/deactivate', protect, admin, deactivateAdminBillingRule);
router.post('/billing/rules/:id/archive', protect, admin, archiveAdminBillingRule);
router.get('/billing/rules/:id/versions', protect, admin, listAdminRuleVersions);
router.post('/billing/preview', protect, admin, previewAdminBilling);
router.get('/billing/settings', protect, admin, getAdminBillingSettings);
router.put('/billing/settings', protect, admin, updateAdminBillingSettings);
router.get('/billing/providers', protect, admin, listAdminProviderSettlements);
router.get('/billing/providers/:providerId/statement', protect, admin, getAdminProviderStatement);
router.get('/billing/customer-payments', protect, admin, getAdminCustomerPayments);
router.get('/billing/providers/:providerId/export', protect, admin, exportAdminProviderCsv);
router.post('/billing/providers/:providerId/adjust', protect, admin, createAdminLedgerAdjustment);
router.post('/billing/providers/:providerId/remind', protect, admin, sendAdminSettlementReminder);
router.get('/billing/settlements', protect, admin, listAdminSettlementOrders);
router.post('/billing/reconcile', protect, admin, reconcileAdminFinanceLedger);
router.post('/billing/settlements/:id/reconcile', protect, admin, reconcileAdminSettlement);
router.post('/billing/settlements/:id/verify-utr', protect, admin, verifyAdminSettlementUtr);
router.post('/billing/settlements/:id/reject-utr', protect, admin, rejectAdminSettlementUtr);
router.post('/billing/bookings/:bookingId/verify-utr', protect, admin, verifyAdminBookingUtr);
router.post('/billing/bookings/:bookingId/reject-utr', protect, admin, rejectAdminBookingUtr);
router.post('/billing/bookings/:bookingId/refund', protect, admin, createAdminBookingRefund);
router.get('/billing/transactions', protect, admin, listAdminBillingTransactions);
router.get('/billing/transactions/:sourceType/:id/deletion-preview', protect, admin, previewAdminTransactionDeletion);
router.delete('/billing/transactions/:sourceType/:id', protect, admin, deleteAdminNonBookingTransaction);
router.get('/billing/audit-logs', protect, admin, listAdminBillingAuditLogs);

// Media Gallery & Project Assets routes
router.get('/media', protect, admin, getGlobalMedia);
router.get('/media/project-assets', protect, admin, getProjectAssets);
router.post('/media/project-assets/refresh', protect, admin, refreshProjectAssets);
router.post('/media/project-assets/:assetId/resolve', protect, admin, resolveProjectAsset);
router.delete('/media', protect, admin, deleteMedia);
router.post('/users', protect, admin, createNewUser);
router.get('/withdrawals', protect, admin, getWithdrawals);
router.put('/withdrawals/:id', protect, admin, updateWithdrawalStatus);
router.delete('/withdrawals/:id', protect, admin, deleteWithdrawal);

// User management details - Put this at the top
router.get('/users/:userId/full-details', protect, admin, getUserFullDetails);
router.put('/users/:userId/provider-services', protect, admin, updateAdminProviderServices);
router.put('/users/:userId/provider-professions', protect, admin, updateAdminProviderProfessions);

// Analytics
router.get('/analytics', protect, admin, getAnalytics);

// Service management — list all services
router.get('/services', protect, admin, getAdminServices);
router.post('/shops', protect, admin, createAdminShop);
router.put('/shops/:serviceId', protect, admin, updateAdminShop);
router.put('/shops/:serviceId/revision/approve', protect, admin, approveShopRevision);
router.put('/shops/:serviceId/revision/reject', protect, admin, rejectShopRevision);

// Service management — actions on specific service
router.put('/services/:serviceId/approve', protect, admin, approveService);
router.put('/services/:serviceId/reject', protect, admin, rejectService);
router.delete('/services/:serviceId', protect, admin, deleteAdminService);

// User management
router.get('/users', protect, admin, getAllUsers);
router.put('/users/:userId/role', protect, admin, updateUserRole);
router.put('/users/:userId/ban', protect, admin, toggleUserBan);

// Live Booking Matching Monitor (strictly Admin only)
router.get('/matching-monitor/config', protect, admin, getSearchConfig);
router.put('/matching-monitor/config', protect, admin, updateSearchConfig);
router.get('/matching-monitor/stream', protect, admin, streamMatchMonitor);
router.get('/matching-monitor', protect, admin, listMatchTraces);
router.get('/matching-monitor/:bookingId', protect, admin, getMatchTraceByBookingId);
router.post('/matching-monitor/:bookingId/expire', protect, admin, expireMatchTrace);

// Booking-Specific Customer Support Help Center (strictly Admin only)
router.get('/support/stream', protect, admin, streamAdminSupport);
router.get('/support/unread-count', protect, admin, getAdminSupportUnreadCount);
router.get('/support/threads', protect, admin, listAdminSupportThreads);
router.get('/support/threads/:threadId', protect, admin, getAdminSupportThread);
router.post('/support/threads/:threadId/messages', protect, admin, sendAdminSupportReply);
router.patch('/support/threads/:threadId/status', protect, admin, updateAdminSupportThreadStatus);

export default router;
