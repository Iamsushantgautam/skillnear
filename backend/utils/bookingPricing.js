import { resolveItemLeafName } from './itemName.js';

export const DEFAULT_MAX_QUANTITY = 10;
export const MAX_ALLOWED_QUANTITY = 10;

const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

export const sanitizeServiceVariants = (rawVariants) => {
    if (!Array.isArray(rawVariants)) return [];
    const cleaned = [];
    for (const raw of rawVariants) {
        if (!raw || typeof raw !== 'object') continue;
        const name = String(raw.name || '').trim();
        const price = Number(raw.price);
        if (!name || !Number.isFinite(price) || price < 0) continue;

        const maxQtyRaw = Number(raw.maxQuantity);
        const maxQuantity = Number.isInteger(maxQtyRaw)
            ? Math.min(Math.max(maxQtyRaw, 1), MAX_ALLOWED_QUANTITY)
            : DEFAULT_MAX_QUANTITY;

        const rawImage = String(raw.image || '').trim();
        const safeImage =
            !rawImage || /^https?:\/\//i.test(rawImage) || (rawImage.startsWith('/') && !rawImage.startsWith('//'))
                ? rawImage
                : '';

        const variant = {
            name,
            title: name,
            image: safeImage,
            description: String(raw.description || '').trim(),
            price: roundMoney(price),
            duration: String(raw.duration || '').trim(),
            maxQuantity,
            isAvailable: raw.isAvailable !== false,
        };
        if (raw._id && /^[a-f0-9]{24}$/i.test(String(raw._id))) {
            variant._id = String(raw._id);
        }
        cleaned.push(variant);
    }
    return cleaned;
};

export const getBaseServicePrice = (service) => {
    if (!service) return 0;
    if (service.businessType === 'shop') {
        const fee = Number(service.shopDetails?.homeServiceFee);
        if (Number.isFinite(fee) && fee > 0) return roundMoney(fee);
    }
    const price = Number(service.price);
    return Number.isFinite(price) && price >= 0 ? roundMoney(price) : 0;
};

const resolveItemMoney = (item) => {
    if (item?.priceInPaise !== null && item?.priceInPaise !== undefined && Number.isFinite(Number(item.priceInPaise))) {
        return roundMoney(Number(item.priceInPaise) / 100);
    }
    if (item?.pricePaise !== null && item?.pricePaise !== undefined && Number.isFinite(Number(item.pricePaise))) {
        return roundMoney(Number(item.pricePaise) / 100);
    }
    if (item?.price !== null && item?.price !== undefined && Number.isFinite(Number(item.price))) {
        return roundMoney(Number(item.price));
    }
    return null;
};

