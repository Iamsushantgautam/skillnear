import test from 'node:test';
import assert from 'node:assert/strict';
import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import BookingMatchTrace from '../models/BookingMatchTrace.js';
import SearchTimeoutConfig from '../models/SearchTimeoutConfig.js';
import ProviderOffering from '../models/ProviderOffering.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderProfession from '../models/ProviderProfession.js';
import { extendBookingSearch, deriveBookingMatchState } from '../controllers/bookingController.js';
import { dispatchNewlyEligibleProvidersForActiveExtensions } from '../services/searchTimeoutService.js';

const CUST_ID = '610000000000000000000001';
const PROV_ALREADY = '610000000000000000000011';
const PROV_DECLINED = '610000000000000000000012';
const PROV_NEW = '610000000000000000000013';
const BOOKING_ID = '620000000000000000000001';
const SRV_ID = '630000000000000000000001';
const CAT_ID = '640000000000000000000001';
const PROF_ID = '650000000000000000000001';

const makeQuery = (val) => {
  const q = {
    select() { return q; },
    populate() { return q; },
    sort() { return q; },
    limit() { return q; },
    lean: async () => val,
    then(resolve, reject) { return Promise.resolve(val).then(resolve, reject); },
  };
  return q;
};

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(c) { this.statusCode = c; return this; },
  json(p) { this.body = p; return this; },
});

const makeProvider = (id) => ({
  _id: id,
  name: `Prov ${id.slice(-2)}`,
  role: 'provider',
  isBanned: false,
  isActive: true,
  address: { city: 'Lucknow', pincode: '226001' },
  geoCoordinates: { type: 'Point', coordinates: [80.9462, 26.8467] },
  providerDetails: {
    isApproved: true,
    availability: true,
    enabledBookingModes: ['FIXED_PRICE'],
    supportedPincodes: ['226001'],
    selectedCategoryIds: [CAT_ID],
    selectedServices: [SRV_ID],
    selectedOptions: [{ service: SRV_ID, subServiceId: '', variantId: 'base' }],
    approvedProfessionIds: [PROF_ID],
    approvedSkills: [],
  },
});

