import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import ServiceDetail from '../models/ServiceDetail.js';
import { normalizeBannerSlides } from '../utils/serviceDetailHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const APPLY = process.argv.includes('--apply');

/**
 * Idempotent backfill: copies any legacy single `howItWorks.image` into
 * `howItWorks.images[0]` without deleting the legacy field or modifying other items.
 */
const run = async () => {
    const conn = await connectDB();
    console.log(`\n=== BACKFILL SERVICE DETAIL BANNERS (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===`);
    console.log('Database:', conn.connection.name);

    const docs = await ServiceDetail.find({
        'howItWorks.image': { $exists: true, $nin: ['', null] },
    }).lean();

    let updated = 0;
    for (const doc of docs) {
        const existingImages = Array.isArray(doc.howItWorks?.images) ? doc.howItWorks.images : [];
        if (existingImages.length > 0) continue;
        const backfilled = normalizeBannerSlides([], doc.howItWorks.image);
        if (backfilled.length === 0) continue;
        console.log(`  serviceId=${doc.serviceId} subServiceId=${doc.subServiceId} -> backfill ${backfilled[0].url}`);
        if (APPLY) {
            await ServiceDetail.updateOne(
                { _id: doc._id },
                {
                    $set: {
                        'howItWorks.images': backfilled,
                        'howItWorks.imagesEnabled': doc.howItWorks?.imagesEnabled !== false,
                    },
                }
            );
        }
        updated += 1;
    }

    console.log(APPLY ? `\nBackfilled ${updated} ServiceDetail record(s).` : `\nDRY-RUN complete. ${updated} record(s) would be backfilled. Pass --apply to persist.`);
    await mongoose.disconnect();
};

run().catch(async (err) => {
    console.error('Backfill failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
