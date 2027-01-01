import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import ProviderApplication from '../models/ProviderApplication.js';
import Service from '../models/Service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const APPLY = process.argv.includes('--apply');
const isHexId = (v) => /^[a-f0-9]{24}$/i.test(String(v || '').trim());

/**
 * Normalizes legacy approved provider mappings safely without creating duplicates:
 * - Backfills missing `providerDetails.selectedCategoryIds` from approved offerings/services
 * - Backfills missing `subServiceId` on `providerDetails.selectedOptions`
 * - Backfills missing `providerDetails.serviceLocations` from approved ProviderApplication
 * Default mode is --dry-run (zero mutations).
 */
const run = async () => {
    const conn = await connectDB();
    console.log(`\n=== NORMALIZE PROVIDER MAPPINGS (${APPLY ? 'APPLY' : 'DRY-RUN'}) ===`);
    console.log('Database:', conn.connection.name);

    const [apps, services] = await Promise.all([
        ProviderApplication.find({ status: 'APPROVED', isLatestRevision: true }).lean(),
        Service.find({}).select('_id categoryId').lean(),
    ]);
    const serviceCategoryMap = new Map(
        services.map((s) => [String(s._id), isHexId(s.categoryId) ? String(s.categoryId) : ''])
    );

    let updatedCount = 0;
    for (const app of apps) {
        const user = await User.findById(app.userId);
        if (!user || user.role !== 'provider') continue;

        const approvedOfferings = Array.isArray(app.selectedOfferings) ? app.selectedOfferings : [];
        const categoryIds = Array.from(
            new Set(
                approvedOfferings
                    .map((o) => String(o.categoryId || serviceCategoryMap.get(String(o.serviceGroupId)) || ''))
                    .filter(isHexId)
            )
        );
        const serviceIds = Array.from(
            new Set(approvedOfferings.map((o) => String(o.serviceGroupId || '')).filter(isHexId))
        );
        const optionsList = approvedOfferings.map((off) => ({
            service: off.serviceGroupId,
            subServiceId: String(off.subServiceId || ''),
            variantId: String(off.variantId || 'base'),
            variantName:
                [off.subServiceTitle, off.variantTitle].filter(Boolean).join(' — ') ||
                off.serviceGroupTitle ||
                '',
        }));
        const serviceLocations = Array.isArray(app.serviceLocations) ? app.serviceLocations : [];

        const pd = user.providerDetails || {};
        const beforeCats = (pd.selectedCategoryIds || []).length;
        const beforeLocs = (pd.serviceLocations || []).length;
        const missingSubIds = (pd.selectedOptions || []).filter((o) => o.subServiceId === undefined).length;

        console.log(`  provider=${user._id}`);
        console.log(`    selectedCategoryIds: ${beforeCats} -> ${categoryIds.length}`);
        console.log(`    selectedServices: ${(pd.selectedServices || []).length} -> ${serviceIds.length}`);
        console.log(`    selectedOptions missing subServiceId: ${missingSubIds} -> 0`);
        console.log(`    serviceLocations: ${beforeLocs} -> ${serviceLocations.length}`);

        if (APPLY) {
            user.providerDetails.selectedCategoryIds = categoryIds;
            user.providerDetails.selectedServices = serviceIds;
            user.providerDetails.selectedOptions = optionsList;
            user.providerDetails.serviceLocations = serviceLocations;
            await user.save();
            updatedCount += 1;
        }
    }

    console.log(APPLY ? `\nUpdated ${updatedCount} provider(s).` : '\nDRY-RUN complete. No documents modified. Pass --apply to persist.');
    await mongoose.disconnect();
};

run().catch(async (err) => {
    console.error('Normalization failed:', err.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
