import crypto from 'node:crypto';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Notification from '../models/Notification.js';
import ProviderProfession from '../models/ProviderProfession.js';
import {
    canonicalItemSkillKey,
    normalizeIdList,
    resolveEffectiveItemProfessions,
} from '../utils/professionHelpers.js';
import { dispatchNotification } from './pushNotificationService.js';

const toObjectId = (id) => new mongoose.Types.ObjectId(String(id));

const buildCatalogNotificationEventId = (recipientId, itemKey) => {
    const raw = `new_service:${recipientId}:${itemKey}`;
    if (raw.length <= 170) return raw;
    const hash = crypto.createHash('sha1').update(String(itemKey)).digest('hex').slice(0, 32);
    return `new_service:${recipientId}:${hash}`;
};

const isServicePublished = (serviceDoc) => {
    if (!serviceDoc) return false;
    if (serviceDoc.businessType === 'shop') return false;
    if (serviceDoc.isDeleted === true) return false;
    if (serviceDoc.isActive === false) return false;
    if (serviceDoc.isApproved === false) return false;
    return true;
};

/**
 * Extracts all currently active, published bookable leaf items from a Service document
 * together with their effective active profession mappings.
 * Never emits drafts, inactive items, shops, or parent group rows that have active leaves.
 */
export const extractPublishableLeafItems = (serviceDoc, activeProfessionIdSet = null) => {
    if (!isServicePublished(serviceDoc)) return [];
    const sid = String(serviceDoc._id || '').trim();
    if (!sid) return [];

    const filterActiveProfs = (ids = []) => {
        const clean = normalizeIdList(ids);
        if (!(activeProfessionIdSet instanceof Set)) return clean;
        return clean.filter((id) => activeProfessionIdSet.has(id));
    };

    const items = [];
    const subs = Array.isArray(serviceDoc.subServices)
        ? serviceDoc.subServices.filter((s) => s && s.isActive !== false)
        : [];

    if (subs.length > 0) {
        for (const sub of subs) {
            const subId = String(sub._id || sub.slug || '').trim();
            const vars = Array.isArray(sub.variants)
                ? sub.variants.filter((v) => v && v.isActive !== false && v.isAvailable !== false)
                : [];
            if (vars.length > 0) {
                for (const v of vars) {
                    const varId = String(v._id || v.slug || '').trim();
                    const eff = resolveEffectiveItemProfessions(serviceDoc, sub, v);
                    items.push({
                        itemKey: canonicalItemSkillKey(sid, subId, varId),
                        title: String(v.title || v.name || sub.title || serviceDoc.title || '').trim(),
                        serviceTitle: String(serviceDoc.title || '').trim(),
                        subServiceId: subId,
                        variantId: varId,
                        eligibleProfessionIds: filterActiveProfs(eff.eligibleProfessionIds),
                    });
                }
            } else {
                const eff = resolveEffectiveItemProfessions(serviceDoc, sub, null);
                items.push({
                    itemKey: canonicalItemSkillKey(sid, subId, 'base'),
                    title: String(sub.title || serviceDoc.title || '').trim(),
                    serviceTitle: String(serviceDoc.title || '').trim(),
                    subServiceId: subId,
                    variantId: 'base',
                    eligibleProfessionIds: filterActiveProfs(eff.eligibleProfessionIds),
                });
            }
        }
        return items;
    }

    const flatVars = Array.isArray(serviceDoc.variants)
        ? serviceDoc.variants.filter((v) => v && v.isActive !== false && v.isAvailable !== false)
        : [];
    if (flatVars.length > 0) {
        for (const v of flatVars) {
            const varId = String(v._id || v.slug || '').trim();
            const eff = resolveEffectiveItemProfessions(serviceDoc, null, v);
            items.push({
                itemKey: canonicalItemSkillKey(sid, '', varId),
                title: String(v.title || v.name || serviceDoc.title || '').trim(),
                serviceTitle: String(serviceDoc.title || '').trim(),
                subServiceId: '',
                variantId: varId,
                eligibleProfessionIds: filterActiveProfs(eff.eligibleProfessionIds),
            });
        }
        return items;
    }

    const eff = resolveEffectiveItemProfessions(serviceDoc, null, null);
    items.push({
        itemKey: canonicalItemSkillKey(sid, '', 'base'),
        title: String(serviceDoc.title || '').trim(),
        serviceTitle: String(serviceDoc.title || '').trim(),
        subServiceId: '',
        variantId: 'base',
        eligibleProfessionIds: filterActiveProfs(eff.eligibleProfessionIds),
    });
    return items;
};

/**
 * Compares before/after service documents and notifies eligible, verified providers
 * only for newly published active bookable items (or newly mapped professions on an
 * active item that previously lacked that mapping).
 *
 * Guarantees:
 * - Strictly uses `providerDetails.approvedProfessionIds` + `isApproved: true` (never pending).
 * - Deduplicates recipients across multi-profession mappings.
 * - Uses deterministic `eventId` so repeated saves or edits never send duplicate notifications.
 * - Never throws so delivery failures can never block catalog publishing.
 */