export const resolveServiceOption = (service, variantId, subServiceId = '') => {
    if (!service) return { error: 'Service not found', code: 'SERVICE_NOT_FOUND' };
    if (service.businessType === 'shop') {
        return { error: 'Local shop listings cannot be booked as services.', code: 'SHOP_NOT_BOOKABLE' };
    }
    if (service.isActive === false || service.isApproved === false || service.isDeleted === true) {
        return { error: `"${service.title || 'Service'}" is currently unavailable.`, code: 'SERVICE_UNAVAILABLE' };
    }

    const currency = service.currency || 'INR';
    const subServices = Array.isArray(service.subServices) ? service.subServices : [];
    const requestedSubId = String(subServiceId || '').trim();
    const requestedId = variantId !== undefined && variantId !== null ? String(variantId).trim() : '';

    // 4-level hierarchy: Service Group -> Sub-service -> Optional Variant
    if (subServices.length > 0) {
        if (!requestedSubId || requestedSubId === 'base') {
            return {
                error: `Please select a specific service option for "${service.title}".`,
                code: 'SUB_SERVICE_REQUIRED',
            };
        }
        const sub = subServices.find(
            (s) =>
                (s._id && String(s._id) === requestedSubId) ||
                String(s.slug || '').toLowerCase() === requestedSubId.toLowerCase()
        );
        if (!sub) {
            return {
                error: `Selected sub-service is no longer available under "${service.title}".`,
                code: 'SUB_SERVICE_NOT_FOUND',
            };
        }
        if (sub.isActive === false || sub.isAvailable === false) {
            return {
                error: `"${sub.title}" is currently unavailable.`,
                code: 'SUB_SERVICE_UNAVAILABLE',
            };
        }

        const nestedVariants = Array.isArray(sub.variants) ? sub.variants : [];
        if (nestedVariants.length > 0) {
            if (!requestedId || requestedId === 'base') {
                return {
                    error: `Please select an option for "${sub.title}".`,
                    code: 'VARIANT_REQUIRED',
                };
            }
            const variant = nestedVariants.find(
                (v) =>
                    (v._id && String(v._id) === requestedId) ||
                    String(v.slug || '').toLowerCase() === requestedId.toLowerCase() ||
                    String(v.title || v.name || '').trim().toLowerCase() === requestedId.toLowerCase()
            );
            if (!variant) {
                return {
                    error: `Selected option is no longer available for "${sub.title}".`,
                    code: 'VARIANT_NOT_FOUND',
                };
            }
            const unitPrice = resolveItemMoney(variant);
            if (unitPrice === null || variant.isActive === false || variant.isAvailable === false) {
                return {
                    error: `"${variant.title || variant.name}" is currently unavailable.`,
                    code: 'VARIANT_UNAVAILABLE',
                };
            }
            const maxQty = Number.isInteger(Number(variant.maxQuantity))
                ? Math.min(Math.max(Number(variant.maxQuantity), 1), MAX_ALLOWED_QUANTITY)
                : DEFAULT_MAX_QUANTITY;
            const leafTitle = String(variant.title || variant.name).trim();
            return {
                option: {
                    subServiceId: String(sub._id || sub.slug),
                    subServiceTitle: String(sub.title || '').trim(),
                    variantId: String(variant._id || variant.slug || leafTitle),
                    variantTitle: leafTitle,
                    variantName: leafTitle,
                    leafName: leafTitle,
                    image: String(variant.image || '').trim(),
                    secondaryImage: String(variant.secondaryImage || '').trim(),
                    unitPrice,
                    currency,
                    duration: variant.duration || (variant.durationMinutes ? `${variant.durationMinutes} min` : '') || sub.duration || (sub.durationMinutes ? `${sub.durationMinutes} min` : ''),
                    maxQuantity: maxQty,
                    isAvailable: true,
                },
            };
        }

        const subPrice = resolveItemMoney(sub);
        if (subPrice === null) {
            return {
                error: `"${sub.title}" does not have a configured price yet.`,
                code: 'PRICE_UNAVAILABLE',
            };
        }
        const maxQty = Number.isInteger(Number(sub.maxQuantity))
            ? Math.min(Math.max(Number(sub.maxQuantity), 1), MAX_ALLOWED_QUANTITY)
            : DEFAULT_MAX_QUANTITY;
        const subTitle = String(sub.title || '').trim();

        return {
            option: {
                subServiceId: String(sub._id || sub.slug),
                subServiceTitle: subTitle,
                variantId: requestedId && requestedId !== 'base' ? requestedId : 'base',
                variantTitle: '',
                variantName: subTitle,
                leafName: subTitle,
                image: String(sub.image || '').trim(),
                secondaryImage: String(sub.secondaryImage || '').trim(),
                unitPrice: subPrice,
                currency,
                duration: sub.duration || (sub.durationMinutes ? `${sub.durationMinutes} min` : ''),
                maxQuantity: maxQty,
                isAvailable: true,
            },
        };
    }

    const variants = Array.isArray(service.variants) ? service.variants : [];
    const plans = Array.isArray(service.plans) ? service.plans : [];

    if (variants.length > 0) {
        if (!requestedId || requestedId === 'base') {
            return {
                error: `Please select a specific option for "${service.title}"`,
                code: 'VARIANT_REQUIRED',
            };
        }
        const match = variants.find(
            (v) =>
                (v._id && String(v._id) === requestedId) ||
                String(v.name || v.title || '').trim().toLowerCase() === requestedId.toLowerCase()
        );
        if (!match) {
            return {
                error: `Selected option is no longer available for "${service.title}"`,
                code: 'VARIANT_NOT_FOUND',
            };
        }
        if (match.isActive === false || match.isAvailable === false) {
            return {
                error: `"${match.title || match.name}" is currently unavailable.`,
                code: 'VARIANT_UNAVAILABLE',
            };
        }
        const maxQty = Number.isInteger(Number(match.maxQuantity))
            ? Math.min(Math.max(Number(match.maxQuantity), 1), MAX_ALLOWED_QUANTITY)
            : DEFAULT_MAX_QUANTITY;

        const leafTitle = String(match.title || match.name).trim();
        return {
            option: {
                subServiceId: '',
                subServiceTitle: '',
                variantId: match._id ? String(match._id) : match.name,
                variantTitle: leafTitle,
                variantName: leafTitle,
                leafName: leafTitle,
                image: String(match.image || '').trim(),
                secondaryImage: String(match.secondaryImage || '').trim(),
                unitPrice: roundMoney(resolveItemMoney(match) ?? 0),
                currency,
                duration: match.duration || service.duration || '',
                maxQuantity: maxQty,
                isAvailable: match.isAvailable !== false && match.isActive !== false,
            },
        };
    }

    if (plans.length > 0) {
        if (!requestedId || requestedId === 'base') {
            const fallbackPlan = plans[0];
            const planTitle = String(fallbackPlan.name || 'Standard').trim();
            return {
                option: {
                    subServiceId: '',
                    subServiceTitle: '',
                    variantId: fallbackPlan._id ? String(fallbackPlan._id) : `plan:0`,
                    variantTitle: planTitle,
                    variantName: planTitle,
                    leafName: planTitle,
                    unitPrice: roundMoney(fallbackPlan.price || 0),
                    currency,
                    duration: fallbackPlan.deliveryTime || service.duration || '',
                    maxQuantity: DEFAULT_MAX_QUANTITY,
                    isAvailable: true,
                },
            };
        }

        const planIndex = plans.findIndex(
            (p, idx) =>
                (p._id && String(p._id) === requestedId) ||
                `plan:${idx}` === requestedId ||
                String(p.name || '').trim().toLowerCase() === requestedId.toLowerCase()
        );
        if (planIndex === -1) {
            return {
                error: `Selected package is no longer available for "${service.title}"`,
                code: 'VARIANT_NOT_FOUND',
            };
        }
        const plan = plans[planIndex];
        const planTitle = String(plan.name || `Option ${planIndex + 1}`).trim();
        return {
            option: {
                subServiceId: '',
                subServiceTitle: '',
                variantId: plan._id ? String(plan._id) : `plan:${planIndex}`,
                variantTitle: planTitle,
                variantName: planTitle,
                leafName: planTitle,
                unitPrice: roundMoney(plan.price || 0),
                currency,
                duration: plan.deliveryTime || service.duration || '',
                maxQuantity: DEFAULT_MAX_QUANTITY,
                isAvailable: true,
            },
        };
    }

    return {
        option: {
            subServiceId: '',
            subServiceTitle: '',
            variantId: 'base',
            variantTitle: '',
            variantName: service.priceType === 'hourly' ? 'Standard (per hr)' : 'Standard service',
            leafName: String(service.title || '').trim(),
            image: String(service.images?.[0] || '').trim(),
            secondaryImage: String(service.secondaryImage || service.images?.[1] || '').trim(),
            unitPrice: getBaseServicePrice(service),
            currency,
            duration: service.duration || '',
            maxQuantity: DEFAULT_MAX_QUANTITY,
            isAvailable: true,
        },
    };
};

