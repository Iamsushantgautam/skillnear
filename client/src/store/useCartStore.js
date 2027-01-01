import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { buildItemImagePayload } from '../utils/serviceImages';
import toast from 'react-hot-toast';
import { CART_LOCKED_MESSAGE } from '../utils/bookingStatus.js';

const AUTH_STORAGE_KEY = 'skillnear-auth-storage';
const CART_STORAGE_KEY = 'skillnear-cart-storage';
const ACTIVE_BOOKING_STORAGE_KEY = 'skillnear-active-booking-id';
const DEVICE_ID_STORAGE_KEY = 'skillnear-device-id';

const readAuthContext = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return { token: '', userId: '' };
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return { token: '', userId: '' };
    const user = JSON.parse(raw)?.state?.user;
    return {
      token: String(user?.token || ''),
      userId: String(user?._id || ''),
    };
  } catch {
    return { token: '', userId: '' };
  }
};

const getOrCreateDeviceId = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    let id = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
};

const loadApiClient = async () => {
  const mod = await import('../utils/api.js');
  return mod.default;
};

let syncInFlight = null;
let mutationSeq = 0;

export const getLineKey = (serviceId, variantId = 'base', subServiceId = '') => {
  const s = String(serviceId || '').trim();
  const sub = String(subServiceId || '').trim();
  const v = String(variantId || 'base').trim();
  if (sub && sub !== 'base') return `${s}::${sub}::${v}`;
  return `${s}::${v}`;
};