test('extendBookingSearch keeps SEARCHING with zero eligible providers, preserves booking ID & limits, and handles repeated clicks idempotently', async () => {
  const orig = {
    bookingFind: Booking.find,
    bookingFindById: Booking.findById,
    bookingFindOneAndUpdate: Booking.findOneAndUpdate,
    bookingUpdateOne: Booking.updateOne,
    serviceFind: Service.find,
    userFind: User.find,
    userCount: User.countDocuments,
    userFindById: User.findById,
    configFindById: SearchTimeoutConfig.findById,
    offeringFind: ProviderOffering.find,
    appFind: ProviderApplication.find,
    profFind: ProviderProfession.find,
    traceFindOne: BookingMatchTrace.findOne,
    traceFindOneAndUpdate: BookingMatchTrace.findOneAndUpdate,
    notifFind: Notification.find,
  };

  let state = {
    _id: BOOKING_ID,
    serviceOrderId: 'SN-EXT-1',
    user: CUST_ID,
    status: 'pending',
    bookingMode: 'FIXED_PRICE',
    searchPhase: 'AWAITING_EXTENSION_DECISION',
    searchExtensionsUsed: 0,
    searchMaxExtensions: 2,
    searchExtensionDurationSeconds: 120,
    searchDecisionTimeoutSeconds: 60,
    searchExpiresAt: new Date(Date.now() - 5000),
    searchDecisionExpiresAt: new Date(Date.now() + 50_000),
    notifiedProviders: [],
    declinedProviders: [],
    address: { city: 'Lucknow', pincode: '226001', lat: 26.8467, lng: 80.9462 },
    items: [{ service: SRV_ID, categoryId: CAT_ID, subServiceId: '', variantId: 'base', serviceTitle: 'Plumbing' }],
    statusHistory: [],
    toObject() { return { ...this }; },
  };

  const emitted = [];
  const io = {
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  };

  try {
    SearchTimeoutConfig.findById = () => makeQuery(null);
    Booking.find = () => makeQuery([]);
    Booking.findById = () => makeQuery(state);
    Booking.findOneAndUpdate = (filter, update) => {
      if (filter.searchPhase !== state.searchPhase || filter.searchExtensionsUsed !== state.searchExtensionsUsed) {
        return makeQuery(null);
      }
      state = {
        ...state,
        ...update.$set,
        searchExtensionsUsed: state.searchExtensionsUsed + (update.$inc?.searchExtensionsUsed || 0),
      };
      return makeQuery(state);
    };
    Booking.updateOne = async (_f, update) => {
      if (update.$set) state = { ...state, ...update.$set };
      return { matchedCount: 1, modifiedCount: 1 };
    };
    Service.find = () =>
      makeQuery([
        {
          _id: SRV_ID,
          title: 'Plumbing',
          categoryId: { _id: CAT_ID, name: 'Plumbers', slug: 'plumbers', isActive: true },
          eligibleProfessionIds: [PROF_ID],
          requiredSkillKeys: [],
          subServices: [],
          variants: [],
        },
      ]);
    User.countDocuments = async () => 0;
    User.find = () => makeQuery([]);
    User.findById = () => makeQuery({ _id: CUST_ID, name: 'Customer' });
    ProviderOffering.find = () => makeQuery([]);
    ProviderApplication.find = () => makeQuery([]);
    ProviderProfession.find = () => makeQuery([{ _id: PROF_ID, name: 'Plumber', slug: 'plumber', isActive: true }]);
    BookingMatchTrace.findOne = () => makeQuery(null);
    BookingMatchTrace.findOneAndUpdate = () => makeQuery(null);
    Notification.find = () => makeQuery([]);

    // 1. First extension with ZERO eligible providers must stay SEARCHING (not NO_PROVIDER_AVAILABLE)
    const r1 = makeRes();
    await extendBookingSearch(
      { params: { id: BOOKING_ID }, user: { _id: CUST_ID }, body: { expectedExtensionsUsed: 0 }, io },
      r1
    );
    assert.equal(r1.statusCode, 200);
    assert.equal(String(r1.body._id), BOOKING_ID);
    assert.equal(r1.body.matchState, 'SEARCHING');
    assert.equal(r1.body.searchPhase, 'SEARCHING');
    assert.equal(r1.body.extensionsUsed, 1);
    assert.equal(r1.body.extensionsRemaining, 1);
    assert.equal(r1.body.maxExtensions, 2);
    assert.ok(new Date(r1.body.searchExpiresAt).getTime() > Date.now() + 90_000);
    assert.ok(
      emitted.some((e) => e.room === CUST_ID && e.event === 'bookingSearchExtended' && e.payload.matchState === 'SEARCHING'),
      'Expected bookingSearchExtended socket payload with matchState=SEARCHING'
    );

    // 2. Repeated duplicate click right after extension returns idempotent 200 without consuming slot #2
    const rDup = makeRes();
    await extendBookingSearch(
      { params: { id: BOOKING_ID }, user: { _id: CUST_ID }, body: { expectedExtensionsUsed: 0 }, io },
      rDup
    );
    assert.equal(rDup.statusCode, 200);
    assert.equal(String(rDup.body._id), BOOKING_ID);
    assert.equal(rDup.body.extensionsUsed, 1);
    assert.equal(rDup.body.matchState, 'SEARCHING');

    // 3. Final state transitions: accepting or cancelling updates match state immediately
    assert.equal(deriveBookingMatchState({ ...state, status: 'confirmed' }), 'ACCEPTED');
    assert.equal(deriveBookingMatchState({ ...state, status: 'cancelled' }), 'CANCELLED');
  } finally {
    Booking.find = orig.bookingFind;
    Booking.findById = orig.bookingFindById;
    Booking.findOneAndUpdate = orig.bookingFindOneAndUpdate;
    Booking.updateOne = orig.bookingUpdateOne;
    Service.find = orig.serviceFind;
    User.find = orig.userFind;
    User.countDocuments = orig.userCount;
    User.findById = orig.userFindById;
    SearchTimeoutConfig.findById = orig.configFindById;
    ProviderOffering.find = orig.offeringFind;
    ProviderApplication.find = orig.appFind;
    ProviderProfession.find = orig.profFind;
    BookingMatchTrace.findOne = orig.traceFindOne;
    BookingMatchTrace.findOneAndUpdate = orig.traceFindOneAndUpdate;
    Notification.find = orig.notifFind;
  }
});

