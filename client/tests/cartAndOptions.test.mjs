import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getSelectableOptions,
  getServiceDisplayPrice,
  formatMoney,
} from '../src/utils/serviceOptions.js';
import useCartStore, {
  getLineKey,
  computeCartSummary,
  addOrIncrementCartItem,
  updateCartItemQuantity,
  applyQuoteToCart,
} from '../src/store/useCartStore.js';
import { CART_LOCKED_MESSAGE } from '../src/utils/bookingStatus.js';

describe('serviceOptions helper', () => {
  it('normalizes explicit service variants with independent prices and durations', () => {
    const service = {
      _id: 'svc1',
      title: 'Salon Grooming',
      currency: 'INR',
      variants: [
        { _id: 'v1', name: 'Option A', price: 49, duration: '10 min', maxQuantity: 5, isAvailable: true },
        { _id: 'v2', name: 'Option B', price: 99, duration: '20 min', maxQuantity: 3, isAvailable: false },
      ],
    };

    const opts = getSelectableOptions(service);
    assert.equal(opts.length, 2);
    assert.equal(opts[0].variantId, 'v1');
    assert.equal(opts[0].unitPrice, 49);
    assert.equal(opts[0].duration, '10 min');
    assert.equal(opts[1].isAvailable, false);

    const display = getServiceDisplayPrice(service);
    assert.equal(display.price, 49);
    assert.equal(display.isStartingAt, false);
  });

  it('falls back to plans or base price without inventing variants', () => {
    const planService = {
      _id: 'svc2',
      title: 'Cleaning',
      plans: [
        { name: 'Basic', price: 499, description: '1BHK', deliveryTime: '2 hrs' },
        { name: 'Full', price: 999, description: '2BHK', deliveryTime: '4 hrs' },
      ],
    };
    const planOpts = getSelectableOptions(planService);
    assert.equal(planOpts.length, 2);
    assert.equal(planOpts[0].variantName, 'Basic');
    assert.equal(getServiceDisplayPrice(planService).price, 499);
    assert.equal(getServiceDisplayPrice(planService).isStartingAt, true);

    const baseService = { _id: 'svc3', title: 'AC Check', price: 299, priceType: 'fixed' };
    const baseOpts = getSelectableOptions(baseService);
    assert.equal(baseOpts.length, 1);
    assert.equal(baseOpts[0].variantId, 'base');
    assert.equal(formatMoney(299, 'INR'), '₹299');
  });
});

