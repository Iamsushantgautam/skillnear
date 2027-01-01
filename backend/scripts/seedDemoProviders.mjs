import dotenv from 'dotenv';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import ProviderApplication from '../models/ProviderApplication.js';
import ProviderOffering from '../models/ProviderOffering.js';
import { evaluateProviderEligibility } from '../utils/bookingEligibility.js';
import { DEFAULT_LAUNCH_CITY } from '../config/launchCities.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export const DEMO_SEED_PREFIX = 'DEMO_SKILLNEAR_SEED_V1';
export const FORBIDDEN_TARGET_DBS = new Set(['skillnear-db', 'production', 'prod', 'main']);

export const DEMO_LOCALITIES = Object.freeze({
    gomtiNagar: {
        localityId: 'lucknow-226010-gomti-nagar',
        localityName: 'Gomti Nagar',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226010',
        coordinates: [80.9969, 26.8505], // [lng, lat]
    },
    aliganj: {
        localityId: 'lucknow-226020-aliganj',
        localityName: 'Aliganj',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226020',
        coordinates: [80.9412, 26.8982], // [lng, lat]
    },
    indiraNagar: {
        localityId: 'lucknow-226016-indira-nagar',
        localityName: 'Indira Nagar',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226016',
        coordinates: [80.9927, 26.8891], // [lng, lat]
    },
    hazratganj: {
        localityId: 'lucknow-226001-hazratganj',
        localityName: 'Hazratganj',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226001',
        coordinates: [80.9462, 26.8467],
    },
    mahanagar: {
        localityId: 'lucknow-226012-mahanagar',
        localityName: 'Mahanagar',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226012',
        coordinates: [80.9535, 26.8744],
    },
    alambagh: {
        localityId: 'lucknow-226004-alambagh',
        localityName: 'Alambagh',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226004',
        coordinates: [80.9037, 26.8124],
    },
    chowk: {
        localityId: 'lucknow-226003-chowk',
        localityName: 'Chowk',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226003',
        coordinates: [80.9102, 26.8685],
    },
    aminabad: {
        localityId: 'lucknow-226018-aminabad',
        localityName: 'Aminabad',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226018',
        coordinates: [80.9248, 26.8469],
    },
    rajajipuram: {
        localityId: 'lucknow-226006-rajajipuram',
        localityName: 'Rajajipuram',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226006',
        coordinates: [80.8842, 26.8549],
    },
    jankipuram: {
        localityId: 'lucknow-226021-jankipuram',
        localityName: 'Jankipuram',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226021',
        coordinates: [80.9467, 26.9245],
    },
    vikasNagar: {
        localityId: 'lucknow-226022-vikas-nagar',
        localityName: 'Vikas Nagar',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226022',
        coordinates: [80.9621, 26.9006],
    },
    indiraNagarWest: {
        localityId: 'lucknow-226007-indira-nagar-west',
        localityName: 'Indira Nagar (West)',
        city: 'Lucknow',
        state: 'Uttar Pradesh',
        pincode: '226007',
        coordinates: [80.9776, 26.8856],
    },
});

const DEFAULT_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    isAvailable: dayOfWeek !== 0,
    startHour: '09:00',
    endHour: '19:00',
}));

/**
 * Exactly 12 synthetic demo providers (3 per category: Plumbers, Carpenters, Cleaning, Electricians).
 * Strictly isolated to their own category; uses reserved `@demo.skillnear.test` emails and test phones.
 */