export const notifyProvidersForNewCatalogItems = async ({
    io = null,
    beforeDoc = null,
    afterDoc = null,
    senderId = null,
} = {}) => {
    try {
        if (!isServicePublished(afterDoc)) {
            return { notifiedCount: 0, itemCount: 0, skipped: 'not_published' };
        }

        const activeProfs = await ProviderProfession.find({ isActive: true })
            .select('_id')
            .lean();
        const activeProfSet = new Set(activeProfs.map((p) => String(p._id)));
        if (activeProfSet.size === 0) {
            return { notifiedCount: 0, itemCount: 0, skipped: 'no_active_professions' };
        }

        const prevByKey = new Map(
            (beforeDoc ? extractPublishableLeafItems(beforeDoc, activeProfSet) : []).map((item) => [
                item.itemKey,
                new Set(item.eligibleProfessionIds),
            ])
        );

        const nextItems = extractPublishableLeafItems(afterDoc, activeProfSet);
        const triggers = [];

        for (const item of nextItems) {
            if (!item.itemKey || !item.title || item.eligibleProfessionIds.length === 0) {
                continue;
            }
            const prevProfs = prevByKey.get(item.itemKey);
            if (!prevProfs) {
                triggers.push({ item, targetProfessionIds: item.eligibleProfessionIds });
                continue;
            }
            const newlyAddedProfs = item.eligibleProfessionIds.filter((pid) => !prevProfs.has(pid));
            if (newlyAddedProfs.length > 0) {
                triggers.push({ item, targetProfessionIds: newlyAddedProfs });
            }
        }

        if (triggers.length === 0) {
            return { notifiedCount: 0, itemCount: 0, skipped: 'no_new_items' };
        }

        const allTargetProfIds = Array.from(
            new Set(triggers.flatMap((t) => t.targetProfessionIds))
        );
        const eligibleProviders = await User.find({
            role: 'provider',
            isActive: { $ne: false },
            isBanned: { $ne: true },
            'providerDetails.isApproved': true,
            'providerDetails.approvedProfessionIds': { $in: allTargetProfIds.map(toObjectId) },
        })
            .select('_id providerDetails.approvedProfessionIds')
            .lean();

        if (!Array.isArray(eligibleProviders) || eligibleProviders.length === 0) {
            return { notifiedCount: 0, itemCount: triggers.length, skipped: 'no_eligible_providers' };
        }

        const serviceId = String(afterDoc._id || '');
        const categoryId = String(afterDoc.categoryId?._id || afterDoc.categoryId || '');
        let categorySlug = String(afterDoc.categoryId?.slug || '').trim().toLowerCase();
        if (!categorySlug && categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
            const cat = await Category.findById(categoryId).select('slug').lean();
            categorySlug = String(cat?.slug || '').trim().toLowerCase();
        }

        let notifiedCount = 0;
        const dispatchTasks = [];

        for (const { item, targetProfessionIds } of triggers) {
            const targetProfSet = new Set(targetProfessionIds);
            const seenRecipients = new Set();

            const query = new URLSearchParams({ tab: 'categories' });
            if (serviceId) query.set('highlightService', serviceId);
            if (categorySlug) query.set('highlightCategory', categorySlug);
            if (item.subServiceId) query.set('highlightSub', item.subServiceId);
            if (item.variantId && item.variantId !== 'base') {
                query.set('highlightVar', item.variantId);
            }
            const link = `/provider-app/account/services?${query.toString()}`;
            const title = 'New service available';
            const message = `A new service, “${item.title}”, has been added to your profession's catalog.`;

            for (const prov of eligibleProviders) {
                const recipientId = String(prov?._id || '');
                if (!recipientId || seenRecipients.has(recipientId)) continue;
                const provProfIds = normalizeIdList(prov?.providerDetails?.approvedProfessionIds);
                const matches = provProfIds.some((pid) => targetProfSet.has(pid));
                if (!matches) continue;
                seenRecipients.add(recipientId);

                const eventId = buildCatalogNotificationEventId(recipientId, item.itemKey);
                dispatchTasks.push(
                    (async () => {
                        const existingQuery = Notification.findOne({ eventId });
                        const existing = typeof existingQuery?.select === 'function'
                            ? await existingQuery.select('_id').lean()
                            : await existingQuery.lean();
                        if (existing) return;
                        const created = await dispatchNotification({
                            io,
                            recipientId: prov._id,
                            senderId,
                            appType: 'PROVIDER',
                            type: 'service_update',
                            title,
                            message,
                            link,
                            tag: `new-svc-${crypto.createHash('sha1').update(item.itemKey).digest('hex').slice(0, 12)}`,
                            eventId,
                            relatedEntityId: item.itemKey,
                            relatedEntityType: 'catalog_service',
                            meta: {
                                serviceId,
                                categoryId,
                                categorySlug,
                                subServiceId: item.subServiceId,
                                variantId: item.variantId,
                                itemTitle: item.title,
                                serviceTitle: item.serviceTitle,
                                itemKey: item.itemKey,
                                professionIds: item.eligibleProfessionIds,
                            },
                        });
                        if (created) notifiedCount += 1;
                    })().catch((err) => {
                        console.warn('[catalogNotification] Delivery failed:', err?.message || err);
                    })
                );
            }
        }

        await Promise.allSettled(dispatchTasks);
        return { notifiedCount, itemCount: triggers.length };
    } catch (err) {
        console.error('[catalogNotification] Non-blocking notification error:', err?.message || err);
        return { notifiedCount: 0, itemCount: 0, error: err?.message || 'error' };
    }
};
