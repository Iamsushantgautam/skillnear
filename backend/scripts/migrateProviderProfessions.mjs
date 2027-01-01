import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import ProviderProfession from '../models/ProviderProfession.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderOffering from '../models/ProviderOffering.js';
import { INITIAL_PROVIDER_PROFESSIONS } from '../config/initialProfessions.js';
import {
    canonicalItemSkillKey,
    findCatalogLeafDocs,
    normalizeIdList,
    normalizeProfessionName,
    normalizeSkillList,
    resolveEffectiveItemProfessions,
} from '../utils/professionHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const APPLY = process.argv.includes('--apply');
const ROLLBACK_IDX = process.argv.indexOf('--rollback');
const ROLLBACK_FILE = ROLLBACK_IDX >= 0 ? process.argv[ROLLBACK_IDX + 1] : null;
const BACKUP_DIR = path.resolve(__dirname, '.backups');

/**
 * Specific specialization-keyword matcher ONLY for verified service titles / explicit specializations.
 * Intentionally NEVER matches generic categories ("Appliance Repair", "Services"), display names, gender, or addresses.
 */
const matchProfessionSlugsFromServiceText = (text = '') => {
    const t = String(text || '').toLowerCase();
    const hits = new Set();

    if (/\brefrigerator\b|\bfridge\b|\bfreezer\b/.test(t)) hits.add('refrigerator-technician');
    if (/\bwashing machine\b|\bwasher\b/.test(t)) hits.add('washing-machine-technician');
    if (/\bair conditioner\b|\bsplit ac\b|\bwindow ac\b|\bac (service|repair|install|uninstall|gas|checkup|jet)/.test(t)) {
        hits.add('ac-technician');
    }
    if (/\btv\b|\btelevision\b|\bled tv\b|\blcd tv\b|\bsmart tv\b/.test(t)) hits.add('tv-technician');
    if (/\bro\b|\bwater purifier\b|\bpurifier\b|\btds\b/.test(t)) hits.add('ro-water-purifier-technician');
    if (/\bgeyser\b|\bwater heater\b/.test(t)) hits.add('geyser-technician');
    if (/\bgenerator\b|\bgenset\b|\bdg set\b/.test(t)) hits.add('generator-technician');

    if (/\bplumb|\bpipe\b|\btap\b|\bbath fitting|\bbasin\b|\bsink\b|\bshower\b|\bdrainage\b|\bdrain\b|\btoilet\b|\bgrouting\b|\bleakage/.test(t)) {
        hits.add('plumber');
    }
    if (/\belectr|\bwir(e|ing)\b|\bswitch\b|\bsocket\b|\bfan\b|\bmcb\b|\binverter\b|\blights?\b|\blighting\b|\bdoorbells?\b/.test(t)) {
        hits.add('electrician');
    }
    if (/\bcarpent|\bdoor\b|\block\b|\bhinge\b|\bwood|\bfurniture\b|\bcabinet\b|\bcupboard\b|\bbeds?\b/.test(t)) {
        hits.add('carpenter');
    }
    if (/\bpaint|\bputty\b|\bprimer\b|\bwaterproof/.test(t)) hits.add('painter');
    if (/\bclean|\bsofa\b|\bcarpet\b|\bsaniti|\bhousekeep/.test(t)) hits.add('cleaning-professional');
    if (/\bmassage\b|\bdeep tissue\b|\brelaxation therapy\b/.test(t)) hits.add('massage-therapist');
    if (/\bmen('s|s)?\b.*(salon|groom|hair|beard|facial)|haircut for men|beard trim/.test(t)) {
        hits.add('mens-salon-professional');
    }
    if (/\bwomen('s|s)?\b.*(salon|spa|beauty|wax|thread|facial)|threading|waxing|makeup|manicure|pedicure/.test(t)) {
        hits.add('womens-salon-spa-professional');
    }

    return Array.from(hits);
};

const ALIAS_SLUGS = {
    'plumbing': 'plumber',
    'plumbers': 'plumber',
    'electrical': 'electrician',
    'electricians': 'electrician',
    'carpentry': 'carpenter',
    'carpenters': 'carpenter',
    'painting': 'painter',
    'painters': 'painter',
    'cleaning': 'cleaning-professional',
    'home-cleaning': 'cleaning-professional',
    'mens-salon': 'mens-salon-professional',
    'womens-salon': 'womens-salon-spa-professional',
    'womens-salon-spa': 'womens-salon-spa-professional',
    'massage': 'massage-therapist',
    'ro-technician': 'ro-water-purifier-technician',
};

const runRollback = async (backupPath) => {
    const abs = path.resolve(process.cwd(), backupPath);
    if (!fs.existsSync(abs)) {
        throw new Error(`Rollback file not found: ${abs}`);
    }
    const snapshot = JSON.parse(fs.readFileSync(abs, 'utf8'));
    console.log(`\n=== ROLLING BACK FROM ${abs} ===`);

    for (const s of snapshot.services || []) {
        await Service.updateOne(
            { _id: s._id },
            {
                $set: {
                    eligibleProfessionIds: s.eligibleProfessionIds || [],
                    requiredSkillKeys: s.requiredSkillKeys || [],
                    subServices: s.subServices || [],
                },
            }
        );
    }

    for (const u of snapshot.users || []) {
        await User.updateOne(
            { _id: u._id },
            {
                $set: {
                    'providerDetails.approvedProfessionIds': u.approvedProfessionIds || [],
                    'providerDetails.pendingProfessionIds': u.pendingProfessionIds || [],
                    'providerDetails.approvedSkills': u.approvedSkills || [],
                    'providerDetails.professionReviewStatus': u.professionReviewStatus || 'none',
                    'providerDetails.professionReviewNote': u.professionReviewNote || '',
                },
            }
        );
    }

    if (Array.isArray(snapshot.createdProfessionIds) && snapshot.createdProfessionIds.length > 0) {
        await ProviderProfession.deleteMany({ _id: { $in: snapshot.createdProfessionIds } });
    }

    console.log('Rollback complete.');
};

const runMigration = async () => {
    const conn = await connectDB();
    console.log(`\n=== MIGRATE PROVIDER PROFESSIONS (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===`);
    console.log('Database:', conn.connection.name);

    if (ROLLBACK_FILE) {
        await runRollback(ROLLBACK_FILE);
        await mongoose.disconnect();
        return;
    }

    // 1. Idempotent seed of initial 15 active professions (never overwrite admin-customized roles or auth roles)
    const existingProfs = await ProviderProfession.find({}).lean();
    const bySlug = new Map(existingProfs.map((p) => [p.slug, p]));
    const byNormName = new Map(existingProfs.map((p) => [p.nameNormalized, p]));
    const byId = new Map(existingProfs.map((p) => [String(p._id), p]));
    const createdProfessionIds = [];
    let alreadyExistingCount = 0;

    for (const seed of INITIAL_PROVIDER_PROFESSIONS) {
        const aliasHit = Object.entries(ALIAS_SLUGS).find(
            ([alias, target]) => target === seed.slug && bySlug.has(alias)
        );
        if (
            bySlug.has(seed.slug) ||
            byNormName.has(normalizeProfessionName(seed.name)) ||
            aliasHit
        ) {
            alreadyExistingCount += 1;
            const matchedDoc =
                bySlug.get(seed.slug) ||
                byNormName.get(normalizeProfessionName(seed.name)) ||
                (aliasHit ? bySlug.get(aliasHit[0]) : null);
            if (matchedDoc) bySlug.set(seed.slug, matchedDoc);
            continue;
        }

        if (APPLY) {
            const created = await ProviderProfession.create({
                ...seed,
                nameNormalized: normalizeProfessionName(seed.name),
                isActive: true,
            });
            createdProfessionIds.push(created._id);
            const obj = created.toObject();
            bySlug.set(obj.slug, obj);
            byNormName.set(obj.nameNormalized, obj);
            byId.set(String(obj._id), obj);
        } else {
            const sim = { _id: new mongoose.Types.ObjectId(), ...seed, simulated: true };
            bySlug.set(sim.slug, sim);
            byId.set(String(sim._id), sim);
        }
    }

    const seededCount = APPLY ? createdProfessionIds.length : INITIAL_PROVIDER_PROFESSIONS.length - alreadyExistingCount;
    console.log(`Professions existing: ${alreadyExistingCount} | ${APPLY ? 'seeded' : 'would seed'}: ${seededCount}`);

    // 2. Load services, providers, approved applications, and active offerings
    const [services, providers, approvedApps, activeOfferings] = await Promise.all([
        Service.find({ businessType: { $ne: 'shop' }, isDeleted: { $ne: true } }).lean(),
        User.find({ role: 'provider' }).select('_id name email role providerDetails').lean(),
        ProviderApplication.find({ status: 'APPROVED', isLatestRevision: true }).lean(),
        ProviderOffering.find({ isActive: true, isModeratedHidden: { $ne: true } }).lean(),
    ]);

    const svcById = new Map(services.map((s) => [String(s._id), s]));
    const appsByUser = new Map(approvedApps.map((a) => [String(a.userId), a]));
    const offsByUser = new Map();
    for (const off of activeOfferings) {
        const key = String(off.providerId);
        if (!offsByUser.has(key)) offsByUser.set(key, []);
        offsByUser.get(key).push(off);
    }

    const backup = {
        createdAt: new Date().toISOString(),
        createdProfessionIds,
        services: [],
        users: [],
    };
    const report = {
        servicesUpdated: 0,
        servicesFlaggedUnmapped: [],
        providersAlreadyApproved: 0,
        providersMapped: 0,
        providersFlaggedForReview: [],
    };

    // 3. Backfill unmapped Service groups & sub-services strictly from service/sub-service titles
    for (const srv of services) {
        if (normalizeIdList(srv.eligibleProfessionIds).length > 0) continue;

        const titleSlugs = matchProfessionSlugsFromServiceText(srv.title);
        const subSlugUnion = new Set();
        const nextSubs = (Array.isArray(srv.subServices) ? srv.subServices : []).map((sub) => {
            const sHits = matchProfessionSlugsFromServiceText(sub.title);
            for (const sl of sHits) subSlugUnion.add(sl);
            return { sub, sHits };
        });

        const groupSlugs = titleSlugs.length > 0 ? titleSlugs : Array.from(subSlugUnion);
        const groupIds = groupSlugs.map((sl) => bySlug.get(sl)?._id).filter(Boolean);

        if (groupIds.length === 0) {
            report.servicesFlaggedUnmapped.push({
                serviceId: String(srv._id),
                title: srv.title,
                category: srv.category,
                reason: 'No unambiguous profession match from service or sub-service titles.',
            });
            continue;
        }

        let subUpdated = false;
        const mappedSubs = nextSubs.map(({ sub, sHits }) => {
            if (
                sHits.length > 0 &&
                !sub.professionOverride &&
                sHits.join(',') !== groupSlugs.join(',')
            ) {
                const sIds = sHits.map((sl) => bySlug.get(sl)?._id).filter(Boolean);
                if (sIds.length > 0) {
                    subUpdated = true;
                    return {
                        ...sub,
                        professionOverride: true,
                        eligibleProfessionIds: sIds,
                    };
                }
            }
            return sub;
        });

        backup.services.push({
            _id: srv._id,
            eligibleProfessionIds: srv.eligibleProfessionIds || [],
            requiredSkillKeys: srv.requiredSkillKeys || [],
            subServices: srv.subServices || [],
        });

        // Update in-memory map so step 4 uses freshly backfilled service mappings too
        srv.eligibleProfessionIds = groupIds;
        if (subUpdated) srv.subServices = mappedSubs;

        if (APPLY) {
            await Service.updateOne(
                { _id: srv._id },
                {
                    $set: {
                        eligibleProfessionIds: groupIds,
                        ...(subUpdated ? { subServices: mappedSubs } : {}),
                    },
                }
            );
        }
        report.servicesUpdated += 1;
    }

    // 4. Safely migrate EVERY provider strictly from verified offerings & approved service IDs
    // NEVER infer from generic category, display name, gender, or address!
    for (const prov of providers) {
        const pd = prov.providerDetails || {};
        const existingApproved = normalizeIdList(pd.approvedProfessionIds);
        if (existingApproved.length > 0) {
            report.providersAlreadyApproved += 1;
            continue; // Preserve admin-approved assignments untouched
        }

        const pid = String(prov._id);
        const app = appsByUser.get(pid);
        const offs = offsByUser.get(pid) || [];

        const verifiedRefs = [];
        // Source 1: Approved application offerings
        for (const ao of Array.isArray(app?.selectedOfferings) ? app.selectedOfferings : []) {
            if (ao?.qualificationStatus === 'rejected') continue;
            verifiedRefs.push({
                serviceId: String(ao.serviceGroupId || ''),
                subServiceId: String(ao.subServiceId || ''),
                variantId: String(ao.variantId || 'base'),
                label: [ao.subServiceTitle, ao.variantTitle].filter(Boolean).join(' ') || ao.serviceGroupTitle || '',
            });
        }
        // Source 2: Active moderated-visible ProviderOffering records
        for (const po of offs) {
            verifiedRefs.push({
                serviceId: String(po.serviceGroupId || ''),
                subServiceId: String(po.subServiceId || ''),
                variantId: String(po.variantId || 'base'),
                label: po.title || '',
            });
        }
        // Source 3: Approved providerDetails.selectedOptions / selectedServices (only when isApproved === true)
        if (pd.isApproved === true) {
            for (const opt of Array.isArray(pd.selectedOptions) ? pd.selectedOptions : []) {
                verifiedRefs.push({
                    serviceId: String(opt?.service || ''),
                    subServiceId: String(opt?.subServiceId || ''),
                    variantId: String(opt?.variantId || 'base'),
                    label: opt?.variantName || '',
                });
            }
            for (const sid of normalizeIdList(pd.selectedServices)) {
                if (!verifiedRefs.some((r) => r.serviceId === sid)) {
                    verifiedRefs.push({
                        serviceId: sid,
                        subServiceId: '',
                        variantId: 'base',
                        label: svcById.get(sid)?.title || '',
                    });
                }
            }
        }

        const matchedProfIds = new Set();
        const verifiedSkillKeys = new Set(normalizeSkillList(pd.approvedSkills));
        const ambiguousReasons = [];

        for (const ref of verifiedRefs) {
            const srvDoc = svcById.get(ref.serviceId);
            if (!srvDoc) {
                ambiguousReasons.push(`Referenced service ID ${ref.serviceId} missing from catalog`);
                continue;
            }
            const { subDoc, varDoc } = findCatalogLeafDocs(srvDoc, ref.subServiceId, ref.variantId);
            const eff = resolveEffectiveItemProfessions(srvDoc, subDoc, varDoc);

            if (eff.eligibleProfessionIds.length > 0) {
                for (const id of eff.eligibleProfessionIds) matchedProfIds.add(id);
                const sk = canonicalItemSkillKey(ref.serviceId, ref.subServiceId, ref.variantId);
                if (sk) verifiedSkillKeys.add(sk);
                continue;
            }

            // Fallback strictly to specific item title (NEVER generic category, name, gender, or address)
            const leafTitle = varDoc?.title || varDoc?.name || subDoc?.title || srvDoc.title || ref.label;
            const titleHits = matchProfessionSlugsFromServiceText(leafTitle);
            if (titleHits.length === 1) {
                const profDoc = bySlug.get(titleHits[0]);
                if (profDoc?._id) {
                    matchedProfIds.add(String(profDoc._id));
                    const sk = canonicalItemSkillKey(ref.serviceId, ref.subServiceId, ref.variantId);
                    if (sk) verifiedSkillKeys.add(sk);
                }
            } else if (titleHits.length > 1) {
                for (const sl of titleHits) {
                    const profDoc = bySlug.get(sl);
                    if (profDoc?._id) matchedProfIds.add(String(profDoc._id));
                }
                ambiguousReasons.push(`Item "${leafTitle}" matches multiple candidate roles: ${titleHits.join(', ')}`);
            } else {
                ambiguousReasons.push(`Item "${leafTitle}" has no unambiguous profession mapping`);
            }
        }

        const suggestedIds = Array.from(matchedProfIds);
        const suggestedNames = suggestedIds.map((id) => byId.get(id)?.name || id);

        backup.users.push({
            _id: prov._id,
            approvedProfessionIds: pd.approvedProfessionIds || [],
            pendingProfessionIds: pd.pendingProfessionIds || [],
            approvedSkills: pd.approvedSkills || [],
            professionReviewStatus: pd.professionReviewStatus || 'none',
            professionReviewNote: pd.professionReviewNote || '',
        });

        const canAutoApprove =
            pd.isApproved === true &&
            suggestedIds.length > 0 &&
            ambiguousReasons.length === 0 &&
            verifiedRefs.length > 0;

        if (canAutoApprove) {
            if (APPLY) {
                await User.updateOne(
                    { _id: prov._id },
                    {
                        $set: {
                            'providerDetails.approvedProfessionIds': suggestedIds.map(
                                (id) => new mongoose.Types.ObjectId(id)
                            ),
                            'providerDetails.approvedSkills': Array.from(verifiedSkillKeys),
                            'providerDetails.professionReviewStatus': 'approved',
                            'providerDetails.professionReviewNote':
                                'Migrated strictly from verified offered service IDs.',
                        },
                    }
                );
            }
            report.providersMapped += 1;
        } else {
            const reasons =
                verifiedRefs.length === 0
                    ? ['No verified service offerings found (profile incomplete or unapproved)']
                    : ambiguousReasons.length > 0
                    ? Array.from(new Set(ambiguousReasons))
                    : ['Provider is not yet approved/verified'];

            report.providersFlaggedForReview.push({
                providerId: pid,
                name: prov.name || prov.email,
                isApproved: Boolean(pd.isApproved),
                suggestedProfessions: suggestedNames,
                reasons,
            });

            if (APPLY) {
                await User.updateOne(
                    { _id: prov._id },
                    {
                        $set: {
                            ...(suggestedIds.length > 0
                                ? {
                                      'providerDetails.pendingProfessionIds': suggestedIds.map(
                                          (id) => new mongoose.Types.ObjectId(id)
                                      ),
                                  }
                                : {}),
                            'providerDetails.professionReviewStatus': 'needs_review',
                            'providerDetails.professionReviewNote': `Flagged for admin review: ${reasons.slice(0, 3).join('; ')}`.slice(0, 400),
                        },
                    }
                );
            }
        }
    }

    if (APPLY) {
        fs.mkdirSync(BACKUP_DIR, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupPath = path.join(BACKUP_DIR, `profession-migration-${stamp}.json`);
        fs.writeFileSync(backupPath, JSON.stringify(backup, null, 2), 'utf8');
        console.log(`\nRollback snapshot saved: ${backupPath}`);
    }

    console.log('\n--- SUMMARY ---');
    console.log(`Professions existing: ${alreadyExistingCount} | ${APPLY ? 'seeded' : 'would seed'}: ${seededCount}`);
    console.log(`Services updated: ${report.servicesUpdated}`);
    console.log(`Services flagged unmapped: ${report.servicesFlaggedUnmapped.length}`);
    for (const s of report.servicesFlaggedUnmapped) {
        console.log(`  - [UNMAPPED SERVICE] ${s.title} (${s.category}) id=${s.serviceId} — ${s.reason}`);
    }
    console.log(`Providers already approved (preserved): ${report.providersAlreadyApproved}`);
    console.log(`Providers safely mapped: ${report.providersMapped}`);
    console.log(`Providers flagged for admin review: ${report.providersFlaggedForReview.length}`);
    for (const p of report.providersFlaggedForReview) {
        console.log(
            `  - [REVIEW] ${p.name} id=${p.providerId} approved=${p.isApproved} suggested=[${p.suggestedProfessions.join(', ')}] reasons=[${p.reasons.join(' | ')}]`
        );
    }

    if (!APPLY) {
        console.log('\nDRY-RUN complete. No documents modified. Pass --apply to persist.');
    }
    await mongoose.disconnect();
};

runMigration().catch(async (err) => {
    console.error('Migration failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
