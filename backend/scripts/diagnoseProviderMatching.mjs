import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import Service from '../models/Service.js';
import Category from '../models/Category.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderOffering from '../models/ProviderOffering.js';
import {
    isProviderEligibleForBookingMode,
    isProviderEligibleForItems,
    isProviderLocationEligible,
} from '../utils/bookingEligibility.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const toId = (v) => (v ? String(v._id || v) : '');

const run = async () => {
    const conn = await connectDB();
    console.log('\n=== SKILLNEAR-DB PROVIDER MATCHING DIAGNOSTIC (READ-ONLY) ===');
    console.log('Database:', conn.connection.name);

    const [categories, services, providers, apps, offerings] = await Promise.all([
        Category.find({}).select('_id name slug isActive').lean(),
        Service.find({}).select('_id title slug category categoryId isActive isApproved subServices variants').lean(),
        User.find({ role: 'provider' }).select('_id role isBanned isActive providerDetails address geoCoordinates').lean(),
        ProviderApplication.find({}).select('_id userId status isLatestRevision selectedOfferings serviceLocations categoryConsultations weeklySchedule').lean(),
        ProviderOffering.find({}).lean(),
    ]);

    console.log('\nCounts:', {
        categories: categories.length,
        services: services.length,
        providers: providers.length,
        providerApplications: apps.length,
        providerOfferings: offerings.length,
    });

    console.log('\n--- Categories ---');
    for (const c of categories) {
        console.log(`  cat=${toId(c._id)} | name="${c.name}" | slug="${c.slug}" | active=${c.isActive}`);
    }

    console.log('\n--- Services (with subServices/variants count) ---');
    const servicesById = new Map(services.map((s) => [toId(s._id), s]));
    for (const s of services) {
        const subs = Array.isArray(s.subServices) ? s.subServices : [];
        const vars = Array.isArray(s.variants) ? s.variants : [];
        console.log(`  srv=${toId(s._id)} | catId=${toId(s.categoryId)} | cat="${s.category || ''}" | title="${s.title}" | active=${s.isActive} | approved=${s.isApproved} | subs=${subs.length} | topVars=${vars.length}`);
        for (const sub of subs) {
            const subVars = Array.isArray(sub.variants) ? sub.variants : [];
            console.log(`    sub=${toId(sub._id)} | title="${sub.title}" | active=${sub.isActive !== false} | subVars=${subVars.length}`);
            for (const v of subVars) {
                console.log(`      var=${toId(v._id)} | title="${v.title || v.name}" | active=${v.isActive !== false}`);
            }
        }
        for (const v of vars) {
            console.log(`    topVar=${toId(v._id)} | title="${v.title || v.name}" | active=${v.isActive !== false}`);
        }
    }

    console.log('\n--- Providers (NO PII) ---');
    for (const p of providers) {
        const pd = p.providerDetails || {};
        console.log(`  provider=${toId(p._id)} | active=${p.isActive} | banned=${p.isBanned} | isApproved=${pd.isApproved} | availability=${pd.availability}`);
        console.log(`    address: city="${p.address?.city || ''}" | pincode="${p.address?.pincode || ''}" | coords=${JSON.stringify(p.geoCoordinates?.coordinates || [])}`);
        console.log(`    modes=${JSON.stringify(pd.enabledBookingModes || [])} | supportedPincodes=${JSON.stringify(pd.supportedPincodes || [])}`);
        console.log(`    selectedCategoryIds=${JSON.stringify(pd.selectedCategoryIds || [])}`);
        console.log(`    selectedServices=${JSON.stringify(pd.selectedServices || [])}`);
        console.log(`    selectedOptions(${(pd.selectedOptions || []).length})=${JSON.stringify((pd.selectedOptions || []).slice(0, 15))}`);
    }

    console.log('\n--- Provider Applications ---');
    for (const a of apps) {
        console.log(`  app=${toId(a._id)} | user=${toId(a.userId)} | status=${a.status} | latest=${a.isLatestRevision}`);
        console.log(`    selectedOfferings(${(a.selectedOfferings || []).length}):`);
        for (const off of a.selectedOfferings || []) {
            console.log(`      cat=${toId(off.categoryId)}(${off.categorySlug}) | grp=${toId(off.serviceGroupId)}(${off.serviceGroupTitle}) | sub=${off.subServiceId || '-'}("${off.subServiceTitle || ''}") | var=${off.variantId || '-'}("${off.variantTitle || ''}") | mode=${off.bookingMode} | qual=${off.qualificationStatus}`);
        }
        console.log(`    serviceLocations=${JSON.stringify(a.serviceLocations || [])}`);
    }

    console.log('\n--- Provider Offerings ---');
    for (const o of offerings) {
        console.log(`  offering=${toId(o._id)} | provider=${toId(o.providerId)} | catId=${toId(o.categoryId)} | grpId=${toId(o.serviceGroupId)} | subId=${o.subServiceId || ''} | varId=${o.variantId || ''} | title="${o.title}" | active=${o.isActive} | hidden=${o.isModeratedHidden} | locs=${JSON.stringify(o.supportedLocations)}`);
    }

    // Trace every service item against every provider
    if (providers.length > 0 && services.length > 0) {
        console.log('\n--- Live Eligibility Matrix (Sample Items -> Each Provider) ---');
        for (const p of providers) {
            for (const s of services) {
                const subs = Array.isArray(s.subServices) ? s.subServices : [];
                const sampleItems = [];
                if (subs.length > 0) {
                    const sub = subs[0];
                    const v = Array.isArray(sub.variants) && sub.variants[0] ? sub.variants[0] : null;
                    sampleItems.push({
                        service: s._id,
                        categoryId: toId(s.categoryId),
                        subServiceId: toId(sub._id),
                        variantId: v ? toId(v._id) : 'base',
                        label: `${s.title} > ${sub.title}${v ? ` > ${v.title || v.name}` : ''}`,
                    });
                } else {
                    sampleItems.push({
                        service: s._id,
                        categoryId: toId(s.categoryId),
                        subServiceId: '',
                        variantId: 'base',
                        label: s.title,
                    });
                }
                for (const item of sampleItems) {
                    const modeOk = isProviderEligibleForBookingMode(p, 'FIXED_PRICE');
                    const itemsOk = isProviderEligibleForItems(p, [item], servicesById);
                    const locOk226001 = isProviderLocationEligible(p, { city: 'Lucknow', pincode: '226001' });
                    const locOk226010 = isProviderLocationEligible(p, { city: 'Lucknow', pincode: '226010' });
                    const locOk226021 = isProviderLocationEligible(p, { city: 'Lucknow', pincode: '226021' });
                    const isSameCat = toId(s.categoryId) === '6b32b5df7f513a0130e77019';
                    if (itemsOk || isSameCat) {
                        console.log(`  [${item.label}] -> prov=${toId(p._id)}: modeOk=${modeOk}, itemsOk=${itemsOk}, loc226001=${locOk226001}, loc226010=${locOk226010}, loc226021=${locOk226021}`);
                    }
                }
            }
        }
    }

    await mongoose.disconnect();
    console.log('\n=== DIAGNOSTIC COMPLETE ===\n');
};

run().catch(async (err) => {
    console.error('Diagnostic failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
