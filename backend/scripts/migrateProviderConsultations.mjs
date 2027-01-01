import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import ProviderProfession from '../models/ProviderProfession.js';
import ProviderConsultation from '../models/ProviderConsultation.js';
import { slugifyCategory } from '../utils/catalogHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

/**
 * Idempotent migration: copies existing User.providerDetails.categoryConsultations
 * into ProviderConsultation documents without deleting legacy data or inventing mappings.
 * Legacy entries lacking a valid professionId are flagged needsProfessionMapping: true.
 */
export const migrateProviderConsultations = async () => {
    const [providers, professions] = await Promise.all([
        User.find({
            role: 'provider',
            'providerDetails.categoryConsultations.0': { $exists: true },
        })
            .select('_id providerDetails.categoryConsultations')
            .lean(),
        ProviderProfession.find({}).select('_id name').lean(),
    ]);

    const profById = new Map(professions.map((p) => [String(p._id), p]));

    let migratedMapped = 0;
    let migratedUnmapped = 0;
    let skippedExisting = 0;

    for (const provider of providers) {
        const list = Array.isArray(provider.providerDetails?.categoryConsultations)
            ? provider.providerDetails.categoryConsultations
            : [];

        for (let i = 0; i < list.length; i += 1) {
            const entry = list[i];
            if (!entry || typeof entry !== 'object') continue;
            const rawProfId = entry.professionId ? String(entry.professionId._id || entry.professionId).trim() : '';
            const validProf = rawProfId && profById.get(rawProfId) ? profById.get(rawProfId) : null;
            const catId = entry.categoryId ? String(entry.categoryId._id || entry.categoryId).trim() : '';
            const catSlug = slugifyCategory(entry.categorySlug || entry.categoryName || '');
            const feeInPaise = Math.max(0, Math.min(5000000, Math.round(Number(entry.feeInPaise || 0))));
            const description = String(entry.description || '').trim().slice(0, 240);
            const migrationKey = validProf
                ? `mapped:${String(provider._id)}:${String(validProf._id)}`
                : `legacy:${String(provider._id)}:${catId || catSlug || i}`;

            if (validProf) {
                const exists = await ProviderConsultation.findOne({
                    providerId: provider._id,
                    professionId: validProf._id,
                })
                    .select('_id')
                    .lean();
                if (exists) {
                    skippedExisting += 1;
                    continue;
                }
                await ProviderConsultation.create({
                    providerId: provider._id,
                    professionId: validProf._id,
                    professionName: validProf.name,
                    ...(catId && /^[a-f0-9]{24}$/i.test(catId) ? { categoryId: catId } : {}),
                    categorySlug: catSlug,
                    categoryName: String(entry.categoryName || '').trim(),
                    feeInPaise,
                    description,
                    enabled: entry.enabled !== false,
                    needsProfessionMapping: false,
                    legacySource: 'categoryConsultations',
                    migratedFromKey: migrationKey,
                });
                migratedMapped += 1;
            } else {
                const exists = await ProviderConsultation.findOne({
                    providerId: provider._id,
                    migratedFromKey: migrationKey,
                })
                    .select('_id')
                    .lean();
                if (exists) {
                    skippedExisting += 1;
                    continue;
                }
                await ProviderConsultation.create({
                    providerId: provider._id,
                    professionId: null,
                    professionName: '',
                    ...(catId && /^[a-f0-9]{24}$/i.test(catId) ? { categoryId: catId } : {}),
                    categorySlug: catSlug,
                    categoryName: String(entry.categoryName || '').trim(),
                    feeInPaise,
                    description,
                    enabled: entry.enabled !== false,
                    needsProfessionMapping: true,
                    legacySource: 'categoryConsultations',
                    migratedFromKey: migrationKey,
                });
                migratedUnmapped += 1;
            }
        }
    }

    return {
        scannedProviders: providers.length,
        migratedMapped,
        migratedUnmapped,
        skippedExisting,
    };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    connectDB()
        .then(async () => {
            const summary = await migrateProviderConsultations();
            console.log('Consultation migration complete:', summary);
            await mongoose.disconnect();
        })
        .catch((err) => {
            console.error('Consultation migration failed:', err?.message || err);
            process.exit(1);
        });
}