describe('cart store pure logic', () => {
  it('supports multiple variants, independent quantities, merges duplicates, and respects maxQuantity', () => {
    let items = [];
    const r1 = addOrIncrementCartItem(items, {
      serviceId: 's1',
      serviceTitle: 'Service One',
      providerId: 'p1',
      providerName: 'Provider A',
      variantId: 'v1',
      variantName: 'Part A',
      unitPrice: 50,
      maxQuantity: 3,
      quantity: 1,
    });
    assert.equal(r1.error, null);
    items = r1.items;

    const r2 = addOrIncrementCartItem(items, {
      serviceId: 's1',
      serviceTitle: 'Service One',
      providerId: 'p1',
      providerName: 'Provider A',
      variantId: 'v2',
      variantName: 'Part B',
      unitPrice: 120,
      maxQuantity: 5,
      quantity: 2,
    });
    items = r2.items;

    // Duplicate eligible line merges cleanly
    const r3 = addOrIncrementCartItem(items, {
      serviceId: 's1',
      serviceTitle: 'Service One',
      providerId: 'p1',
      providerName: 'Provider A',
      variantId: 'v1',
      variantName: 'Part A',
      unitPrice: 50,
      maxQuantity: 3,
      quantity: 1,
    });
    items = r3.items;
    assert.equal(items.length, 2);

    const summary = computeCartSummary(items);
    assert.equal(summary.itemCount, 2); // distinct line items
    assert.equal(summary.unitCount, 4); // 2 + 2 units/people
    assert.equal(summary.subtotal, 340); // 2*50 + 2*120

    // Max quantity enforced
    items = updateCartItemQuantity(items, getLineKey('s1', 'v1'), 99);
    assert.equal(items.find((i) => i.variantId === 'v1').quantity, 3);

    // Zero or negative removes item instead of negative quantity
    items = updateCartItemQuantity(items, getLineKey('s1', 'v1'), -1);
    assert.equal(items.length, 1);
    assert.equal(computeCartSummary(items).subtotal, 240);
  });

  it('enforces single category per cart and auto-replaces old category when enabled', () => {
    const salon = addOrIncrementCartItem([], {
      serviceId: 's1',
      category: 'Salon',
      providerId: 'p1',
      variantId: 'v1',
      unitPrice: 150,
    });
    assert.equal(salon.error, null);

    // Same category allows adding more services/sub-services
    const sameCat = addOrIncrementCartItem(salon.items, {
      serviceId: 's2',
      category: 'Salon',
      providerId: 'p1',
      variantId: 'v2',
      unitPrice: 300,
    });
    assert.equal(sameCat.error, null);
    assert.equal(sameCat.items.length, 2);

    // Different category rejected when autoReplaceCategory is false
    const blocked = addOrIncrementCartItem(
      sameCat.items,
      {
        serviceId: 's3',
        category: 'Plumbers',
        providerId: 'p2',
        variantId: 'base',
        unitPrice: 250,
      },
      { autoReplaceCategory: false }
    );
    assert.equal(blocked.error, 'DIFFERENT_CATEGORY');
    assert.equal(blocked.existingCategory, 'Salon');
    assert.equal(blocked.nextCategory, 'Plumbers');
    assert.equal(blocked.items.length, 2);

    // Auto-replace removes old category and keeps only the new category item
    const replaced = addOrIncrementCartItem(
      sameCat.items,
      {
        serviceId: 's3',
        category: 'Plumbers',
        providerId: 'p2',
        variantId: 'base',
        unitPrice: 250,
      },
      { autoReplaceCategory: true }
    );
    assert.equal(replaced.error, null);
    assert.equal(replaced.replacedCategory, 'Salon');
    assert.equal(replaced.items.length, 1);
    assert.equal(replaced.items[0].category, 'Plumbers');
    assert.equal(computeCartSummary(replaced.items).activeCategory, 'Plumbers');
  });

  it('prevents mixing different providers silently', () => {
    const r1 = addOrIncrementCartItem([], {
      serviceId: 's1',
      providerId: 'p1',
      variantId: 'v1',
      unitPrice: 100,
    });
    const r2 = addOrIncrementCartItem(r1.items, {
      serviceId: 's2',
      providerId: 'p2',
      variantId: 'v9',
      unitPrice: 200,
    });
    assert.equal(r2.error, 'DIFFERENT_PROVIDER');
    assert.equal(r2.items.length, 1);
  });

  it('blocks unavailable variants and syncs price/availability updates from server quote', () => {
    const blocked = addOrIncrementCartItem([], {
      serviceId: 's1',
      providerId: 'p1',
      variantId: 'v1',
      unitPrice: 100,
      isAvailable: false,
    });
    assert.equal(blocked.error, 'UNAVAILABLE');

    const initial = addOrIncrementCartItem([], {
      serviceId: 's1',
      providerId: 'p1',
      variantId: 'v1',
      unitPrice: 100,
      quantity: 2,
    }).items;

    const synced = applyQuoteToCart(
      initial,
      {
        items: [{ serviceId: 's1', variantId: 'v1', unitPrice: 125, maxQuantity: 5, isAvailable: true }],
      },
      [{ type: 'price_changed', serviceId: 's1', variantId: 'v1' }]
    );
    assert.equal(synced[0].unitPrice, 125);
    assert.equal(computeCartSummary(synced).subtotal, 250);

    const markedUnavailable = applyQuoteToCart(
      synced,
      { items: [] },
      [{ type: 'unavailable', serviceId: 's1', variantId: 'v1' }]
    );
    assert.equal(markedUnavailable[0].isAvailable, false);
  });

  it('increments, decrements, and removes 4-level sub-service items using full 3-part line keys', () => {
    const res = addOrIncrementCartItem([], {
      serviceGroupId: 'grp1',
      subServiceId: 'sub1',
      variantId: 'var1',
      serviceTitle: 'Tap & Mixer',
      variantName: 'Tap Repair',
      category: 'Plumbers',
      unitPrice: 149,
      maxQuantity: 5,
      quantity: 1,
    });
    assert.equal(res.error, null);
    const fullKey = getLineKey('grp1', 'var1', 'sub1');
    const shortKey = getLineKey('grp1', 'var1');
    assert.notEqual(fullKey, shortKey);

    // Increment with full 3-part key works
    let items = updateCartItemQuantity(res.items, fullKey, 2);
    assert.equal(items[0].quantity, 2);
    assert.equal(computeCartSummary(items).subtotal, 298);

    // Decrement with full 3-part key works
    items = updateCartItemQuantity(items, fullKey, 1);
    assert.equal(items[0].quantity, 1);

    // Decrementing to 0 removes the item completely
    items = updateCartItemQuantity(items, fullKey, 0);
    assert.equal(items.length, 0);
  });

  it('blocks all cart mutations while cartLocked is true and restores them when unlocked', () => {
    useCartStore.setState({ items: [], cartLocked: false });

    const seed = useCartStore.getState().addItem({
      serviceId: 's1',
      category: 'Plumbers',
      providerId: 'p1',
      variantId: 'v1',
      variantName: 'Tap Repair',
      unitPrice: 149,
      maxQuantity: 5,
      quantity: 1,
    });
    assert.equal(seed.error, null);
    const key = getLineKey('s1', 'v1');

    // Lock cart (active provider search / active booking)
    useCartStore.getState().setCartLocked(true);
    assert.equal(useCartStore.getState().cartLocked, true);

    const addRes = useCartStore.getState().addItem({
      serviceId: 's2',
      category: 'Plumbers',
      providerId: 'p1',
      variantId: 'v2',
      unitPrice: 299,
      quantity: 1,
    });
    assert.equal(addRes.error, 'CART_LOCKED');
    assert.equal(addRes.message, CART_LOCKED_MESSAGE);

    const replaceRes = useCartStore.getState().replaceWithItem({
      serviceId: 's3',
      category: 'Salon',
      providerId: 'p2',
      variantId: 'v1',
      unitPrice: 500,
    });
    assert.equal(replaceRes.error, 'CART_LOCKED');

    assert.equal(useCartStore.getState().setItemQuantity(key, 4).error, 'CART_LOCKED');
    assert.equal(useCartStore.getState().incrementItem(key).error, 'CART_LOCKED');
    assert.equal(useCartStore.getState().decrementItem(key).error, 'CART_LOCKED');
    assert.equal(useCartStore.getState().removeItem(key).error, 'CART_LOCKED');
    assert.equal(useCartStore.getState().clearCart().error, 'CART_LOCKED');

    // Submitted cart item remains completely unchanged
    const lockedItems = useCartStore.getState().items;
    assert.equal(lockedItems.length, 1);
    assert.equal(lockedItems[0].serviceId, 's1');
    assert.equal(lockedItems[0].quantity, 1);

    // Unlock restores mutations (terminal status: Completed / Cancelled)
    useCartStore.getState().setCartLocked(false);
    assert.equal(useCartStore.getState().incrementItem(key).error, null);
    assert.equal(useCartStore.getState().items[0].quantity, 2);
    assert.equal(useCartStore.getState().clearCart().error, null);
    assert.equal(useCartStore.getState().items.length, 0);
  });

  it('enforces monotonic version guard, ignores foreign account carts, and clears on account switch', () => {
    useCartStore.getState().resetForAccountSwitch();

    // Apply v2 for user-A
    const applied = useCartStore.getState().applyServerCart({
      userId: 'user-A',
      version: 2,
      items: [{ serviceId: 's1', variantId: 'v1', unitPrice: 100, quantity: 2 }],
    });
    assert.equal(applied, true);
    assert.equal(useCartStore.getState().version, 2);
    assert.equal(useCartStore.getState().items.length, 1);

    // Older v1 response is ignored so newer update is never overwritten
    const stale = useCartStore.getState().applyServerCart({
      userId: 'user-A',
      version: 1,
      items: [],
    });
    assert.equal(stale, false);
    assert.equal(useCartStore.getState().version, 2);
    assert.equal(useCartStore.getState().items.length, 1);

    // Newer v3 response replaces cleanly
    const newer = useCartStore.getState().applyServerCart({
      userId: 'user-A',
      version: 3,
      items: [{ serviceId: 's1', variantId: 'v1', unitPrice: 120, quantity: 3 }],
    });
    assert.equal(newer, true);
    assert.equal(useCartStore.getState().version, 3);
    assert.equal(useCartStore.getState().items[0].quantity, 3);

    // Reset on logout / account switch wipes all account-specific state
    useCartStore.getState().resetForAccountSwitch();
    assert.equal(useCartStore.getState().items.length, 0);
    assert.equal(useCartStore.getState().version, 0);
    assert.equal(useCartStore.getState().hydratedForUserId, '');
    assert.equal(useCartStore.getState().cartLocked, false);
    assert.equal(useCartStore.getState().replacePrompt, null);
  });

  it('opens replacePrompt on category conflict, preserves cart on cancel/failure, and replaces on confirm', async () => {
    useCartStore.getState().resetForAccountSwitch();

    // Add Plumber item first
    const first = useCartStore.getState().addItem({
      serviceId: 'srv-plumb',
      serviceTitle: 'Bath Fittings',
      category: 'Plumbers',
      variantId: 'v-shower',
      leafName: 'Ceiling Mounted',
      unitPrice: 209,
      quantity: 1,
    });
    assert.equal(first.error, null);
    assert.equal(useCartStore.getState().items.length, 1);

    // Attempt to add Electrician item -> opens replacePrompt, keeps existing Plumbers cart unchanged
    const conflict = useCartStore.getState().addItem({
      serviceId: 'srv-elec',
      serviceTitle: 'Switch & Socket',
      category: 'Electricians',
      variantId: 'v-socket',
      leafName: 'Socket Replacement',
      unitPrice: 149,
      quantity: 2,
    });
    assert.equal(conflict.error, 'DIFFERENT_CATEGORY');
    assert.equal(useCartStore.getState().items.length, 1);
    assert.equal(useCartStore.getState().items[0].category, 'Plumbers');
    assert.deepEqual(
      {
        currentCategory: useCartStore.getState().replacePrompt.currentCategory,
        newCategory: useCartStore.getState().replacePrompt.newCategory,
        selectedItemName: useCartStore.getState().replacePrompt.selectedItemName,
      },
      {
        currentCategory: 'Plumbers',
        newCategory: 'Electricians',
        selectedItemName: 'Socket Replacement',
      }
    );

    // Cancel preserves original cart
    useCartStore.getState().closeReplacePrompt();
    assert.equal(useCartStore.getState().replacePrompt, null);
    assert.equal(useCartStore.getState().items[0].category, 'Plumbers');

    // Invalid replacement item preserves original cart
    useCartStore.getState().openReplacePrompt({
      currentCategory: 'Plumbers',
      newCategory: 'Electricians',
      payload: {
        serviceId: 'srv-bad',
        category: 'Electricians',
        variantId: 'v-bad',
        leafName: 'Unavailable Option',
        unitPrice: 99,
        isAvailable: false,
      },
    });
    const failedReplace = await useCartStore.getState().confirmReplaceCart();
    assert.equal(failedReplace.ok, false);
    assert.equal(useCartStore.getState().items[0].category, 'Plumbers');
    assert.equal(useCartStore.getState().replacePrompt, null);

    // Confirm valid replacement swaps atomically
    useCartStore.getState().addItem({
      serviceId: 'srv-elec',
      serviceTitle: 'Switch & Socket',
      category: 'Electricians',
      variantId: 'v-socket',
      leafName: 'Socket Replacement',
      unitPrice: 149,
      quantity: 2,
    });
    const okReplace = await useCartStore.getState().confirmReplaceCart();
    assert.equal(okReplace.ok, true);
    assert.equal(useCartStore.getState().replacePrompt, null);
    assert.equal(useCartStore.getState().items.length, 1);
    assert.equal(useCartStore.getState().items[0].category, 'Electricians');
    assert.equal(useCartStore.getState().items[0].leafName, 'Socket Replacement');
    assert.equal(useCartStore.getState().items[0].unitPrice, 149);
    assert.equal(useCartStore.getState().items[0].quantity, 2);

    useCartStore.getState().resetForAccountSwitch();
  });
});