export const DEMO_PROVIDER_SPECS = Object.freeze([
    // --- Plumbers (3) ---
    {
        seedKey: `${DEMO_SEED_PREFIX}:plumber-1`,
        username: 'demo_plumber_gomti_01',
        name: 'Demo Rajesh Verma',
        email: 'demo.plumber.01@demo.skillnear.test',
        phone: '+910000000101',
        categorySlug: 'plumbers',
        title: 'Plumbing & Bath Fittings Specialist (Demo)',
        about: 'Synthetic demo provider profile for testing plumbing dispatch, tap repairs, and bath fittings.',
        experienceYears: 8,
        street: 'Vibhuti Khand, Block C-14',
        locality: { ...DEMO_LOCALITIES.gomtiNagar, radiusKm: 8, coordinates: [80.9969, 26.8505] },
        serviceTitles: ['Tap & Mixer', 'Toilet', 'Bath Fittings'],
        hourlyRateInPaise: 35000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:plumber-2`,
        username: 'demo_plumber_aliganj_02',
        name: 'Demo Imran Siddiqui',
        email: 'demo.plumber.02@demo.skillnear.test',
        phone: '+910000000102',
        categorySlug: 'plumbers',
        title: 'Basin, Sink & Water Filter Technician (Demo)',
        about: 'Synthetic demo provider covering basin installations, water filters, and tile grouting.',
        experienceYears: 6,
        street: 'Sector H, Near Kapoorthala Crossing',
        locality: { ...DEMO_LOCALITIES.aliganj, radiusKm: 7, coordinates: [80.9412, 26.8982] },
        serviceTitles: ['Basin & Sink', 'Water Filter', 'Grouting'],
        hourlyRateInPaise: 30000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:plumber-3`,
        username: 'demo_plumber_indira_03',
        name: 'Demo Manoj Tiwari',
        email: 'demo.plumber.03@demo.skillnear.test',
        phone: '+910000000103',
        categorySlug: 'plumbers',
        title: 'Tap Repair Technician (Demo)',
        about: 'Synthetic demo provider covering tap repairs and bath fittings in Indira Nagar.',
        experienceYears: 4,
        street: 'Block B-22, Near Bhootnath Market',
        locality: { ...DEMO_LOCALITIES.indiraNagar, radiusKm: 6, coordinates: [80.9927, 26.8891] },
        serviceTitles: ['Tap & Mixer'],
        restrictToSubTitle: 'Tap Repair',
        hourlyRateInPaise: 25000,
    },

    // --- Carpenters (3) ---
    {
        seedKey: `${DEMO_SEED_PREFIX}:carpenter-1`,
        username: 'demo_carpenter_gomti_01',
        name: 'Demo Sunil Sharma',
        email: 'demo.carpenter.01@demo.skillnear.test',
        phone: '+910000000104',
        categorySlug: 'carpenters',
        title: 'Door & Furniture Carpenter (Demo)',
        about: 'Synthetic demo carpenter for door repair and bed assembly workflows.',
        experienceYears: 10,
        street: 'Janpath Road, Near Hazratganj Chauraha',
        locality: { ...DEMO_LOCALITIES.hazratganj, radiusKm: 8, coordinates: [80.9462, 26.8467] },
        serviceTitles: ['Door', 'Bed'],
        hourlyRateInPaise: 40000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:carpenter-2`,
        username: 'demo_carpenter_aliganj_02',
        name: 'Demo Arvind Vishwakarma',
        email: 'demo.carpenter.02@demo.skillnear.test',
        phone: '+910000000105',
        categorySlug: 'carpenters',
        title: 'Home Fittings & Door Specialist (Demo)',
        about: 'Synthetic demo carpenter for clothes hanger installations and door adjustments.',
        experienceYears: 7,
        street: 'Gole Market Lane, Sector B',
        locality: { ...DEMO_LOCALITIES.mahanagar, radiusKm: 7, coordinates: [80.9535, 26.8744] },
        serviceTitles: ['Clothes hanger', 'Door'],
        hourlyRateInPaise: 35000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:carpenter-3`,
        username: 'demo_carpenter_indira_03',
        name: 'Demo Deepak Maurya',
        email: 'demo.carpenter.03@demo.skillnear.test',
        phone: '+910000000106',
        categorySlug: 'carpenters',
        title: 'Installation Carpenter (Demo)',
        about: 'Synthetic demo carpenter for ceiling/wall hanger and bed installations.',
        experienceYears: 5,
        street: 'Kanpur Road, Near Phoenix Mall',
        locality: { ...DEMO_LOCALITIES.alambagh, radiusKm: 7, coordinates: [80.9037, 26.8124] },
        serviceTitles: ['Clothes hanger', 'Bed'],
        hourlyRateInPaise: 32000,
    },

    // --- Cleaning (3) ---
    {
        seedKey: `${DEMO_SEED_PREFIX}:cleaning-1`,
        username: 'demo_cleaning_gomti_01',
        name: 'Demo Sunita Devi',
        email: 'demo.cleaning.01@demo.skillnear.test',
        phone: '+910000000107',
        categorySlug: 'cleaning',
        title: 'Home Deep Cleaning Lead (Demo)',
        about: 'Synthetic demo cleaning profile for bathroom, kitchen, and full-home deep cleaning.',
        experienceYears: 6,
        street: 'Koneshwar Temple Road, House 18',
        locality: { ...DEMO_LOCALITIES.chowk, radiusKm: 8, coordinates: [80.9102, 26.8685] },
        serviceTitles: ['Bathroom Cleaning', 'Kitchen Cleaning', 'Full-Home Cleaning'],
        hourlyRateInPaise: 28000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:cleaning-2`,
        username: 'demo_cleaning_aliganj_02',
        name: 'Demo Kavita Yadav',
        email: 'demo.cleaning.02@demo.skillnear.test',
        phone: '+910000000108',
        categorySlug: 'cleaning',
        title: 'Sofa & Bathroom Cleaning Expert (Demo)',
        about: 'Synthetic demo cleaning profile specializing in sofa sanitization and bathroom cleaning.',
        experienceYears: 5,
        street: 'Latouche Road, Near Jhandewala Park',
        locality: { ...DEMO_LOCALITIES.aminabad, radiusKm: 7, coordinates: [80.9248, 26.8469] },
        serviceTitles: ['Sofa Cleaning', 'Bathroom Cleaning'],
        hourlyRateInPaise: 26000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:cleaning-3`,
        username: 'demo_cleaning_indira_03',
        name: 'Demo Neha Gupta',
        email: 'demo.cleaning.03@demo.skillnear.test',
        phone: '+910000000109',
        categorySlug: 'cleaning',
        title: 'Kitchen & Home Hygiene Pro (Demo)',
        about: 'Synthetic demo cleaning profile covering kitchen degreasing and full-home cleaning.',
        experienceYears: 4,
        street: 'Block E-41, Near Mini Stadium',
        locality: { ...DEMO_LOCALITIES.rajajipuram, radiusKm: 7, coordinates: [80.8842, 26.8549] },
        serviceTitles: ['Kitchen Cleaning', 'Full-Home Cleaning'],
        hourlyRateInPaise: 25000,
    },

    // --- Electricians (3) ---
    {
        seedKey: `${DEMO_SEED_PREFIX}:electrician-1`,
        username: 'demo_electrician_gomti_01',
        name: 'Demo Amit Srivastava',
        email: 'demo.electrician.01@demo.skillnear.test',
        phone: '+910000000110',
        categorySlug: 'electricians',
        title: 'Switches, Smart Home & Fan Electrician (Demo)',
        about: 'Synthetic demo electrician for switchboards, smart switches, and ceiling fans.',
        experienceYears: 9,
        street: 'Sector F, Engineering College Road',
        locality: { ...DEMO_LOCALITIES.jankipuram, radiusKm: 8, coordinates: [80.9467, 26.9245] },
        serviceTitles: ['Switches & Sockets', 'Fans'],
        hourlyRateInPaise: 35000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:electrician-2`,
        username: 'demo_electrician_aliganj_02',
        name: 'Demo Vivek Mishra',
        email: 'demo.electrician.02@demo.skillnear.test',
        phone: '+910000000111',
        categorySlug: 'electricians',
        title: 'Lighting & Wiring Electrician (Demo)',
        about: 'Synthetic demo electrician covering decorative lights, wiring inspection, and sockets.',
        experienceYears: 7,
        street: 'Sector 4, Near Lekhraj Market',
        locality: { ...DEMO_LOCALITIES.vikasNagar, radiusKm: 7, coordinates: [80.9621, 26.9006] },
        serviceTitles: ['Lights', 'Wiring', 'Switches & Sockets'],
        restrictToSubTitle: 'Switchboard Repair',
        hourlyRateInPaise: 33000,
    },
    {
        seedKey: `${DEMO_SEED_PREFIX}:electrician-3`,
        username: 'demo_electrician_indira_03',
        name: 'Demo Pradeep Kumar',
        email: 'demo.electrician.03@demo.skillnear.test',
        phone: '+910000000112',
        categorySlug: 'electricians',
        title: 'Doorbell & Fan Installation Pro (Demo)',
        about: 'Synthetic demo electrician covering doorbell and ceiling/exhaust fan installations.',
        experienceYears: 5,
        street: 'Faizabad Road, Near Munshipulia Crossing',
        locality: { ...DEMO_LOCALITIES.indiraNagarWest, radiusKm: 6, coordinates: [80.9776, 26.8856] },
        serviceTitles: ['Doorbells', 'Fans'],
        hourlyRateInPaise: 29000,
    },
]);

export const isForbiddenProductionDb = (dbName = '') => {
    const clean = String(dbName || '').trim().toLowerCase();
    const configuredMain = String(process.env.MONGODB_DB_NAME || 'SkillNear-DB').trim().toLowerCase();
    if (!clean) return true;
    return FORBIDDEN_TARGET_DBS.has(clean) || clean === configuredMain;
};

const parseArg = (name, fallback = '') => {
    const found = process.argv.find((a) => a.startsWith(`--${name}=`));
    return found ? found.slice(name.length + 3).trim() : fallback;
};

const resolveOfferingsForSpec = (spec, categoriesBySlug, servicesByCatAndTitle) => {
    const cat = categoriesBySlug.get(spec.categorySlug);
    if (!cat) {
        throw new Error(`Missing required category slug in catalog: "${spec.categorySlug}"`);
    }

    const offerings = [];
    for (const srvTitle of spec.serviceTitles) {
        const srv = servicesByCatAndTitle.get(`${spec.categorySlug}::${srvTitle.toLowerCase()}`);
        if (!srv) continue;

        const subs = Array.isArray(srv.subServices) ? srv.subServices : [];
        if (spec.restrictToSubTitle) {
            const matchedSub = subs.find(
                (s) => String(s.title || '').toLowerCase() === spec.restrictToSubTitle.toLowerCase()
            );
            if (matchedSub) {
                offerings.push({
                    categoryId: cat._id,
                    categorySlug: cat.slug,
                    categoryName: cat.name,
                    serviceGroupId: srv._id,
                    serviceGroupTitle: srv.title,
                    subServiceId: String(matchedSub._id),
                    subServiceTitle: matchedSub.title,
                    variantId: 'base',
                    variantTitle: '',
                    bookingMode: 'BOTH',
                    fixedPriceInPaise: Math.max(0, Math.round(Number(matchedSub.price || srv.price || 199) * 100)),
                    hourlyRateInPaise: spec.hourlyRateInPaise,
                    localityIds: [spec.locality.localityId],
                    qualificationStatus: 'verified',
                });
                continue;
            }
        }

        // Whole service-group capability (descendants inherit cleanly under this canonical service ID)
        offerings.push({
            categoryId: cat._id,
            categorySlug: cat.slug,
            categoryName: cat.name,
            serviceGroupId: srv._id,
            serviceGroupTitle: srv.title,
            subServiceId: '',
            subServiceTitle: '',
            variantId: 'base',
            variantTitle: '',
            bookingMode: 'BOTH',
            fixedPriceInPaise: Math.max(0, Math.round(Number(srv.price || 249) * 100)),
            hourlyRateInPaise: spec.hourlyRateInPaise,
            localityIds: [spec.locality.localityId],
            qualificationStatus: 'verified',
        });
    }

    if (offerings.length === 0) {
        throw new Error(`No matching catalog services found for demo provider "${spec.seedKey}"`);
    }
    return { cat, offerings };
};

const run = async () => {
    const isApply = process.argv.includes('--apply');
    const isCleanup = process.argv.includes('--cleanup');
    const allowActiveDb = process.argv.includes('--allow-active-db');
    const targetDb = parseArg('db', process.env.DEMO_SEED_DB_NAME || 'SkillNear-Test');
    const catalogSourceDb = parseArg('catalog-source-db', process.env.MONGODB_DB_NAME || 'SkillNear-DB');

    if ((isApply || isCleanup) && isForbiddenProductionDb(targetDb) && !allowActiveDb) {
        console.error(
            `REFUSING to run ${isCleanup ? '--cleanup' : '--apply'} against protected database "${targetDb}". Use an isolated test DB such as --db=SkillNear-Test (or pass --allow-active-db only when explicitly intended).`
        );
        process.exit(1);
    }

    const mongoUri = process.env.DEMO_MONGODB_URI || process.env.MONGODB_URI;
    if (!mongoUri) {
        console.error('Missing DEMO_MONGODB_URI or MONGODB_URI.');
        process.exit(1);
    }

    // 1. Read active catalog READ-ONLY from catalogSourceDb
    const sourceConn = await mongoose.createConnection(mongoUri, {
        dbName: catalogSourceDb,
        serverSelectionTimeoutMS: 10000,
    }).asPromise();

    let sourceCategories;
    let sourceServices;
    try {
        [sourceCategories, sourceServices] = await Promise.all([
            sourceConn.db.collection('categories').find({ isActive: { $ne: false } }).toArray(),
            sourceConn.db.collection('services').find({ isActive: { $ne: false } }).toArray(),
        ]);
    } finally {
        await sourceConn.close();
    }

    const categoriesBySlug = new Map(sourceCategories.map((c) => [String(c.slug || '').toLowerCase(), c]));
    const servicesByCatAndTitle = new Map();
    const servicesById = new Map();
    for (const s of sourceServices) {
        const cat = sourceCategories.find((c) => String(c._id) === String(s.categoryId));
        if (cat) {
            servicesByCatAndTitle.set(`${String(cat.slug).toLowerCase()}::${String(s.title || '').toLowerCase()}`, s);
        }
        servicesById.set(String(s._id), s);
    }

    console.log(`\n=== SKILLNEAR 12 DEMO PROVIDERS (${isCleanup ? 'CLEANUP' : isApply ? 'APPLY' : 'DRY-RUN'}) ===`);
    console.log(`Catalog source (read-only): ${catalogSourceDb} (${sourceCategories.length} categories, ${sourceServices.length} services)`);
    console.log(`Target test database:       ${targetDb}`);

    // Build all 12 provider records and run matching matrix verification
    const built = DEMO_PROVIDER_SPECS.map((spec, idx) => {
        const { cat, offerings } = resolveOfferingsForSpec(spec, categoriesBySlug, servicesByCatAndTitle);
        const serviceIds = [...new Set(offerings.map((o) => String(o.serviceGroupId)))];
        const optionsList = offerings.map((off) => ({
            service: off.serviceGroupId,
            subServiceId: off.subServiceId || '',
            variantId: off.variantId || 'base',
            variantName: [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') || off.serviceGroupTitle,
        }));
        const locEntry = {
            localityId: spec.locality.localityId,
            state: spec.locality.state,
            city: spec.locality.city,
            pincode: spec.locality.pincode,
            localityName: spec.locality.localityName,
            radiusKm: spec.locality.radiusKm,
            coordinates: { type: 'Point', coordinates: spec.locality.coordinates },
        };
        const userPreview = {
            _id: new mongoose.Types.ObjectId(crypto.createHash('sha256').update(spec.seedKey).digest('hex').slice(0, 24)),
            role: 'provider',
            isBanned: false,
            isActive: true,
            address: {
                locality: spec.locality.localityName,
                city: spec.locality.city,
                state: spec.locality.state,
                pincode: spec.locality.pincode,
                zipCode: spec.locality.pincode,
                country: 'India',
            },
            geoCoordinates: { type: 'Point', coordinates: spec.locality.coordinates },
            providerDetails: {
                isApproved: true,
                availability: true,
                enabledBookingModes: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
                supportedPincodes: [spec.locality.pincode],
                serviceLocations: [locEntry],
                selectedCategories: [cat.slug],
                selectedCategoryIds: [cat._id],
                selectedServices: serviceIds,
                selectedOptions: optionsList,
            },
        };
        return { idx, spec, cat, offerings, serviceIds, optionsList, locEntry, userPreview };
    });

    // Print table (NO passwords or secrets!)
    console.log('\n| # | Demo Provider | Category | Supported Services | Locality (PIN) | Coords [lng, lat] | Radius | Login Email |');
    console.log('|---|---|---|---|---|---|---|---|');
    for (const row of built) {
        const svcNames = row.offerings
            .map((o) => (o.subServiceTitle ? `${o.serviceGroupTitle} > ${o.subServiceTitle}` : o.serviceGroupTitle))
            .join(', ');
        console.log(
            `| ${row.idx + 1} | ${row.spec.name} | ${row.cat.name} | ${svcNames} | ${row.spec.locality.localityName} (${row.spec.locality.pincode}) | [${row.spec.locality.coordinates.join(', ')}] | ${row.spec.locality.radiusKm}km | ${row.spec.email} |`
        );
    }

    // Run strict matching verification matrix against the built 12 providers
    const tapSrv = servicesByCatAndTitle.get('plumbers::tap & mixer');
    const tapSub = tapSrv?.subServices?.find((s) => /tap repair/i.test(s.title));
    if (tapSrv && tapSub) {
        const gomtiTapBooking = {
            user: '880000000000000000000099',
            bookingMode: 'FIXED_PRICE',
            address: { city: 'Lucknow', pincode: '226010', lat: 26.8505, lng: 80.9969 },
            items: [
                {
                    service: tapSrv._id,
                    categoryId: String(tapSrv.categoryId),
                    subServiceId: String(tapSub._id),
                    variantId: 'base',
                },
            ],
        };
        const matched = built.filter((r) =>
            evaluateProviderEligibility(r.userPreview, gomtiTapBooking, servicesById, {
                offerings: r.offerings,
                extraServiceLocations: [r.locEntry],
            }).eligible
        );
        const nonPlumbers = matched.filter((r) => r.cat.slug !== 'plumbers');
        console.log(
            `\nMatching Test [Plumbers > Tap & Mixer > Tap Repair @ Gomti Nagar 226010]: matched=${matched.length} (${matched.map((m) => m.spec.username).join(', ')}), nonPlumbersLeaked=${nonPlumbers.length}`
        );
    }

    if (!isApply && !isCleanup) {
        console.log('\nDRY-RUN COMPLETE. Zero documents were written to any database.');
        console.log(`Seed into isolated test DB:   node backend/scripts/seedDemoProviders.mjs --db=${targetDb} --apply`);
        console.log(`Clean up isolated test DB:    node backend/scripts/seedDemoProviders.mjs --db=${targetDb} --cleanup\n`);
        return;
    }

    await mongoose.connect(mongoUri, { dbName: targetDb, serverSelectionTimeoutMS: 10000 });
    try {
        if (isCleanup) {
            const demoUsers = await User.find({ username: /^demo_(plumber|carpenter|cleaning|electrician)_/ })
                .select('_id username')
                .lean();
            const demoUserIds = demoUsers.map((u) => u._id);
            const [offRes, appRes, userRes] = await Promise.all([
                ProviderOffering.deleteMany({ providerId: { $in: demoUserIds } }),
                ProviderApplication.deleteMany({ applicationNumber: /^DEMO-APP-V1-/ }),
                User.deleteMany({ _id: { $in: demoUserIds } }),
            ]);
            console.log('\nCleanup complete:', {
                deletedUsers: userRes.deletedCount || 0,
                deletedApplications: appRes.deletedCount || 0,
                deletedOfferings: offRes.deletedCount || 0,
            });
            return;
        }

        // Ensure isolated test DB holds read-only copies of active categories/services for full ref integrity
        const [existingCats, existingSrvs] = await Promise.all([
            Category.countDocuments({}),
            Service.countDocuments({}),
        ]);
        if (existingCats === 0 && sourceCategories.length > 0) {
            await Category.collection.insertMany(sourceCategories, { ordered: false }).catch(() => {});
        }
        if (existingSrvs === 0 && sourceServices.length > 0) {
            await Service.collection.insertMany(sourceServices, { ordered: false }).catch(() => {});
        }

        // Strong test-only credential (never logged!)
        const rawPassword = process.env.DEMO_PROVIDER_PASSWORD || crypto.randomBytes(24).toString('base64url');
        const passwordHash = await bcrypt.hash(rawPassword, 10);

        for (const row of built) {
            const [lng, lat] = row.spec.locality.coordinates;
            const street = row.spec.street || `${row.spec.locality.localityName}, Lucknow`;
            const formattedAddress = [
                street,
                row.spec.locality.localityName,
                row.spec.locality.city,
                row.spec.locality.state,
                row.spec.locality.pincode,
            ]
                .filter(Boolean)
                .join(', ');
            const nowTs = new Date();
            const user = await User.findOneAndUpdate(
                { email: row.spec.email },
                {
                    $set: {
                        name: row.spec.name,
                        fullName: row.spec.name,
                        username: row.spec.username,
                        phone: row.spec.phone,
                        role: 'provider',
                        activeMode: 'provider',
                        isActive: true,
                        isBanned: false,
                        isEmailVerified: false, // disables real email verification workflows
                        avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(row.spec.name)}&background=0f0f0f&color=ffffff&size=256`,
                        address: {
                            street,
                            locality: row.spec.locality.localityName,
                            city: row.spec.locality.city,
                            state: row.spec.locality.state,
                            pincode: row.spec.locality.pincode,
                            zipCode: row.spec.locality.pincode,
                            country: 'India',
                        },
                        addresses: [
                            {
                                label: 'Work',
                                street,
                                floor: '',
                                landmark: `Near ${row.spec.locality.localityName}`,
                                locality: row.spec.locality.localityName,
                                city: row.spec.locality.city,
                                state: row.spec.locality.state,
                                pincode: row.spec.locality.pincode,
                                country: 'India',
                                receiverName: row.spec.name,
                                receiverPhone: row.spec.phone.replace(/^\+91/, ''),
                                instructions: 'Demo provider service base location',
                                lat,
                                lng,
                                isDefault: true,
                                timestamp: nowTs,
                            },
                        ],
                        geoCoordinates: { type: 'Point', coordinates: [lng, lat] },
                        locationHistory: [
                            {
                                latitude: lat,
                                longitude: lng,
                                address: formattedAddress,
                                city: row.spec.locality.city,
                                state: row.spec.locality.state,
                                pincode: row.spec.locality.pincode,
                                timestamp: nowTs,
                            },
                        ],
                        providerDetails: {
                            isApproved: true,
                            verificationStatus: 'verified',
                            providerType: 'Services',
                            title: row.spec.title,
                            about: row.spec.about,
                            experienceYears: row.spec.experienceYears,
                            availability: true,
                            profileVisible: true,
                            enabledBookingModes: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
                            supportedPincodes: [row.spec.locality.pincode],
                            serviceLocations: [row.locEntry],
                            serviceAreas: [row.spec.locality.localityName],
                            weeklySchedule: DEFAULT_SCHEDULE,
                            selectedCategories: [row.cat.slug],
                            selectedCategoryIds: [row.cat._id],
                            selectedServices: row.serviceIds,
                            selectedOptions: row.optionsList,
                        },
                    },
                    $setOnInsert: {
                        password: passwordHash,
                    },
                },
                { upsert: true, new: true }
            );

            const appNumber = `DEMO-APP-V1-${String(row.idx + 1).padStart(3, '0')}`;
            await ProviderApplication.findOneAndUpdate(
                { applicationNumber: appNumber, revision: 1 },
                {
                    $set: {
                        userId: user._id,
                        isLatestRevision: true,
                        personalDetails: {
                            fullName: row.spec.name,
                            email: row.spec.email,
                            phone: row.spec.phone,
                            businessName: `${row.spec.name} Services (Demo)`,
                        },
                        professionalDetails: {
                            title: row.spec.title,
                            experienceYears: row.spec.experienceYears,
                            description: row.spec.about,
                        },
                        serviceLocations: [row.locEntry],
                        documents: [], // intentionally no fabricated identity documents
                        selectedOfferings: row.offerings,
                        weeklySchedule: DEFAULT_SCHEDULE,
                        termsAccepted: true,
                        accuracyConfirmed: true,
                        documentConsentAccepted: false,
                        status: 'APPROVED',
                        submittedAt: new Date(),
                        approvalDate: new Date(),
                        reviewNotes: `DEMO_TEST_ONLY (${row.spec.seedKey}) — no real identity verified.`,
                    },
                },
                { upsert: true, new: true }
            );

            for (const off of row.offerings) {
                await ProviderOffering.findOneAndUpdate(
                    {
                        providerId: user._id,
                        categoryId: off.categoryId,
                        serviceGroupId: off.serviceGroupId,
                        subServiceId: off.subServiceId || '',
                        variantId: off.variantId || 'base',
                    },
                    {
                        $set: {
                            title: off.subServiceTitle || off.serviceGroupTitle,
                            description: row.spec.about,
                            hourlyRateInPaise: off.hourlyRateInPaise,
                            supportedLocations: [DEFAULT_LAUNCH_CITY.city, row.spec.locality.pincode],
                            isActive: true,
                            isModeratedHidden: false,
                        },
                    },
                    { upsert: true, new: true }
                );
            }
        }

        const totalSeeded = await User.countDocuments({ username: /^demo_(plumber|carpenter|cleaning|electrician)_/ });
        console.log(`\nSeed complete in DB "${targetDb}". Total demo provider accounts: ${totalSeeded} (passwords NOT logged).\n`);
    } finally {
        await mongoose.disconnect();
    }
};

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectCli) {
    run().catch((err) => {
        console.error('Demo seed failed:', err.message);
        process.exit(1);
    });
}
