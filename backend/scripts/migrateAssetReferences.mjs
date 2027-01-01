import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Category from '../models/Category.js';
import Service from '../models/Service.js';
import HeroConfig from '../models/HeroConfig.js';
import HomeSection from '../models/HomeSection.js';
import { syncProjectAssets } from '../utils/projectAssets.js';

dotenv.config();

const isExternal = (val = '') => /^https?:\/\//i.test(val) || val.startsWith('data:');
const stripQuery = (val = '') => String(val || '').split('?')[0].split('#')[0];

const buildAliasResolver = (registryAssets = []) => {
  const byUrl = new Map();
  const byAlias = new Map();
  const ambiguous = new Set();

  for (const asset of registryAssets) {
    byUrl.set(asset.url, asset);
    for (const alias of [asset.currentRelPath, ...(asset.aliases || [])]) {
      const clean = stripQuery(alias).trim();
      if (!clean || ambiguous.has(clean)) continue;
      if (byAlias.has(clean) && byAlias.get(clean).assetId !== asset.assetId) {
        byAlias.delete(clean);
        ambiguous.add(clean);
      } else {
        byAlias.set(clean, asset);
      }
    }
  }

  return (rawVal) => {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed || isExternal(trimmed)) return { changed: false, value: trimmed, status: 'external' };
    const clean = stripQuery(trimmed);
    const hit = byUrl.get(clean) || byAlias.get(clean) || byAlias.get(clean.replace(/^\/+/, ''));
    if (!hit) return { changed: false, value: trimmed, status: 'unmanaged' };
    if (hit.status !== 'active') return { changed: false, value: trimmed, status: hit.status, assetId: hit.assetId };
    if (hit.url !== clean) {
      return { changed: true, value: hit.url, status: 'active', assetId: hit.assetId, from: clean };
    }
    return { changed: false, value: trimmed, status: 'active', assetId: hit.assetId };
  };
};

async function run() {
  const syncRes = syncProjectAssets();
  const resolveUrl = buildAliasResolver(syncRes.registryAssets);
  await connectDB();

  let updatedDocs = 0;
  const flagged = [];

  const inspect = (collection, docId, field, rawVal) => {
    const r = resolveUrl(rawVal);
    if (r.status === 'missing' || r.status === 'ambiguous') {
      flagged.push({ collection, docId: String(docId), field, value: rawVal, status: r.status, assetId: r.assetId });
    }
    return r;
  };

  // 1. Categories
  const categories = await Category.find({});
  for (const cat of categories) {
    let dirty = false;
    for (const field of ['image', 'secondaryImage', 'icon']) {
      if (typeof cat[field] === 'string' && cat[field].trim()) {
        const res = inspect('Category', cat._id, field, cat[field]);
        if (res.changed) {
          cat[field] = res.value;
          dirty = true;
        }
      }
    }
    if (dirty) {
      await cat.save();
      updatedDocs += 1;
    }
  }

  // 2. Services (top-level + nested subServices & variants)
  const services = await Service.find({});
  for (const srv of services) {
    let dirty = false;
    if (Array.isArray(srv.images)) {
      const nextImgs = srv.images.map((img, i) => {
        if (typeof img !== 'string') return img;
        const res = inspect('Service', srv._id, `images[${i}]`, img);
        if (res.changed) {
          dirty = true;
          return res.value;
        }
        return img;
      });
      if (dirty) srv.images = nextImgs;
    }
    if (typeof srv.secondaryImage === 'string' && srv.secondaryImage.trim()) {
      const res = inspect('Service', srv._id, 'secondaryImage', srv.secondaryImage);
      if (res.changed) {
        srv.secondaryImage = res.value;
        dirty = true;
      }
    }
    for (const sub of srv.subServices || []) {
      for (const f of ['image', 'secondaryImage']) {
        if (typeof sub[f] === 'string' && sub[f].trim()) {
          const res = inspect('Service', srv._id, `subServices.${sub._id}.${f}`, sub[f]);
          if (res.changed) {
            sub[f] = res.value;
            dirty = true;
          }
        }
      }
      for (const v of sub.variants || []) {
        for (const f of ['image', 'secondaryImage']) {
          if (typeof v[f] === 'string' && v[f].trim()) {
            const res = inspect('Service', srv._id, `variants.${v._id}.${f}`, v[f]);
            if (res.changed) {
              v[f] = res.value;
              dirty = true;
            }
          }
        }
      }
    }
    if (dirty) {
      await srv.save();
      updatedDocs += 1;
    }
  }

  // 3. HeroConfig
  const heroConfigs = await HeroConfig.find({});
  for (const hc of heroConfigs) {
    let dirty = false;
    for (const slotKey of ['primary', 'secondary']) {
      for (const slot of hc[slotKey] || []) {
        if (typeof slot.image === 'string' && slot.image.trim()) {
          const res = inspect('HeroConfig', hc._id, `${slotKey}.image`, slot.image);
          if (res.changed) {
            slot.image = res.value;
            dirty = true;
          }
        }
      }
    }
    if (dirty) {
      await hc.save();
      updatedDocs += 1;
    }
  }

  // 4. HomeSection
  const sections = await HomeSection.find({});
  for (const sec of sections) {
    let dirty = false;
    for (const item of sec.items || []) {
      if (typeof item.image === 'string' && item.image.trim()) {
        const res = inspect('HomeSection', sec._id, 'items.image', item.image);
        if (res.changed) {
          item.image = res.value;
          dirty = true;
        }
      }
    }
    if (dirty) {
      await sec.save();
      updatedDocs += 1;
    }
  }

  console.log(
    JSON.stringify({ updatedDocs, flaggedCount: flagged.length, flagged }, null, 2)
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('migrateAssetReferences error:', err);
  process.exit(1);
});
