/**
 * Non-destructive catalog migration script.
 * Backfills Category documents from existing Service.category values and links
 * Service.categoryId references. Never deletes records or inserts fake prices.
 *
 * Usage:
 *   node backend/scripts/syncCatalog.js           (dry-run preview)
 *   node backend/scripts/syncCatalog.js --apply   (write changes to MongoDB)
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import { slugifyCategory } from '../utils/catalogHelpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const apply = process.argv.includes('--apply');

async function main() {
    if (!process.env.MONGODB_URI) {
        console.error('MONGODB_URI is not set in backend/.env');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log(`Connected to MongoDB (${apply ? 'APPLY' : 'DRY-RUN'} mode).`);

    const [existingCategories, services] = await Promise.all([
        Category.find({}).lean(),
        Service.find({}).select('_id title category categoryId images displayOrder').lean(),
    ]);

    const catBySlug = new Map(existingCategories.map((c) => [c.slug, c]));
    let nextOrder = existingCategories.reduce(
        (max, c) => Math.max(max, Number(c.displayOrder || 0) + 1),
        0
    );

    const discovered = new Map();
    for (const srv of services) {
        const rawName = String(srv.category || '').trim();
        const slug = slugifyCategory(rawName);
        if (!slug) continue;
        if (!discovered.has(slug)) {
            const firstImg = Array.isArray(srv.images) && srv.images[0] ? String(srv.images[0]).trim() : '';
            discovered.set(slug, { name: rawName, slug, image: firstImg });
        }
    }

    let createdCount = 0;
    let linkedCount = 0;

    for (const [slug, info] of discovered.entries()) {
        if (!catBySlug.has(slug)) {
            console.log(`+ Category: "${info.name}" (slug: ${slug}, order: ${nextOrder})`);
            if (apply) {
                const created = await Category.create({
                    name: info.name,
                    slug,
                    description: '',
                    image: info.image,
                    displayOrder: nextOrder,
                    isActive: true,
                });
                catBySlug.set(slug, created.toObject());
            } else {
                catBySlug.set(slug, { _id: null, ...info, displayOrder: nextOrder, isActive: true });
            }
            nextOrder += 1;
            createdCount += 1;
        }
    }

    for (const srv of services) {
        if (srv.categoryId) continue;
        const slug = slugifyCategory(srv.category);
        const catDoc = catBySlug.get(slug);
        if (!catDoc) continue;
        console.log(`~ Link Service "${srv.title}" -> Category "${catDoc.name}"`);
        if (apply && catDoc._id) {
            await Service.updateOne(
                { _id: srv._id },
                { $set: { categoryId: catDoc._id, category: catDoc.name } }
            );
        }
        linkedCount += 1;
    }

    console.log(
        `Done (${apply ? 'applied' : 'dry-run'}): ${createdCount} category(ies) to create, ${linkedCount} service(s) to link.`
    );
    await mongoose.disconnect();
}

main().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
});
