export const DEFAULT_MAX_QTY = 10;

export const toBulletPoints = (text = '') =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);

export const getCurrencySymbol = (currency = 'INR') => {
  if (currency === 'USD') return '$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  return '₹';
};

export const formatMoney = (amount, currency = 'INR') => {
  const num = Number(amount || 0);
  const symbol = getCurrencySymbol(currency);
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
};

export const getServiceDisplayPrice = (service) => {
  if (!service) return { price: 0, label: 'Price on request', isStartingAt: false };
  if (Array.isArray(service.variants) && service.variants.length > 0) {
    const prices = service.variants
      .filter((v) => v.isAvailable !== false && Number.isFinite(Number(v.price)))
      .map((v) => Number(v.price));
    if (prices.length > 0) {
      return { price: Math.min(...prices), isStartingAt: prices.length > 1 };
    }
  }
  if (Array.isArray(service.plans) && service.plans.length > 0) {
    const prices = service.plans
      .filter((p) => Number.isFinite(Number(p.price)))
      .map((p) => Number(p.price));
    if (prices.length > 0) {
      return { price: Math.min(...prices), isStartingAt: prices.length > 1 };
    }
  }
  if (service.businessType === 'shop') {
    const fee = Number(service.shopDetails?.homeServiceFee || 0);
    return { price: fee, isStartingAt: false };
  }
  return {
    price: Number(service.price || 0),
    isStartingAt: service.priceType === 'starting_at',
  };
};

/**
 * Normalizes backend service variants, plans, or base price into a single
 * reusable option list without inventing fake options or prices.
 */
export const getSelectableOptions = (service) => {
  if (!service) return [];
  const currency = service.currency || 'INR';

  if (Array.isArray(service.variants) && service.variants.length > 0) {
    return service.variants
      .filter((variant) => variant && variant.isActive !== false && variant.isAvailable !== false)
      .map((variant, idx) => ({
        variantId: variant._id ? String(variant._id) : `variant:${idx}:${variant.name}`,
        variantName: variant.name || variant.title,
        description: variant.description || '',
        image: String(variant.image || '').trim(),
        secondaryImage: String(variant.secondaryImage || '').trim(),
        unitPrice: Number(variant.price || 0),
        currency,
        duration: variant.duration || service.duration || '',
        maxQuantity:
          Number.isInteger(Number(variant.maxQuantity)) && Number(variant.maxQuantity) >= 1
            ? Number(variant.maxQuantity)
            : DEFAULT_MAX_QTY,
        isAvailable: true,
        features: [],
        source: 'variant',
      }));
  }

  if (Array.isArray(service.plans) && service.plans.length > 0) {
    return service.plans.map((plan, idx) => {
      const features = Array.isArray(plan.features)
        ? plan.features.flatMap((f) =>
            typeof f === 'string' ? f.split(',').map((s) => s.trim()).filter(Boolean) : []
          )
        : typeof plan.features === 'string'
        ? plan.features.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      return {
        variantId: plan._id ? String(plan._id) : `plan:${idx}`,
        variantName: plan.name || `Option ${idx + 1}`,
        description: plan.description || '',
        unitPrice: Number(plan.price || 0),
        currency,
        duration: plan.deliveryTime || service.duration || '',
        maxQuantity: DEFAULT_MAX_QTY,
        isAvailable: true,
        features,
        source: 'plan',
      };
    });
  }

  const isShop = service.businessType === 'shop';
  const basePrice = isShop
    ? Number(service.shopDetails?.homeServiceFee || 0)
    : Number(service.price || 0);

  if (isShop && !service.shopDetails?.isHomeService && basePrice <= 0) {
    return [];
  }

  return [
    {
      variantId: 'base',
      variantName:
        service.priceType === 'hourly' && !isShop ? 'Standard service (per hr)' : 'Standard service',
      description: isShop ? 'On-site home visit service fee' : '',
      image: String(service.images?.[0]?.url || service.images?.[0] || '').trim(),
      secondaryImage: String(service.secondaryImage || service.images?.[1]?.url || service.images?.[1] || '').trim(),
      unitPrice: basePrice,
      currency,
      duration: service.duration || '',
      maxQuantity: DEFAULT_MAX_QTY,
      isAvailable: true,
      features: [],
      source: 'base',
    },
  ];
};
