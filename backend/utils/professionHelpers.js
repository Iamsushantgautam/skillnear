const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

export const isObjectIdStr = (value) => OBJECT_ID_RE.test(String(value || '').trim());

export const normalizeProfessionName = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

export const slugifyProfession = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

export const normalizeSkillKey = (value = '') =>
    String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9:_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);

export const normalizeIdList = (raw = []) => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const entry of raw) {
        const id = String(entry?._id || entry?.professionId || entry || '').trim();
        if (!isObjectIdStr(id) || seen.has(id)) continue;
        seen.add(id);
        out.push(id);
    }
    return out;
};

export const normalizeSkillList = (raw = []) => {
    const arr = Array.isArray(raw)
        ? raw
        : typeof raw === 'string'
        ? raw.split(',')
        : [];
    const seen = new Set();
    const out = [];
    for (const entry of arr) {
        const clean = normalizeSkillKey(entry);
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        out.push(clean);
    }
    return out;
};

export const canonicalItemSkillKey = (serviceId, subServiceId = '', variantId = 'base') => {
    const sid = String(serviceId || '').trim();
    const subId = String(subServiceId || '').trim();
    const varId = String(variantId || 'base').trim();
    if (!sid) return '';
    if (varId && varId !== 'base' && subId) return `var:${sid}:${subId}:${varId}`;
    if (varId && varId !== 'base') return `var:${sid}:${varId}`;
    if (subId && subId !== 'base') return `sub:${sid}:${subId}`;
    return `svc:${sid}`;
};

/**
 * Resolves the effective profession IDs and required skill keys for any catalog node,
 * honoring explicit override flags from Variant -> Sub-service -> Service Group.
 * Never invents hardcoded profession fallbacks.
 */
export const resolveEffectiveItemProfessions = (
    serviceDoc = null,
    subServiceDoc = null,
    variantDoc = null
) => {
    if (variantDoc && variantDoc.professionOverride === true) {
        return {
            eligibleProfessionIds: normalizeIdList(variantDoc.eligibleProfessionIds),
            requiredSkillKeys: normalizeSkillList(variantDoc.requiredSkillKeys),
            source: 'variant',
        };
    }

    if (subServiceDoc && subServiceDoc.professionOverride === true) {
        return {
            eligibleProfessionIds: normalizeIdList(subServiceDoc.eligibleProfessionIds),
            requiredSkillKeys: normalizeSkillList(subServiceDoc.requiredSkillKeys),
            source: 'subService',
        };
    }

    if (serviceDoc) {
        const groupIds = normalizeIdList(serviceDoc.eligibleProfessionIds);
        const groupSkills = normalizeSkillList(serviceDoc.requiredSkillKeys);
        return {
            eligibleProfessionIds: groupIds,
            requiredSkillKeys: groupSkills,
            source: groupIds.length > 0 || groupSkills.length > 0 ? 'service' : 'unmapped',
        };
    }

    return {
        eligibleProfessionIds: [],
        requiredSkillKeys: [],
        source: 'unmapped',
    };
};

/**
 * Locates exact subServiceDoc and variantDoc inside a Service document using canonical IDs/slugs.
 */
export const findCatalogLeafDocs = (serviceDoc, subServiceId = '', variantId = 'base') => {
    if (!serviceDoc) return { subDoc: null, varDoc: null };
    const subs = Array.isArray(serviceDoc.subServices) ? serviceDoc.subServices : [];
    const reqSub = String(subServiceId || '').trim();
    const reqVar = String(variantId || 'base').trim();

    let subDoc = null;
    let varDoc = null;

    if (subs.length > 0 && reqSub && reqSub !== 'base') {
        subDoc =
            subs.find(
                (s) =>
                    (s._id && String(s._id) === reqSub) ||
                    (s.slug && String(s.slug).toLowerCase() === reqSub.toLowerCase())
            ) || null;

        if (subDoc && reqVar && reqVar !== 'base' && Array.isArray(subDoc.variants)) {
            varDoc =
                subDoc.variants.find(
                    (v) =>
                        (v._id && String(v._id) === reqVar) ||
                        (v.slug && String(v.slug).toLowerCase() === reqVar.toLowerCase()) ||
                        (String(v.title || v.name || '').trim().toLowerCase() === reqVar.toLowerCase())
                ) || null;
        }
    } else if (reqVar && reqVar !== 'base' && Array.isArray(serviceDoc.variants)) {
        varDoc =
            serviceDoc.variants.find(
                (v) =>
                    (v._id && String(v._id) === reqVar) ||
                    (v.slug && String(v.slug).toLowerCase() === reqVar.toLowerCase()) ||
                    (String(v.title || v.name || '').trim().toLowerCase() === reqVar.toLowerCase())
            ) || null;
    }

    return { subDoc, varDoc };
};

