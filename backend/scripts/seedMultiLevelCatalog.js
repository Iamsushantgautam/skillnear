/**
 * Idempotent multi-level catalog seed script for SkillNear-DB.
 *
 * Strictly non-destructive:
 * - Never drops or modifies existing user, booking, review, or verified service records.
 * - Inserts candidate 4-level Service Groups -> Sub-services -> Variants across categories.
 * - Marks every unconfigured candidate item `isActive: false` with `price: null` / `priceInPaise: null`
 *   until an admin configures its real image, INR price, and availability in Admin /categories.
 * - Safe to re-run repeatedly (matches existing records by categoryId + slug).
 *
 * Usage:
 *   node scripts/seedMultiLevelCatalog.js          # dry-run preview
 *   node scripts/seedMultiLevelCatalog.js --apply  # apply to SkillNear-DB
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import User from '../models/User.js';

const APPLY = process.argv.includes('--apply');

const slugify = (v = '') =>
    String(v || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

const buildSub = (title, variants = [], extra = {}) => ({
    title,
    slug: slugify(title),
    description: extra.description || '',
    image: '',
    price: null,
    pricePaise: null,
    priceInPaise: null,
    duration: extra.duration || '',
    inclusions: extra.inclusions || [],
    exclusions: extra.exclusions || [],
    supportedLocations: ['Lucknow'],
    maxQuantity: 10,
    isActive: false,
    isAvailable: false,
    displayOrder: extra.displayOrder ?? 0,
    variants: variants.map((v, idx) => ({
        name: v,
        title: v,
        slug: slugify(v),
        description: '',
        image: '',
        price: null,
        pricePaise: null,
        priceInPaise: null,
        supportedLocations: ['Lucknow'],
        maxQuantity: 10,
        isActive: false,
        isAvailable: false,
        displayOrder: idx,
    })),
});

const CATALOG_BLUEPRINT = [
    {
        categoryMatch: ['plumbers', 'plumber'],
        groups: [
            {
                title: 'Bath Fittings',
                description: 'Bathroom accessory, shower, and fitting installation or repair.',
                subServices: [
                    buildSub('Bath Accessory Installation', [], { displayOrder: 0 }),
                    buildSub('Shower Installation', ['Ceiling Mounted', 'Wall Mounted / Handheld'], { displayOrder: 1 }),
                    buildSub('Shower Repair', [], { displayOrder: 2 }),
                    buildSub('Bathroom Fitting Replacement', [], { displayOrder: 3 }),
                ],
            },
            {
                title: 'Basin & Sink',
                description: 'Washbasin installation, sink blockage, and waste pipe work.',
                subServices: [
                    buildSub('Washbasin Installation', [], { displayOrder: 0 }),
                    buildSub('Sink Blockage Removal', [], { displayOrder: 1 }),
                    buildSub('Waste Pipe Replacement', [], { displayOrder: 2 }),
                ],
            },
            {
                title: 'Grouting',
                description: 'Bathroom and kitchen tile grouting and gap sealing.',
                subServices: [
                    buildSub('Bathroom Tile Grouting', [], { displayOrder: 0 }),
                    buildSub('Kitchen Tile Grouting', [], { displayOrder: 1 }),
                ],
            },
            {
                title: 'Water Filter',
                description: 'Water filter installation and replacement services.',
                subServices: [
                    buildSub('Water Filter Installation', [], { displayOrder: 0 }),
                    buildSub('Water Filter Replacement', [], { displayOrder: 1 }),
                ],
            },
            {
                title: 'Drainage',
                description: 'Drain blockage clearing and drain pipe repair.',
                subServices: [
                    buildSub('Drain Blockage Removal', [], { displayOrder: 0 }),
                    buildSub('Drain Pipe Repair', [], { displayOrder: 1 }),
                ],
            },
            {
                title: 'Toilet',
                description: 'Toilet installation, flush tank repair, and blockage clearing.',
                subServices: [
                    buildSub('Toilet Installation', [], { displayOrder: 0 }),
                    buildSub('Flush Tank Repair', [], { displayOrder: 1 }),
                    buildSub('Toilet Blockage Removal', [], { displayOrder: 2 }),
                ],
            },
            {
                title: 'Tap & Mixer',
                description: 'Tap repair, replacement, and water mixer installation.',
                subServices: [
                    buildSub('Tap Repair', [], { displayOrder: 0 }),
                    buildSub('Tap Replacement', [], { displayOrder: 1 }),
                    buildSub('Water Mixer Installation', [], { displayOrder: 2 }),
                ],
            },
            {
                title: 'Water Tank',
                description: 'Overhead water tank installation and leakage repair.',
                subServices: [
                    buildSub('Water Tank Installation', [], { displayOrder: 0 }),
                    buildSub('Water Tank Leakage Repair', [], { displayOrder: 1 }),
                ],
            },
        ],
    },
    {
        categoryMatch: ['electricians', 'electrician'],
        groups: [
            { title: 'Switches & Sockets', description: 'Switchboard and socket repair or installation.', subServices: [buildSub('Switch / Socket Replacement'), buildSub('Switchboard Repair')] },
            { title: 'Fans', description: 'Ceiling, exhaust, and wall fan services.', subServices: [buildSub('Fan Installation'), buildSub('Fan Repair')] },
            { title: 'Lights', description: 'LED, tube light, and decorative lighting.', subServices: [buildSub('Light Installation'), buildSub('Decorative Lights Installation')] },
            { title: 'Wiring', description: 'Home wiring inspection and minor fault repair.', subServices: [buildSub('Wiring Fault Inspection'), buildSub('New Wiring Point')] },
            { title: 'Doorbells', description: 'Doorbell installation and replacement.', subServices: [buildSub('Doorbell Installation')] },
        ],
    },
    {
        categoryMatch: ['carpenters', 'carpenter'],
        groups: [
            { title: 'Door Repair', description: 'Wooden door alignment, hinges, and minor repairs.', subServices: [buildSub('Door Hinge Repair'), buildSub('Wooden Door Adjustment')] },
            { title: 'Locks & Handles', description: 'Door lock, handle, and smart lock fitting.', subServices: [buildSub('Door Lock Installation'), buildSub('Handle Replacement')] },
            { title: 'Furniture Repair', description: 'Bed, wardrobe, and chair repairs.', subServices: [buildSub('Furniture Assembly'), buildSub('Furniture Repair')] },
            { title: 'Shelves & Wall Mounting', description: 'Curtain rods, shelves, and wall decor drilling.', subServices: [buildSub('Curtain Rod Installation'), buildSub('Drill & Hang Wall Decor')] },
        ],
    },
    {
        categoryMatch: ['salon', 'womens-salon-spa'],
        groups: [
            {
                title: 'Threading',
                description: 'Threading services for eyebrows, face, and neck.',
                subServices: [
                    buildSub('Threading', ['Eyebrow', 'Upper Lip', 'Chin', 'Forehead', 'Full Face']),
                ],
            },
            {
                title: 'Waxing',
                description: 'Waxing services with multiple coverage options.',
                subServices: [
                    buildSub('Waxing', ['Full Arms', 'Half Arms', 'Full Legs']),
                ],
            },
            { title: 'Facial', description: 'Skin cleanup and facial treatments.', subServices: [buildSub('Facial'), buildSub('Cleanup')] },
            { title: 'Manicure & Pedicure', description: 'Hand and foot grooming services.', subServices: [buildSub('Manicure'), buildSub('Pedicure')] },
        ],
    },
    {
        categoryMatch: ['cleaning', 'household-cleaning'],
        groups: [
            { title: 'Bathroom Cleaning', description: 'Deep bathroom scrubbing and sanitization.', subServices: [buildSub('Bathroom Deep Cleaning')] },
            { title: 'Kitchen Cleaning', description: 'Degreasing and kitchen surface cleaning.', subServices: [buildSub('Kitchen Deep Cleaning')] },
            { title: 'Sofa Cleaning', description: 'Fabric and leather sofa shampooing.', subServices: [buildSub('Sofa Cleaning')] },
            { title: 'Full-Home Cleaning', description: 'Comprehensive home cleaning packages.', subServices: [buildSub('Full-Home Cleaning')] },
        ],
    },
    {
        categoryMatch: ['ac-repair', 'appliance-repair'],
        groups: [
            { title: 'AC', description: 'AC inspection, service, and installation.', subServices: [buildSub('AC Service'), buildSub('AC Installation')] },
            { title: 'Washing Machine', description: 'Washing machine checkup and repair.', subServices: [buildSub('Washing Machine Checkup')] },
            { title: 'Refrigerator', description: 'Refrigerator cooling checkup and repair.', subServices: [buildSub('Refrigerator Checkup')] },
            { title: 'Geyser', description: 'Water heater installation and service.', subServices: [buildSub('Geyser Service')] },
            { title: 'Chimney', description: 'Kitchen chimney deep cleaning and repair.', subServices: [buildSub('Chimney Service')] },
            { title: 'Television', description: 'TV wall mount and checkup.', subServices: [buildSub('Television Checkup')] },
            { title: 'Water Purifier', description: 'RO filter service and installation.', subServices: [buildSub('Water Purifier Service')] },
        ],
    },
];

async function run() {
    const dbName = process.env.MONGODB_DB_NAME || 'SkillNear-DB';
    await mongoose.connect(process.env.MONGODB_URI, { dbName });
    console.log(`Connected to ${dbName} (${APPLY ? 'APPLY' : 'DRY-RUN'})`);

    const adminUser = await User.findOne({ role: 'admin' }).select('_id').lean()
        || await User.findOne({}).select('_id').lean();
    if (!adminUser) {
        throw new Error('No user record found to own catalog group documents.');
    }

    const categories = await Category.find({}).lean();
    let created = 0;
    let skipped = 0;

    for (const block of CATALOG_BLUEPRINT) {
        const category = categories.find((c) => block.categoryMatch.includes(c.slug));
        if (!category) {
            console.log(`Skipping missing category: ${block.categoryMatch.join('/')}`);
            continue;
        }

        for (let gIdx = 0; gIdx < block.groups.length; gIdx += 1) {
            const grp = block.groups[gIdx];
            const slug = slugify(grp.title);
            const exists = await Service.findOne({ categoryId: category._id, slug }).select('_id').lean();
            if (exists) {
                skipped += 1;
                continue;
            }

            if (APPLY) {
                await Service.create({
                    provider: adminUser._id,
                    category: category.name,
                    categoryId: category._id,
                    title: grp.title,
                    slug,
                    description: grp.description,
                    price: 0,
                    basePricePaise: 0,
                    currency: 'INR',
                    supportedLocations: ['Lucknow'],
                    location: { city: 'Lucknow', state: 'Uttar Pradesh' },
                    isCatalogManaged: true,
                    businessType: 'service',
                    // Unconfigured candidate groups stay inactive until admin configures real INR pricing & images
                    isActive: false,
                    isApproved: false,
                    displayOrder: 100 + gIdx,
                    subServices: grp.subServices,
                });
            }
            created += 1;
        }
    }

    console.log(JSON.stringify({ mode: APPLY ? 'APPLY' : 'DRY-RUN', groupsCreated: created, groupsSkippedExisting: skipped }, null, 2));
    await mongoose.disconnect();
}

run().catch((err) => {
    console.error('seedMultiLevelCatalog failed:', err.message);
    process.exit(1);
});
