import { useEffect, useState, useCallback, useMemo } from 'react';
import api from '../utils/api';
import useCartStore, { computeCartSummary } from '../store/useCartStore';
import { formatCustomerFeeLines } from '../utils/billingLabels';

const CACHE_TTL_MS = 5 * 1000;
const DEBOUNCE_MS = 120;

// Module-level cache & in-flight deduplication shared by CartSummary, CartDrawer, MobileCartBar
const quoteCache = new Map(); // key -> { quote, changes, fetchedAt }
const inFlight = new Map(); // key -> Promise<{ quote, changes }>
const listeners = new Set();

const emit = () => {
  for (const fn of listeners) fn();
};

export const buildCartQuoteKey = (items = []) => {
  if (!Array.isArray(items) || items.length === 0) return '';
  return JSON.stringify(
    items.map((item) => [
      String(item.serviceGroupId || item.serviceId || ''),
      String(item.subServiceId || ''),
      String(item.variantId || 'base'),
      Math.max(0, Number(item.quantity || 0)),
    ])
  );
};

export const formatPlatformFeeLabel = () => 'Platform Fee & Tax';

export const getFeeBreakdownLines = (quote, fallbackTax = null) => {
  const lines = formatCustomerFeeLines(quote?.feeBreakdown);
  if (lines.length > 0) return lines;
  if (fallbackTax !== null && fallbackTax !== undefined) {
    return [
      {
        key: 'platform-fee',
        label: formatPlatformFeeLabel(),
        amount: Math.round((Number(fallbackTax) + Number.EPSILON) * 100) / 100,
      },
    ];
  }
  return [];
};

export const computeCartDisplayTotals = (summary, quote) => {
  const subtotal = quote ? Number(quote.subtotal ?? summary.subtotal) : Number(summary.subtotal || 0);
  const tax = quote && Number.isFinite(Number(quote.tax)) ? Number(quote.tax) : null;
  const totalPrice =
    quote && Number.isFinite(Number(quote.totalPrice))
      ? Number(quote.totalPrice)
      : subtotal;
  return {
    subtotal: Math.round((subtotal + Number.EPSILON) * 100) / 100,
    tax: tax !== null ? Math.round((tax + Number.EPSILON) * 100) / 100 : null,
    totalPrice: Math.round((totalPrice + Number.EPSILON) * 100) / 100,
    hasServerQuote: Boolean(quote),
  };
};

const fetchQuoteForItems = async (key, items, { force = false } = {}) => {
  const cached = quoteCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached;
  }
  if (!force && inFlight.has(key)) {
    return inFlight.get(key);
  }

  const payload = {
    items: items.map((item) => ({
      categoryId: item.categoryId || '',
      serviceGroupId: item.serviceGroupId || item.serviceId,
      serviceId: item.serviceId,
      subServiceId: item.subServiceId || '',
      variantId: item.variantId,
      providerId: item.providerId || '',
      isConsultation: Boolean(item.isConsultation),
      pricingBasis: item.pricingBasis || '',
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
  };

  const promise = api
    .post('/api/bookings/quote', payload)
    .then(({ data }) => {
      const entry = {
        quote: data?.quote || null,
        changes: Array.isArray(data?.changes) ? data.changes : [],
        hasChanges: Boolean(data?.hasChanges),
        fetchedAt: Date.now(),
        error: '',
      };
      quoteCache.set(key, entry);
      if (entry.hasChanges && entry.quote) {
        useCartStore.getState().syncQuoteChanges(entry.quote, entry.changes);
      }
      emit();
      return entry;
    })
    .catch((err) => {
      const errorCode = err?.response?.data?.code || '';
      if (err?.response?.status === 409 && errorCode === 'ACTIVE_BOOKING_EXISTS') {
        useCartStore.getState().setCartLocked(true);
        quoteCache.delete(key);
        const entry = {
          quote: null,
          changes: [],
          hasChanges: false,
          fetchedAt: Date.now(),
          error: '',
          errorCode,
          cartLocked: true,
        };
        emit();
        return entry;
      }
      const errorMsg = err?.response?.data?.message || 'Unable to verify platform fee right now.';
      const entry = {
        quote: null,
        changes: [],
        hasChanges: false,
        fetchedAt: Date.now(),
        error: errorMsg,
        errorCode,
        cartLocked: false,
      };
      quoteCache.set(key, entry);
      emit();
      return entry;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
};

/**
 * Fetches and caches the authoritative server quote (subtotal, live platform fee %,
 * and total payable) for the current cart so Cart, CartDrawer, MobileCartBar, and
 * Checkout always display identical server-verified totals.
 */
const useCartQuote = ({ enabled = true, itemsOverride = null } = {}) => {
  const storeItems = useCartStore((s) => s.items);
  const cartLocked = useCartStore((s) => s.cartLocked);
  const items = itemsOverride || storeItems;
  const summary = useMemo(() => computeCartSummary(items), [items]);

  const canQuote =
    enabled &&
    !cartLocked &&
    summary.itemCount > 0 &&
    !summary.hasMultipleCategories &&
    !summary.hasMultipleProviders;

  const key = canQuote ? buildCartQuoteKey(items) : '';
  const [, bump] = useState(0);

  useEffect(() => {
    const onUpdate = () => bump((n) => n + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  useEffect(() => {
    if (!canQuote || !key) return undefined;
    const cached = quoteCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return undefined;
    }
    const timer = setTimeout(() => {
      fetchQuoteForItems(key, items);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // Intentionally keyed on item identities & quantities only so syncing updated unitPrice doesn't loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, key]);

  const refreshQuote = useCallback(() => {
    if (!canQuote || !key) return Promise.resolve(null);
    return fetchQuoteForItems(key, items, { force: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, key]);

  useEffect(() => {
    if (!canQuote || !key) return undefined;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      fetchQuoteForItems(key, items, { force: true });
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, key]);

  const cached = key ? quoteCache.get(key) : null;
  const loading = Boolean(canQuote && !cached?.quote && !cached?.error);

  return {
    quote: canQuote ? cached?.quote || null : null,
    changes: canQuote ? cached?.changes || [] : [],
    error: canQuote ? cached?.error || '' : '',
    errorCode: canQuote ? cached?.errorCode || '' : '',
    loading,
    refreshQuote,
  };
};

export default useCartQuote;
