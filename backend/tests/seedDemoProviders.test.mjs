import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEMO_PROVIDER_SPECS,
    isForbiddenProductionDb,
} from '../scripts/seedDemoProviders.mjs';

describe('seedDemoProviders safety & distribution rules', () => {
    it('defines exactly 12 unique demo providers (3 per category across distinct Lucknow areas)', () => {
        assert.equal(DEMO_PROVIDER_SPECS.length, 12);

        const byCategory = new Map();
        const emails = new Set();
        const phones = new Set();
        const usernames = new Set();
        const seedKeys = new Set();

        for (const p of DEMO_PROVIDER_SPECS) {
            byCategory.set(p.categorySlug, (byCategory.get(p.categorySlug) || 0) + 1);
            assert.ok(p.email.endsWith('@demo.skillnear.test'));
            assert.ok(p.phone.startsWith('+9100000001'));
            assert.ok(!emails.has(p.email));
            assert.ok(!phones.has(p.phone));
            assert.ok(!usernames.has(p.username));
            assert.ok(!seedKeys.has(p.seedKey));
            emails.add(p.email);
            phones.add(p.phone);
            usernames.add(p.username);
            seedKeys.add(p.seedKey);

            // GeoJSON [lng, lat] order for Lucknow (~80.9x E, ~26.8x N)
            const [lng, lat] = p.locality.coordinates;
            assert.ok(lng > 80.5 && lng < 81.5);
            assert.ok(lat > 26.5 && lat < 27.2);
        }

        assert.equal(byCategory.get('plumbers'), 3);
        assert.equal(byCategory.get('carpenters'), 3);
        assert.equal(byCategory.get('cleaning'), 3);
        assert.equal(byCategory.get('electricians'), 3);
    });

    it('blocks writing demo providers to production SkillNear-DB', () => {
        assert.equal(isForbiddenProductionDb('SkillNear-DB'), true);
        assert.equal(isForbiddenProductionDb('skillnear-db'), true);
        assert.equal(isForbiddenProductionDb('production'), true);
        assert.equal(isForbiddenProductionDb(''), true);
        assert.equal(isForbiddenProductionDb('SkillNear-Test'), false);
    });
});