test('dispatchNewlyEligibleProvidersForActiveExtensions notifies ONLY newly eligible providers without repeating notified or declined providers', async () => {
  const orig = {
    bookingFind: Booking.find,
    bookingFindOneAndUpdate: Booking.findOneAndUpdate,
    serviceFind: Service.find,
    userFind: User.find,
    userCount: User.countDocuments,
    offeringFind: ProviderOffering.find,
    appFind: ProviderApplication.find,
    profFind: ProviderProfession.find,
    notifFindOne: Notification.findOne,
    notifCreate: Notification.create,
    notifCount: Notification.countDocuments,
    traceFindOne: BookingMatchTrace.findOne,
  };

  let bookingDoc = {
    _id: BOOKING_ID,
    serviceOrderId: 'SN-EXT-2',
    user: CUST_ID,
    status: 'pending',
    bookingMode: 'FIXED_PRICE',
    searchPhase: 'SEARCHING',
    searchExtensionsUsed: 1,
    searchMaxExtensions: 2,
    searchExpiresAt: new Date(Date.now() + 90_000),
    notifiedProviders: [PROV_ALREADY],
    declinedProviders: [PROV_DECLINED],
    address: { city: 'Lucknow', pincode: '226001', lat: 26.8467, lng: 80.9462 },
    items: [{ service: SRV_ID, categoryId: CAT_ID, subServiceId: '', variantId: 'base', serviceTitle: 'Plumbing' }],
  };

  const addedIds = [];
  const emitted = [];
  const io = {
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  };

  try {
    Booking.find = () => makeQuery([bookingDoc]);
    Booking.findOneAndUpdate = (filter, update) => {
      assert.equal(filter.status, 'pending');
      assert.equal(filter.searchPhase, 'SEARCHING');
      const incoming = update.$addToSet?.notifiedProviders?.$each || [];
      addedIds.push(...incoming.map(String));
      bookingDoc = {
        ...bookingDoc,
        notifiedProviders: [...new Set([...bookingDoc.notifiedProviders.map(String), ...incoming.map(String)])],
      };
      return makeQuery(bookingDoc);
    };
    Service.find = () =>
      makeQuery([
        {
          _id: SRV_ID,
          title: 'Plumbing',
          categoryId: { _id: CAT_ID, name: 'Plumbers', slug: 'plumbers', isActive: true },
          eligibleProfessionIds: [PROF_ID],
          requiredSkillKeys: [],
          subServices: [],
          variants: [],
        },
      ]);
    User.countDocuments = async () => 3;
    User.find = () => makeQuery([makeProvider(PROV_ALREADY), makeProvider(PROV_DECLINED), makeProvider(PROV_NEW)]);
    ProviderOffering.find = () => makeQuery([]);
    ProviderApplication.find = () => makeQuery([]);
    ProviderProfession.find = () => makeQuery([{ _id: PROF_ID, name: 'Plumber', slug: 'plumber', isActive: true }]);
    Notification.findOne = () => makeQuery(null);
    Notification.create = async (d) => d;
    Notification.countDocuments = async () => 1;
    BookingMatchTrace.findOne = () => makeQuery(null);

    const res = await dispatchNewlyEligibleProvidersForActiveExtensions({ io });
    assert.equal(res.checkedBookings, 1);
    assert.equal(res.newlyNotifiedCount, 1);
    assert.deepEqual(addedIds, [PROV_NEW]);
    assert.ok(emitted.some((e) => e.room === PROV_NEW && e.event === 'bookingUpdate'));
    assert.equal(emitted.some((e) => e.room === PROV_ALREADY), false, 'Must not re-notify already-notified provider');
    assert.equal(emitted.some((e) => e.room === PROV_DECLINED), false, 'Must not notify declined provider');

    // Second sweep finds zero newly eligible providers
    emitted.length = 0;
    const res2 = await dispatchNewlyEligibleProvidersForActiveExtensions({ io });
    assert.equal(res2.newlyNotifiedCount, 0);
    assert.equal(emitted.length, 0);
  } finally {
    Booking.find = orig.bookingFind;
    Booking.findOneAndUpdate = orig.bookingFindOneAndUpdate;
    Service.find = orig.serviceFind;
    User.find = orig.userFind;
    User.countDocuments = orig.userCount;
    ProviderOffering.find = orig.offeringFind;
    ProviderApplication.find = orig.appFind;
    ProviderProfession.find = orig.profFind;
    Notification.findOne = orig.notifFindOne;
    Notification.create = orig.notifCreate;
    Notification.countDocuments = orig.notifCount;
    BookingMatchTrace.findOne = orig.traceFindOne;
  }
});