/**
 * Evaluates whether a Service document has complete active profession mappings
 * on all active bookable leaf items (for admin warnings & pre-publish validation).
 */
export const getServiceMappingSummary = (serviceDoc, activeProfessionIdSet = new Set()) => {
    if (!serviceDoc || serviceDoc.businessType === 'shop') {
        return { totalLeaves: 0, mappedLeaves: 0, unmappedLeaves: [], professionIds: [] };
    }
    const allProfIds = new Set();
    const unmappedLeaves = [];
    let totalLeaves = 0;
    let mappedLeaves = 0;

    const recordLeaf = (label, subDoc, varDoc, leafKey) => {
        const eff = resolveEffectiveItemProfessions(serviceDoc, subDoc, varDoc);
        const activeMatches = eff.eligibleProfessionIds.filter(
            (id) => activeProfessionIdSet.size === 0 || activeProfessionIdSet.has(id)
        );
        for (const id of activeMatches) allProfIds.add(id);
        totalLeaves += 1;
        if (activeMatches.length > 0) {
            mappedLeaves += 1;
        } else {
            unmappedLeaves.push({
                key: leafKey,
                label,
                source: eff.source,
                configuredCount: eff.eligibleProfessionIds.length,
            });
        }
    };

    const subs = Array.isArray(serviceDoc.subServices)
        ? serviceDoc.subServices.filter((s) => s.isActive !== false)
        : [];

    if (subs.length > 0) {
        for (const sub of subs) {
            const vars = Array.isArray(sub.variants)
                ? sub.variants.filter((v) => v.isActive !== false && v.isAvailable !== false)
                : [];
            if (vars.length > 0) {
                for (const v of vars) {
                    recordLeaf(
                        `${sub.title} → ${v.title || v.name}`,
                        sub,
                        v,
                        `${serviceDoc._id}:${sub._id || sub.slug}:${v._id || v.slug}`
                    );
                }
            } else {
                recordLeaf(
                    sub.title,
                    sub,
                    null,
                    `${serviceDoc._id}:${sub._id || sub.slug}:base`
                );
            }
        }
    } else {
        const flatVars = Array.isArray(serviceDoc.variants)
            ? serviceDoc.variants.filter((v) => v.isActive !== false && v.isAvailable !== false)
            : [];
        if (flatVars.length > 0) {
            for (const v of flatVars) {
                recordLeaf(
                    `${serviceDoc.title} → ${v.title || v.name}`,
                    null,
                    v,
                    `${serviceDoc._id}:base:${v._id || v.slug}`
                );
            }
        } else {
            recordLeaf(serviceDoc.title, null, null, `${serviceDoc._id}:base:base`);
        }
    }

    return {
        totalLeaves,
        mappedLeaves,
        unmappedLeaves,
        hasUnmappedActiveItems: unmappedLeaves.length > 0,
        professionIds: Array.from(allProfIds),
    };
};

export const buildProfessionSnapshots = (professionIds = [], professionMap = new Map()) => {
    const out = [];
    const seen = new Set();
    for (const rawId of normalizeIdList(professionIds)) {
        if (seen.has(rawId)) continue;
        seen.add(rawId);
        const doc = professionMap instanceof Map ? professionMap.get(rawId) : professionMap?.[rawId];
        if (!doc) continue;
        out.push({
            professionId: String(doc._id || rawId),
            name: String(doc.name || '').trim(),
            slug: String(doc.slug || '').trim(),
        });
    }
    return out;
};

// Verify a canonical offering against the provider's active approved role IDs.
// Parent nodes with child options cannot be used to bypass leaf eligibility.
export const hasApprovedRoleForOffering = (resolved, approvedRoleIds) => {
    if (!resolved?.valid || !resolved.service) return false;
    const group = resolved.service;
    const roles = approvedRoleIds instanceof Set ? approvedRoleIds : new Set(normalizeIdList(approvedRoleIds));
    const { subDoc, varDoc } = findCatalogLeafDocs(group, resolved.subServiceId, resolved.variantId);
    if (Array.isArray(group.subServices) && group.subServices.length && !subDoc) return false;
    if (Array.isArray(subDoc?.variants) && subDoc.variants.length && !varDoc) return false;
    if (!subDoc && Array.isArray(group.variants) && group.variants.length && !varDoc) return false;
    return resolveEffectiveItemProfessions(group, subDoc, varDoc).eligibleProfessionIds.some((id) => roles.has(id));
};