export const normalizeCategoryKey = (category = '') =>
  String(category || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const computeCartSummary = (items = []) => {
  const safeItems = Array.isArray(items) ? items : [];
  let itemCount = 0;
  let unitCount = 0;
  let subtotal = 0;
  const providerMap = new Map();
  const categoryKeySet = new Set();
  const categoryLabelList = [];

  for (const item of safeItems) {
    const qty = Math.max(0, Number(item.quantity || 0));
    if (qty <= 0) continue;
    itemCount += 1;
    unitCount += qty;
    subtotal += Number(item.unitPrice || 0) * qty;
    if (item.providerId) {
      providerMap.set(String(item.providerId), item.providerName || 'Provider');
    }
    const catKey = normalizeCategoryKey(item.category || item.categoryId || '');
    if (catKey) {
      if (!categoryKeySet.has(catKey)) {
        categoryKeySet.add(catKey);
        categoryLabelList.push(item.category || item.categoryId);
      }
    }
  }

  subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
  const providerIds = Array.from(providerMap.keys());
  const hasMultipleProviders = providerIds.length > 1;
  const hasMultipleCategories = categoryKeySet.size > 1;
  const currency = safeItems[0]?.currency || 'INR';

  return {
    itemCount,
    unitCount,
    subtotal,
    currency,
    providerIds,
    hasMultipleProviders,
    hasMultipleCategories,
    providerName: providerIds.length === 1 ? providerMap.get(providerIds[0]) : null,
    activeCategory: categoryKeySet.size === 1 ? categoryLabelList[0] : null,
  };
};

/**
 * Pure cart helpers (exported separately for deterministic unit testing).
 * Enforces: only one category per cart (multiple services/sub-services within
 * that same category are allowed). When autoReplaceCategory is true, adding an
 * item from another category removes the previous category automatically and
 * returns `replacedCategory` so the UI informs the user clearly.
 */
export const addOrIncrementCartItem = (
  items,
  payload,
  { allowMixedProviders = false, autoReplaceCategory = false } = {}
) => {
  const serviceId = String(payload.serviceGroupId || payload.serviceId || '').trim();
  const subServiceId = String(payload.subServiceId || '').trim();
  const variantId = String(payload.variantId || 'base').trim();
  if (!serviceId) return { items, error: 'INVALID_SERVICE' };
  if (payload.isAvailable === false) return { items, error: 'UNAVAILABLE' };

  const incomingCategory = String(payload.category || '').trim();
  const incomingCatKey = normalizeCategoryKey(incomingCategory || payload.categoryId || '');
  const existingCatItem = items.find((i) => normalizeCategoryKey(i.category || i.categoryId || ''));
  const existingCategory = existingCatItem ? String(existingCatItem.category || existingCatItem.categoryId || '').trim() : '';
  const existingCatKey = normalizeCategoryKey(existingCategory);

  const isSameCategory = (a, b) => {
    if (!a || !b) return true;
    if (a === b) return true;
    if (a.endsWith('s') && a.slice(0, -1) === b) return true;
    if (b.endsWith('s') && b.slice(0, -1) === a) return true;
    return false;
  };

  let workingItems = items;
  let replacedCategory = null;

  if (existingCatKey && incomingCatKey && !isSameCategory(existingCatKey, incomingCatKey)) {
    if (!autoReplaceCategory) {
      return {
        items,
        error: 'DIFFERENT_CATEGORY',
        existingCategory,
        nextCategory: incomingCategory,
      };
    }
    workingItems = [];
    replacedCategory = existingCategory;
  }

  const maxQuantity = Math.max(1, Number(payload.maxQuantity || 10));
  const incomingProviderId = payload.providerId ? String(payload.providerId) : '';
  const existingProviderIds = [
    ...new Set(workingItems.map((i) => String(i.providerId || '')).filter(Boolean)),
  ];

  if (
    !allowMixedProviders &&
    incomingProviderId &&
    existingProviderIds.length > 0 &&
    !existingProviderIds.includes(incomingProviderId)
  ) {
    return { items: workingItems, error: 'DIFFERENT_PROVIDER', existingProviderIds };
  }

  const key = getLineKey(serviceId, variantId, subServiceId);
  const existingIdx = workingItems.findIndex(
    (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === key
  );
  const addQty = Math.max(1, Math.floor(Number(payload.quantity || 1)));

  if (existingIdx !== -1) {
    const existing = workingItems[existingIdx];
    const nextQty = Math.min(existing.quantity + addQty, maxQuantity);
    if (nextQty === existing.quantity && existing.quantity >= maxQuantity) {
      return { items: workingItems, error: 'MAX_QUANTITY', maxQuantity };
    }
    const updated = workingItems.slice();
    updated[existingIdx] = {
      ...existing,
      unitPrice: Number(payload.unitPrice ?? existing.unitPrice),
      variantName: payload.variantName || existing.variantName,
      subServiceTitle: payload.subServiceTitle ?? existing.subServiceTitle ?? '',
      variantTitle: payload.variantTitle ?? existing.variantTitle ?? '',
      leafName: payload.leafName ?? existing.leafName ?? '',
      category: incomingCategory || existing.category,
      categoryId: String(payload.categoryId || existing.categoryId || ''),
      serviceGroupId: serviceId,
      subServiceId: subServiceId || existing.subServiceId || '',
      selectedLocation: String(payload.selectedLocation || existing.selectedLocation || 'Lucknow'),
      duration: payload.duration ?? existing.duration,
      pricingBasis: payload.pricingBasis ?? existing.pricingBasis ?? '',
      isConsultation: Boolean(payload.isConsultation ?? existing.isConsultation),
      maxQuantity,
      isAvailable: payload.isAvailable !== false,
      quantity: nextQty,
    };
    return { items: updated, error: null, lineKey: key, replacedCategory };
  }

  const nextItem = {
    categoryId: String(payload.categoryId || ''),
    serviceGroupId: serviceId,
    serviceId,
    subServiceId,
    serviceTitle: String(payload.serviceTitle || ''),
    subServiceTitle: String(payload.subServiceTitle || ''),
    variantTitle: String(payload.variantTitle || ''),
    leafName: String(payload.leafName || ''),
    ...buildItemImagePayload(payload),
    category: incomingCategory,
    selectedLocation: String(payload.selectedLocation || 'Lucknow'),
    providerId: incomingProviderId,
    providerName: String(payload.providerName || ''),
    variantId,
    variantName: String(payload.variantName || 'Standard service'),
    unitPrice: Math.max(0, Number(payload.unitPrice || 0)),
    currency: String(payload.currency || 'INR'),
    duration: String(payload.duration || ''),
    pricingBasis: String(payload.pricingBasis || ''),
    isConsultation: Boolean(payload.isConsultation),
    maxQuantity,
    isAvailable: true,
    quantity: Math.min(addQty, maxQuantity),
  };

  return { items: [...workingItems, nextItem], error: null, lineKey: key, replacedCategory };
};

export const updateCartItemQuantity = (items, lineKey, nextQty) => {
  const qty = Math.floor(Number(nextQty));
  if (!Number.isFinite(qty) || qty <= 0) {
    return items.filter((i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) !== lineKey);
  }
  return items.map((item) => {
    if (getLineKey(item.serviceId, item.variantId, item.subServiceId) !== lineKey) return item;
    const maxQty = Math.max(1, Number(item.maxQuantity || 10));
    return {
      ...item,
      quantity: Math.min(qty, maxQty),
    };
  });
};

export const applyQuoteToCart = (items, quote, changes = []) => {
  const unavailableKeys = new Set(
    changes
      .filter((c) => c.type === 'unavailable')
      .map((c) => getLineKey(c.serviceGroupId || c.serviceId, c.variantId, c.subServiceId))
  );
  const quoteMap = new Map(
    (quote?.items || []).map((q) => [getLineKey(q.serviceGroupId || q.serviceId, q.variantId, q.subServiceId), q])
  );

  return items.map((item) => {
    const key = getLineKey(item.serviceId, item.variantId, item.subServiceId);
    if (unavailableKeys.has(key)) {
      return { ...item, isAvailable: false };
    }
    const q = quoteMap.get(key);
    if (!q) return item;
    return {
      ...item,
      unitPrice: Number(q.unitPrice),
      variantName: q.variantName || item.variantName,
      subServiceTitle: q.subServiceTitle ?? item.subServiceTitle ?? '',
      variantTitle: q.variantTitle ?? item.variantTitle ?? '',
      leafName: q.leafName || item.leafName || '',
      category: q.category || item.category || '',
      duration: q.duration ?? item.duration,
      maxQuantity: Number(q.maxQuantity || item.maxQuantity || 10),
      quantity: Math.min(item.quantity, Number(q.maxQuantity || item.maxQuantity || 10)),
      currency: q.currency || item.currency || 'INR',
      isAvailable: q.isAvailable !== false,
    };
  });
};

export const resolveConflictDisplayLabels = (payload = {}, existingCategory = '', nextCategory = '') => ({
  currentCategory: String(existingCategory || 'your current category').trim() || 'your current category',
  newCategory: String(nextCategory || payload?.category || 'this category').trim() || 'this category',
  selectedItemName: String(
    payload?.leafName ||
      payload?.variantTitle ||
      payload?.variantName ||
      payload?.subServiceTitle ||
      payload?.serviceTitle ||
      'this service'
  ).trim() || 'this service',
  payload,
});

const makeCartLockedResult = (items) => ({
  items,
  error: 'CART_LOCKED',
  message: CART_LOCKED_MESSAGE,
});

const useCartStore = create(
  persist(
    (set, get) => {
      const runServerMutation = async (requestFn, { prevItems, prevVersion, seq, conflictPayload = null }) => {
        const { token, userId } = readAuthContext();
        if (!token || !userId) return;
        const deviceId = getOrCreateDeviceId();
        try {
          const api = await loadApiClient();
          const { data } = await requestFn(api, deviceId ? { 'X-Device-Id': deviceId } : {});
          if (data && Array.isArray(data.items)) {
            get().applyServerCart(data, { userId });
          }
        } catch (err) {
          const latestAuth = readAuthContext();
          if (latestAuth.userId !== userId) return; // Account switched mid-request

          const isOffline =
            (typeof navigator !== 'undefined' && !navigator.onLine) || !err?.response;
          const status = err?.response?.status;
          const code = err?.response?.data?.code || '';
          const msg =
            err?.response?.data?.message ||
            (isOffline
              ? "You're offline — cart change was not saved."
              : 'Could not sync cart change. Restoring latest server cart.');

          if (status === 409 && code === 'ACTIVE_BOOKING_EXISTS') {
            set({ cartLocked: true, syncStatus: 'synced', lastSyncError: msg });
            toast.error(msg, { id: 'cart-lock-err' });
            get().syncFromServer();
            return;
          }

          // Cross-device stale cart conflict: restore server cart and show Replace Cart modal (no conflict toast)
          if (status === 409 && code === 'DIFFERENT_CATEGORY' && conflictPayload) {
            if (err?.response?.data?.cart && Array.isArray(err.response.data.cart.items)) {
              get().applyServerCart(err.response.data.cart, { force: true, userId });
            } else if (seq === mutationSeq) {
              set({ items: prevItems, version: prevVersion });
              get().syncFromServer();
            }
            const existingCat = err.response.data.existingCategory || '';
            const nextCat = err.response.data.nextCategory || conflictPayload.category || '';
            set({
              replacePrompt: resolveConflictDisplayLabels(conflictPayload, existingCat, nextCat),
            });
            return;
          }

          if (err?.response?.data?.cart && Array.isArray(err.response.data.cart.items)) {
            get().applyServerCart(err.response.data.cart, { force: true, userId });
            toast.error(msg, { id: 'cart-sync-err' });
            return;
          }

          // Only rollback if no newer local mutation superseded this request
          if (seq === mutationSeq) {
            set({
              items: prevItems,
              version: prevVersion,
              syncStatus: isOffline ? 'offline' : 'error',
              lastSyncError: msg,
            });
          }
          toast.error(msg, { id: isOffline ? 'cart-offline-err' : 'cart-sync-err' });
          if (!isOffline) {
            get().syncFromServer();
          }
        }
      };

      return {
        items: [],
        version: 0,
        hydratedForUserId: '',
        syncStatus: 'idle',
        lastSyncError: '',
        isDrawerOpen: false,
        cartLocked: false,
        replacePrompt: null,
        replacingCart: false,

        openReplacePrompt: (promptData) => {
          if (!promptData?.payload) return;
          set({
            replacePrompt: resolveConflictDisplayLabels(
              promptData.payload,
              promptData.currentCategory || promptData.existingCategory,
              promptData.newCategory || promptData.nextCategory
            ),
          });
        },

        closeReplacePrompt: () => {
          if (get().replacingCart) return;
          set({ replacePrompt: null });
        },

        confirmReplaceCart: async () => {
          const state = get();
          if (state.replacingCart || !state.replacePrompt?.payload) {
            return { ok: false };
          }
          if (state.cartLocked) {
            set({ replacePrompt: null });
            toast.error(CART_LOCKED_MESSAGE, { id: 'cart-lock-err' });
            return { ok: false, error: 'CART_LOCKED' };
          }

          const payload = state.replacePrompt.payload;
          const { token, userId } = readAuthContext();

          // Authenticated flow: replace atomically server-first so existing cart stays intact on any failure
          if (token && userId) {
            set({ replacingCart: true });
            const deviceId = getOrCreateDeviceId();
            try {
              const api = await loadApiClient();
              const headers = deviceId ? { 'X-Device-Id': deviceId } : {};
              const { data } = await api.post(
                '/api/cart/replace',
                {
                  categoryId: payload.categoryId || '',
                  serviceGroupId: payload.serviceGroupId || payload.serviceId,
                  serviceId: payload.serviceId,
                  subServiceId: payload.subServiceId || '',
                  serviceImage: payload.serviceImage || '',
                  selectedLocation: payload.selectedLocation || 'Lucknow',
                  providerId: payload.providerId || '',
                  isConsultation: Boolean(payload.isConsultation),
                  pricingBasis: payload.pricingBasis || '',
                  variantId: payload.variantId || 'base',
                  quantity: Math.max(1, Math.floor(Number(payload.quantity || 1))),
                },
                { headers }
              );
              const latestAuth = readAuthContext();
              if (latestAuth.userId !== userId) {
                set({ replacingCart: false, replacePrompt: null });
                return { ok: false };
              }
              if (data && Array.isArray(data.items)) {
                mutationSeq += 1;
                get().applyServerCart(data, { force: true, userId });
              }
              set({ replacingCart: false, replacePrompt: null });
              return { ok: true };
            } catch (err) {
              const status = err?.response?.status;
              const code = err?.response?.data?.code || '';
              const isOffline =
                (typeof navigator !== 'undefined' && !navigator.onLine) || !err?.response;
              const msg =
                err?.response?.data?.message ||
                (isOffline
                  ? "You're offline — could not replace your cart."
                  : 'Could not replace your cart items. Your existing cart was kept.');

              if (status === 409 && code === 'ACTIVE_BOOKING_EXISTS') {
                set({ cartLocked: true, replacingCart: false, replacePrompt: null });
                toast.error(msg, { id: 'cart-lock-err' });
                get().syncFromServer();
                return { ok: false, error: code };
              }

              // Keep existing cart untouched; refresh if server attached latest cart
              if (err?.response?.data?.cart && Array.isArray(err.response.data.cart.items)) {
                get().applyServerCart(err.response.data.cart, { force: true, userId });
              }
              set({ replacingCart: false, lastSyncError: msg });
              toast.error(msg, { id: 'cart-replace-err' });
              return { ok: false, error: code || 'REPLACE_FAILED' };
            }
          }

          // Guest cart: validate new item before replacing existing items
          const result = addOrIncrementCartItem([], payload);
          if (result.error) {
            toast.error('This item could not be added. Your existing cart was kept.', {
              id: 'cart-replace-err',
            });
            set({ replacePrompt: null });
            return { ok: false, error: result.error };
          }
          set({ items: result.items, replacePrompt: null });
          return { ok: true };
        },

        setCartLocked: (locked) => {
          const next = Boolean(locked);
          if (get().cartLocked !== next) {
            set({ cartLocked: next });
          }
        },

        applyServerCart: (payload, { force = false, userId = '' } = {}) => {
          if (!payload || !Array.isArray(payload.items)) return false;
          const current = get();
          const auth = readAuthContext();
          const targetUserId = String(userId || payload.userId || auth.userId || '');
          if (payload.userId && auth.userId && String(payload.userId) !== auth.userId) {
            return false; // Never apply another user's cart
          }
          const incomingVersion = Number(payload.version ?? 0);
          const isDifferentAccount =
            targetUserId && current.hydratedForUserId && current.hydratedForUserId !== targetUserId;
          if (!force && !isDifferentAccount && incomingVersion < Number(current.version || 0)) {
            return false; // Ignore stale out-of-order response
          }
          set({
            items: payload.items,
            version: incomingVersion,
            hydratedForUserId: targetUserId,
            syncStatus: 'synced',
            lastSyncError: '',
            ...(typeof payload.cartLocked === 'boolean' ? { cartLocked: payload.cartLocked } : {}),
          });
          return true;
        },

        syncFromServer: async ({ force = false } = {}) => {
          const { token, userId } = readAuthContext();
          if (!token || !userId) return null;
          if (!force && syncInFlight) return syncInFlight;

          const isAccountMismatch =
            get().hydratedForUserId && get().hydratedForUserId !== userId;
          if (isAccountMismatch) {
            set({ items: [], version: 0, hydratedForUserId: userId });
          }
          set({ syncStatus: 'syncing' });

          const task = (async () => {
            try {
              const api = await loadApiClient();
              const { data } = await api.get(`/api/cart?_ts=${Date.now()}`, {
                headers: { 'Cache-Control': 'no-store' },
              });
              const latestAuth = readAuthContext();
              if (latestAuth.userId !== userId) return null;
              get().applyServerCart(data, { force: force || isAccountMismatch, userId });
              return data;
            } catch (err) {
              const latestAuth = readAuthContext();
              if (latestAuth.userId !== userId) return null;
              const isOffline =
                (typeof navigator !== 'undefined' && !navigator.onLine) || !err?.response;
              set({
                syncStatus: isOffline ? 'offline' : 'error',
                lastSyncError: err?.response?.data?.message || 'Unable to sync cart.',
              });
              return null;
            } finally {
              syncInFlight = null;
            }
          })();

          syncInFlight = task;
          return task;
        },

        resetForAccountSwitch: () => {
          syncInFlight = null;
          mutationSeq += 1;
          set({
            items: [],
            version: 0,
            hydratedForUserId: '',
            syncStatus: 'idle',
            lastSyncError: '',
            isDrawerOpen: false,
            cartLocked: false,
            replacePrompt: null,
            replacingCart: false,
          });
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.removeItem(CART_STORAGE_KEY);
              window.localStorage.removeItem(ACTIVE_BOOKING_STORAGE_KEY);
            }
          } catch {
            /* ignore storage errors */
          }
        },

        openDrawer: () => set({ isDrawerOpen: true }),
        closeDrawer: () => set({ isDrawerOpen: false }),
        toggleDrawer: () => set((s) => ({ isDrawerOpen: !s.isDrawerOpen })),

        addItem: (payload, options = {}) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const result = addOrIncrementCartItem(prevItems, payload, {
            autoReplaceCategory: false,
            ...options,
          });
          if (result.error === 'DIFFERENT_CATEGORY' && !options.suppressReplaceModal) {
            set({
              replacePrompt: resolveConflictDisplayLabels(
                payload,
                result.existingCategory,
                result.nextCategory
              ),
            });
            return result;
          }
          if (!result.error) {
            set({ items: result.items });
            const { token } = readAuthContext();
            if (token) {
              const seq = ++mutationSeq;
              runServerMutation(
                (api, headers) =>
                  api.post(
                    '/api/cart/items',
                    {
                      categoryId: payload.categoryId || '',
                      serviceGroupId: payload.serviceGroupId || payload.serviceId,
                      serviceId: payload.serviceId,
                      subServiceId: payload.subServiceId || '',
                      serviceImage: payload.serviceImage || '',
                      selectedLocation: payload.selectedLocation || 'Lucknow',
                      providerId: payload.providerId || '',
                      isConsultation: Boolean(payload.isConsultation),
                      pricingBasis: payload.pricingBasis || '',
                      variantId: payload.variantId || 'base',
                      quantity: Math.max(1, Math.floor(Number(payload.quantity || 1))),
                      autoReplaceCategory: Boolean(options.autoReplaceCategory),
                    },
                    { headers }
                  ),
                {
                  prevItems,
                  prevVersion,
                  seq,
                  conflictPayload: options.suppressReplaceModal ? null : payload,
                }
              );
            }
          }
          return result;
        },

        replaceWithItem: (payload) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const result = addOrIncrementCartItem([], payload);
          if (!result.error) {
            set({ items: result.items });
            const { token } = readAuthContext();
            if (token) {
              const seq = ++mutationSeq;
              runServerMutation(
                (api, headers) =>
                  api.post(
                    '/api/cart/replace',
                    {
                      categoryId: payload.categoryId || '',
                      serviceGroupId: payload.serviceGroupId || payload.serviceId,
                      serviceId: payload.serviceId,
                      subServiceId: payload.subServiceId || '',
                      serviceImage: payload.serviceImage || '',
                      selectedLocation: payload.selectedLocation || 'Lucknow',
                      providerId: payload.providerId || '',
                      isConsultation: Boolean(payload.isConsultation),
                      pricingBasis: payload.pricingBasis || '',
                      variantId: payload.variantId || 'base',
                      quantity: Math.max(1, Math.floor(Number(payload.quantity || 1))),
                    },
                    { headers }
                  ),
                { prevItems, prevVersion, seq }
              );
            }
          }
          return result;
        },

        setItemQuantity: (lineKey, quantity) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const target = prevItems.find(
            (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
          );
          const nextItems = updateCartItemQuantity(prevItems, lineKey, quantity);
          set({ items: nextItems });
          const { token } = readAuthContext();
          if (token && target) {
            const seq = ++mutationSeq;
            runServerMutation(
              (api, headers) =>
                api.put(
                  '/api/cart/items',
                  {
                    serviceGroupId: target.serviceGroupId || target.serviceId,
                    serviceId: target.serviceId,
                    subServiceId: target.subServiceId || '',
                    variantId: target.variantId || 'base',
                    quantity: Math.floor(Number(quantity)),
                  },
                  { headers }
                ),
              { prevItems, prevVersion, seq }
            );
          }
          return { items: nextItems, error: null };
        },

        incrementItem: (lineKey) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const item = prevItems.find(
            (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
          );
          if (!item) return { items: prevItems, error: null };
          const maxQty = Math.min(10, Math.max(1, Number(item.maxQuantity || 10)));
          if (item.quantity >= maxQty) {
            return { items: prevItems, error: 'MAX_QUANTITY', maxQuantity: maxQty };
          }
          const nextQty = item.quantity + 1;
          const nextItems = updateCartItemQuantity(prevItems, lineKey, nextQty);
          set({ items: nextItems });
          const { token } = readAuthContext();
          if (token) {
            const seq = ++mutationSeq;
            runServerMutation(
              (api, headers) =>
                api.put(
                  '/api/cart/items',
                  {
                    serviceGroupId: item.serviceGroupId || item.serviceId,
                    serviceId: item.serviceId,
                    subServiceId: item.subServiceId || '',
                    variantId: item.variantId || 'base',
                    quantity: nextQty,
                  },
                  { headers }
                ),
              { prevItems, prevVersion, seq }
            );
          }
          return { items: nextItems, error: null };
        },

        decrementItem: (lineKey) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const item = prevItems.find(
            (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
          );
          if (!item) return { items: prevItems, error: null };
          const nextQty = item.quantity - 1;
          const nextItems = updateCartItemQuantity(prevItems, lineKey, nextQty);
          set({ items: nextItems });
          const { token } = readAuthContext();
          if (token) {
            const seq = ++mutationSeq;
            runServerMutation(
              (api, headers) =>
                api.put(
                  '/api/cart/items',
                  {
                    serviceGroupId: item.serviceGroupId || item.serviceId,
                    serviceId: item.serviceId,
                    subServiceId: item.subServiceId || '',
                    variantId: item.variantId || 'base',
                    quantity: nextQty,
                  },
                  { headers }
                ),
              { prevItems, prevVersion, seq }
            );
          }
          return { items: nextItems, error: null };
        },

        removeItem: (lineKey) => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          const target = prevItems.find(
            (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) === lineKey
          );
          const nextItems = prevItems.filter(
            (i) => getLineKey(i.serviceId, i.variantId, i.subServiceId) !== lineKey
          );
          set({ items: nextItems });
          const { token } = readAuthContext();
          if (token && target) {
            const seq = ++mutationSeq;
            runServerMutation(
              (api, headers) =>
                api.delete('/api/cart/items', {
                  headers,
                  data: {
                    serviceGroupId: target.serviceGroupId || target.serviceId,
                    serviceId: target.serviceId,
                    subServiceId: target.subServiceId || '',
                    variantId: target.variantId || 'base',
                  },
                }),
              { prevItems, prevVersion, seq }
            );
          }
          return { items: nextItems, error: null };
        },

        syncQuoteChanges: (quote, changes) =>
          set((state) => ({
            items: applyQuoteToCart(state.items, quote, changes),
          })),

        clearBookedItems: (bookedKeys) => {
          const keySet = new Set(bookedKeys);
          set((state) => ({
            items: state.items.filter(
              (i) => !keySet.has(getLineKey(i.serviceId, i.variantId, i.subServiceId))
            ),
          }));
        },

        clearCart: () => {
          if (get().cartLocked) return makeCartLockedResult(get().items);
          const prevItems = get().items;
          const prevVersion = get().version;
          set({ items: [] });
          const { token } = readAuthContext();
          if (token && prevItems.length > 0) {
            const seq = ++mutationSeq;
            runServerMutation(
              (api, headers) => api.delete('/api/cart', { headers }),
              { prevItems, prevVersion, seq }
            );
          }
          return { items: [], error: null };
        },
      };
    },
    {
      name: CART_STORAGE_KEY,
      // Persist only non-sensitive cart cache & owner id (never customer phone/address/tokens)
      partialize: (state) => ({
        items: state.items,
        version: state.version,
        hydratedForUserId: state.hydratedForUserId,
      }),
    }
  )
);

export default useCartStore;