export const normalizeRequestedItems = (body = {}) => {
    if (Array.isArray(body.items) && body.items.length > 0) {
        return body.items.map((item) => ({
            serviceId: String(item.serviceGroupId || item.serviceId || item.service || '').trim(),
            serviceGroupId: String(item.serviceGroupId || item.serviceId || item.service || '').trim(),
            subServiceId: item.subServiceId !== undefined && item.subServiceId !== null ? String(item.subServiceId).trim() : '',
            variantId: item.variantId !== undefined && item.variantId !== null ? String(item.variantId).trim() : '',
            categoryId: String(item.categoryId || '').trim(),
            providerId: String(item.providerId || '').trim(),
            isConsultation: Boolean(item.isConsultation),
            pricingBasis: String(item.pricingBasis || '').trim(),
            quantity: Number(item.quantity),
            expectedUnitPrice: item.unitPrice !== undefined ? Number(item.unitPrice) : undefined,
        }));
    }

    if (body.serviceId || body.serviceGroupId) {
        const sid = String(body.serviceGroupId || body.serviceId).trim();
        return [
            {
                serviceId: sid,
                serviceGroupId: sid,
                subServiceId: String(body.subServiceId || '').trim(),
                variantId: String(body.variantId || body.planName || '').trim(),
                categoryId: String(body.categoryId || '').trim(),
                quantity: body.quantity !== undefined ? Number(body.quantity) : 1,
                expectedUnitPrice: body.unitPrice !== undefined ? Number(body.unitPrice) : undefined,
            },
        ];
    }

    return [];
};

