import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ProviderConsultation from '../models/ProviderConsultation.js';
import { buildConsultationOverview } from '../controllers/providerConsultationController.js';
import {
  parseConsultationKey,
  resolveProviderActiveConsultations,
  resolveProviderActiveConsultation,
} from '../utils/providerCatalog.js';
import { validateCategoryConsultations } from '../utils/providerApplicationHelpers.js';

const P1 = '507f1f77bcf86cd799439011';
const P2 = '507f1f77bcf86cd799439012';
const P3 = '507f1f77bcf86cd799439013';
const P_PENDING = '507f1f77bcf86cd799439014';
const CAT_HOME = '507f1f77bcf86cd799439021';
const PROV_ID = '507f1f77bcf86cd799439099';

const PROFESSIONS = [
  { _id: P1, name: 'Plumber', slug: 'plumber', isActive: true },
  { _id: P2, name: 'Electrician', slug: 'electrician', isActive: true },
  { _id: P3, name: 'Carpenter', slug: 'carpenter', isActive: true },
  { _id: P_PENDING, name: 'Painter', slug: 'painter', isActive: true },
];

const CATEGORIES = [{ _id: CAT_HOME, name: 'Home Repairs', slug: 'home-repairs', isActive: true }];

const SERVICES = [
  {
    _id: '507f1f77bcf86cd799439031',
    categoryId: CAT_HOME,
    category: 'Home Repairs',
    isConsultation: true,
    isActive: true,
    isApproved: true,
    eligibleProfessionIds: [P1, P2, P3, P_PENDING],
  },
];

test('ProviderConsultation schema defines strict partial unique index on (providerId, professionId)', () => {
  const indexes = ProviderConsultation.schema.indexes();
  const uniqIdx = indexes.find(
    ([fields, opts]) =>
      fields.providerId === 1 && fields.professionId === 1 && opts?.unique === true
  );
  assert.ok(uniqIdx, 'Expected unique index on { providerId: 1, professionId: 1 }');
  assert.deepEqual(uniqIdx[1].partialFilterExpression, {
    professionId: { $type: 'objectId' },
  });
});

test('3 verified professions support 3 distinct consultations and reject duplicates & pending professions', () => {
  const eligibleMap = new Map([[CAT_HOME, new Set([P1, P2, P3, P_PENDING])]]);
  const approvedSet = new Set([P1, P2, P3]);
  const activeSet = new Set([P1, P2, P3, P_PENDING]);
  const names = new Map(PROFESSIONS.map((p) => [p._id, p.name]));

  const ok = validateCategoryConsultations(
    [
      { categoryId: CAT_HOME, professionId: P1, feeInPaise: 9900, description: 'Leak check' },
      { categoryId: CAT_HOME, professionId: P2, feeInPaise: 14900, description: 'Wiring check' },
      { categoryId: CAT_HOME, professionId: P3, feeInPaise: 19900, description: 'Door check' },
    ],
    {
      categories: CATEGORIES,
      activeProfessionIds: activeSet,
      providerApprovedProfessionIds: approvedSet,
      categoryEligibleProfessionIdsByCatId: eligibleMap,
      professionNameById: names,
      requireProfession: true,
      requireCategoryMapping: true,
    }
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.consultations.length, 3);

  const dup = validateCategoryConsultations(
    [
      { categoryId: CAT_HOME, professionId: P1, feeInPaise: 9900 },
      { categoryId: CAT_HOME, professionId: P1, feeInPaise: 12900 },
    ],
    {
      categories: CATEGORIES,
      activeProfessionIds: activeSet,
      providerApprovedProfessionIds: approvedSet,
      categoryEligibleProfessionIdsByCatId: eligibleMap,
      professionNameById: names,
      requireProfession: true,
      requireCategoryMapping: true,
    }
  );
  assert.equal(dup.valid, false);
  assert.equal(dup.code, 'DUPLICATE_CONSULTATION');

  const pending = validateCategoryConsultations(
    [{ categoryId: CAT_HOME, professionId: P_PENDING, feeInPaise: 9900 }],
    {
      categories: CATEGORIES,
      activeProfessionIds: activeSet,
      providerApprovedProfessionIds: approvedSet,
      categoryEligibleProfessionIdsByCatId: eligibleMap,
      professionNameById: names,
      requireProfession: true,
      requireCategoryMapping: true,
    }
  );
  assert.equal(pending.valid, false);
  assert.equal(pending.code, 'PROFESSION_NOT_APPROVED');
});

test('buildConsultationOverview counts slots, flags unmapped legacy records, and marks revoked professions unavailable', () => {
  const userDoc = {
    _id: PROV_ID,
    name: 'Shank',
    providerDetails: {
      isApproved: true,
      profileVisible: true,
      approvedProfessionIds: [P1, P2], // P3 was revoked!
    },
  };
  const docs = [
    { _id: 'c1', providerId: PROV_ID, professionId: P1, categoryId: CAT_HOME, feeInPaise: 9900, enabled: true },
    { _id: 'c2', providerId: PROV_ID, professionId: P3, categoryId: CAT_HOME, feeInPaise: 19900, enabled: true },
    { _id: 'c3', providerId: PROV_ID, professionId: null, categoryId: CAT_HOME, feeInPaise: 5000, enabled: true, needsProfessionMapping: true },
  ];

  const overview = buildConsultationOverview({
    userDoc,
    consultationDocs: docs,
    categories: CATEGORIES,
    services: SERVICES,
    professions: PROFESSIONS,
  });

  assert.equal(overview.limit, 2);
  assert.equal(overview.count, 1);
  assert.equal(overview.unmappedCount, 1);
  assert.equal(overview.availableProfessions.length, 1);
  assert.equal(overview.availableProfessions[0]._id, P2);

  const byId = new Map(overview.consultations.map((c) => [c._id, c]));
  assert.equal(byId.get('c1').isEligible, true);
  assert.equal(byId.get('c2').isEligible, false);
  assert.equal(byId.get('c2').unavailableReason, 'PROFESSION_REVOKED');
  assert.equal(byId.get('c3').isEligible, false);
  assert.equal(byId.get('c3').unavailableReason, 'UNMAPPED');

  // Public resolver only exposes eligible approved professions
  const publicList = resolveProviderActiveConsultations(userDoc, CATEGORIES, {
    consultationDocs: docs,
    activeProfessionIds: new Set([P1, P2, P3]),
    professionNameById: new Map(PROFESSIONS.map((p) => [p._id, p.name])),
  });
  assert.equal(publicList.length, 1);
  assert.equal(publicList[0].professionId, P1);
  assert.equal(publicList[0].consultationId, `consultation:${PROV_ID}:${CAT_HOME}:${P1}`);
  assert.equal(publicList[0].title, 'Plumber Consultation');
  assert.equal(publicList[0].price, 99);

  // Strict lookup by revoked profession returns null instead of falling back
  const revokedLookup = resolveProviderActiveConsultation(userDoc, CATEGORIES, {
    consultationDocs: docs,
    activeProfessionIds: new Set([P1, P2, P3]),
    requestedProfessionId: P3,
  });
  assert.equal(revokedLookup, null);

  // parseConsultationKey handles both 4-part and legacy 3-part keys
  assert.deepEqual(parseConsultationKey(`consultation:${PROV_ID}:${CAT_HOME}:${P1}`), {
    providerId: PROV_ID,
    categoryKey: CAT_HOME,
    professionId: P1,
  });
  assert.deepEqual(parseConsultationKey(`consultation:${PROV_ID}:${CAT_HOME}`), {
    providerId: PROV_ID,
    categoryKey: CAT_HOME,
    professionId: '',
  });
});

test('ConsultationEditorModal contains zero nested <form> markup', () => {
  const modalPath = path.resolve(
    process.cwd(),
    '..',
    'client',
    'src',
    'components',
    'providerOnboarding',
    'ConsultationEditorModal.jsx'
  );
  const src = fs.readFileSync(modalPath, 'utf8');
  assert.equal(/<form\b/i.test(src), false);
});