export const computeAuthoritativeQuote = ({
    requestedItems,
    servicesById,
    expectedTotal,
    expectedItems,
    billingRules = null,
    paymentMethod = 'cash_on_delivery',
    discountPaise = 0,
    address = null,
}) => {
    if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
        return {
            error: 'Please select at least one service item to book.',
            statusCode: 400,
            code: 'EMPTY_ITEMS',
        };
    }

    const mergedMap = new Map();
    const changes = [];
    const providerSet = new Set();
    const categorySet = new Set();

    for (const raw of requestedItems) {
        const serviceId = String(raw.serviceId || '').trim();
        const qty = Number(raw.quantity);

        if (!serviceId) {
            return { error: 'Each item must include a valid serviceId.', statusCode: 400, code: 'INVALID_SERVICE' };
        }
        if (!Number.isInteger(qty) || qty < 1) {
            return { error: 'Item quantity must be a whole number of at least 1.', statusCode: 400, code: 'INVALID_QUANTITY' };
        }

        const service = servicesById.get(serviceId);
        if (!service) {
            changes.push({
                type: 'unavailable',
                serviceId,
                variantId: raw.variantId || 'base',
                message: 'This service is no longer available.',
            });
            continue;
        }

        if (
            service.isActive === false ||
            service.isApproved === false ||
            service.isDeleted === true ||
            (service.categoryId && typeof service.categoryId === 'object' && service.categoryId.isActive === false)
        ) {
            changes.push({
                type: 'unavailable',
                serviceId,
                serviceTitle: service.title,
                variantId: raw.variantId || 'base',
                message: `"${service.title}" is currently unavailable for booking.`,
            });
            continue;
        }

        const resolved = resolveServiceOption(service, raw.variantId, raw.subServiceId);
        if (resolved.error) {
            changes.push({
                type: 'unavailable',
                serviceId,
                serviceGroupId: serviceId,
                subServiceId: raw.subServiceId || '',
                serviceTitle: service.title,
                variantId: raw.variantId || 'base',
                code: resolved.code,
                message: resolved.error,
            });
            continue;
        }

        const { option } = resolved;
        if (!option.isAvailable) {
            changes.push({
                type: 'unavailable',
                serviceId,
                serviceGroupId: serviceId,
                subServiceId: option.subServiceId || raw.subServiceId || '',
                serviceTitle: service.title,
                variantId: option.variantId,
                variantName: option.variantName,
                message: `"${option.variantName}" for "${service.title}" is currently unavailable.`,
            });
            continue;
        }

        const providerId = String(service.provider?._id || service.provider || '');
        if (!providerId) {
            return { error: `Service "${service.title}" has no assigned provider.`, statusCode: 400, code: 'MISSING_PROVIDER' };
        }
        providerSet.add(providerId);

        const resolvedSubId = option.subServiceId || '';
        const lineKey = resolvedSubId
            ? `${serviceId}::${resolvedSubId}::${option.variantId}`
            : `${serviceId}::${option.variantId}`;
        const existing = mergedMap.get(lineKey);
        const nextQty = (existing ? existing.quantity : 0) + qty;

        const leafLabel = resolveItemLeafName(
            {
                leafName: option.leafName,
                variantTitle: option.variantTitle,
                variantName: option.variantName,
                subServiceTitle: option.subServiceTitle,
                serviceTitle: service.title,
            },
            service.title
        );
        if (nextQty > option.maxQuantity) {
            changes.push({
                type: 'quantity_exceeded',
                serviceId,
                serviceGroupId: serviceId,
                subServiceId: resolvedSubId,
                serviceTitle: service.title,
                variantId: option.variantId,
                variantName: option.variantName,
                leafName: leafLabel,
                maxQuantity: option.maxQuantity,
                requestedQuantity: nextQty,
                message: `Maximum ${option.maxQuantity} unit(s) allowed for "${leafLabel}".`,
            });
        }

        const cappedQty = Math.min(nextQty, option.maxQuantity);
        const resolvedCatId = service.categoryId && typeof service.categoryId === 'object'
            ? String(service.categoryId._id || '')
            : String(service.categoryId || raw.categoryId || '');
        const normalizedCatKey = String(service.category || resolvedCatId || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        if (normalizedCatKey) categorySet.add(normalizedCatKey);
        const resolvedCategoryName = String(
            service.category ||
                (service.categoryId && typeof service.categoryId === 'object' ? service.categoryId.name : '') ||
                ''
        ).trim();
        const lineItem = {
            service: serviceId,
            serviceId,
            serviceGroupId: serviceId,
            categoryId: resolvedCatId,
            category: resolvedCategoryName,
            subServiceId: resolvedSubId,
            subServiceTitle: String(option.subServiceTitle || ''),
            serviceTitle: service.title,
            providerId,
            providerName: service.provider?.name || '',
            variantId: option.variantId,
            variantTitle: String(option.variantTitle || ''),
            variantName: option.variantName,
            leafName: leafLabel,
            image: String(option.image || '').trim(),
            secondaryImage: String(option.secondaryImage || '').trim(),
            unitPrice: option.unitPrice,
            quantity: cappedQty,
            lineTotal: roundMoney(option.unitPrice * cappedQty),
            currency: option.currency,
            duration: option.duration,
            isConsultation: Boolean(service.isConsultation),
            pricingBasis: service.isConsultation ? 'per visit' : '',
            maxQuantity: option.maxQuantity,
            isAvailable: true,
        };
        mergedMap.set(lineKey, lineItem);

        if (
            raw.expectedUnitPrice !== undefined &&
            Number.isFinite(raw.expectedUnitPrice) &&
            Math.abs(roundMoney(raw.expectedUnitPrice) - option.unitPrice) > 0.009
        ) {
            changes.push({
                type: 'price_changed',
                serviceId,
                serviceTitle: service.title,
                variantId: option.variantId,
                variantName: option.variantName,
                previousPrice: roundMoney(raw.expectedUnitPrice),
                currentPrice: option.unitPrice,
                message: `Price for "${leafLabel}" updated from ₹${roundMoney(raw.expectedUnitPrice)} to ₹${option.unitPrice}.`,
            });
        }
    }

    if (categorySet.size > 1) {
        return {
            error: 'Only one category can be booked at a time. Please check out one category per booking.',
            statusCode: 400,
            code: 'MIXED_CATEGORIES',
        };
    }

    if (providerSet.size > 1) {
        return {
            error: 'Your booking contains services from multiple providers. Please check out one provider at a time.',
            statusCode: 400,
            code: 'MIXED_PROVIDERS',
        };
    }

    const items = Array.from(mergedMap.values());

    if (Array.isArray(expectedItems)) {
        for (const exp of expectedItems) {
            const subId = String(exp.subServiceId || '').trim();
            const expKey = subId
                ? `${String(exp.serviceGroupId || exp.serviceId || '').trim()}::${subId}::${String(exp.variantId || 'base').trim()}`
                : `${String(exp.serviceGroupId || exp.serviceId || '').trim()}::${String(exp.variantId || 'base').trim()}`;
            const current = mergedMap.get(expKey);
            if (!current) continue;
            if (
                exp.unitPrice !== undefined &&
                Number.isFinite(Number(exp.unitPrice)) &&
                Math.abs(roundMoney(exp.unitPrice) - current.unitPrice) > 0.009
            ) {
                const alreadyFlagged = changes.some(
                    (c) => c.type === 'price_changed' && c.serviceId === current.serviceId && c.variantId === current.variantId
                );
                if (!alreadyFlagged) {
                    changes.push({
                        type: 'price_changed',
                        serviceId: current.serviceId,
                        serviceTitle: current.serviceTitle,
                        variantId: current.variantId,
                        variantName: current.variantName,
                        previousPrice: roundMoney(exp.unitPrice),
                        currentPrice: current.unitPrice,
                        message: `Price for "${current.variantName}" updated from ₹${roundMoney(exp.unitPrice)} to ₹${current.unitPrice}.`,
                    });
                }
            }
        }
    }

    const subtotal = roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0));
    const subtotalPaise = Math.round((subtotal + Number.EPSILON) * 100);

    if (
        !(Array.isArray(billingRules) && billingRules.length > 0 && typeof billingRules._engine === 'function')
    ) {
        return {
            error: 'Billing rates are not configured in the database. Configure Platform Commission (%) and Platform Fee & Tax (%) in Admin → Billing & Statements.',
            code: 'BILLING_CONFIG_MISSING',
            statusCode: 503,
        };
    }

    const billingSnapshot = billingRules._engine(
        {
            catalogSubtotalPaise: subtotalPaise,
            discountPaise: Math.max(0, Math.round(Number(discountPaise || 0))),
            paymentMethod,
            bookingMode: 'FIXED_PRICE',
            context: {
                categoryIds: items.map((i) => i.categoryId).filter(Boolean),
                serviceIds: items.map((i) => i.serviceId).filter(Boolean),
                city: address?.city || 'Lucknow',
                pincode: address?.pincode || address?.zipCode || '',
            },
        },
        billingRules
    );
    const platformFeePaise = billingSnapshot.customerFeesPaise;
    const tax = roundMoney(
        (billingSnapshot.customerExclusiveTaxPaise + billingSnapshot.customerFeesPaise) / 100
    );
    const totalPrice = roundMoney(billingSnapshot.customerTotalPaise / 100);
    const taxRate = billingSnapshot.effectiveTaxRate;
    const feeBreakdown = billingSnapshot.customerFeeBreakdown;

    const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
    const currency = items[0]?.currency || 'INR';
    const providerId = items[0]?.providerId || null;

    if (
        expectedTotal !== undefined &&
        expectedTotal !== null &&
        Number.isFinite(Number(expectedTotal)) &&
        Math.abs(roundMoney(expectedTotal) - totalPrice) > 0.01 &&
        !changes.some((c) => c.type === 'price_changed' || c.type === 'unavailable' || c.type === 'quantity_exceeded')
    ) {
        changes.push({
            type: 'total_changed',
            previousTotal: roundMoney(expectedTotal),
            currentTotal: totalPrice,
            message: `Order total updated from ₹${roundMoney(expectedTotal)} to ₹${totalPrice}.`,
        });
    }

    return {
        quote: {
            providerId,
            currency,
            taxRate,
            items,
            itemCount: items.length,
            totalUnits,
            subtotal,
            platformFeePaise,
            tax,
            feeBreakdown,
            totalPrice,
            ...(billingSnapshot ? { billingSnapshot } : {}),
        },
        changes,
        hasChanges: changes.length > 0,
    };
};
