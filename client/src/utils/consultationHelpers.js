const normalizeSlug = (val = '') =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const getSrvCatKeys = (srv) => {
  const ref = srv?.categoryId;
  const objId = ref && typeof ref === 'object' ? String(ref._id || '') : String(ref || '');
  const slug =
    ref && typeof ref === 'object' && ref.slug
      ? String(ref.slug).toLowerCase()
      : normalizeSlug(srv?.category || '');
  const name =
    (ref && typeof ref === 'object' && (ref.name || ref.title)) ||
    srv?.category ||
    '';
  return {
    id: /^[a-f0-9]{24}$/i.test(objId) ? objId : '',
    slug,
    name: String(name).trim().toLowerCase(),
  };
};

/**
 * Shared pure resolver for a category's standalone catalog consultation service
 * and its active eligible provider professions.
 */
export const resolveCategoryConsultMeta = ({
  categoryId = '',
  categorySlug = '',
  categoryName = '',
  services = [],
  candidateProfessions = [],
} = {}) => {
  const keyId = String(categoryId || '').trim();
  const keySlug = String(categorySlug || normalizeSlug(categoryName)).toLowerCase();
  const keyName = String(categoryName || '').trim().toLowerCase();

  const matchesCategory = (srv) => {
    if (!srv || srv.isActive === false) return false;
    const sKeys = getSrvCatKeys(srv);
    return (
      (keyId && sKeys.id && keyId === sKeys.id) ||
      (keySlug && sKeys.slug && keySlug === sKeys.slug) ||
      (keyName && sKeys.name && keyName === sKeys.name)
    );
  };

  const consultService =
    services.find((srv) => srv.isConsultation === true && matchesCategory(srv)) || null;

  let eligibleIds = new Set();
  if (
    consultService &&
    Array.isArray(consultService.eligibleProfessionIds) &&
    consultService.eligibleProfessionIds.length > 0
  ) {
    eligibleIds = new Set(consultService.eligibleProfessionIds.map(String));
  } else {
    for (const srv of services) {
      if (srv.isConsultation === true || !matchesCategory(srv)) continue;
      for (const pid of Array.isArray(srv?.eligibleProfessionIds) ? srv.eligibleProfessionIds : []) {
        eligibleIds.add(String(pid));
      }
      for (const sub of Array.isArray(srv?.subServices) ? srv.subServices : []) {
        for (const pid of Array.isArray(sub?.eligibleProfessionIds) ? sub.eligibleProfessionIds : []) {
          eligibleIds.add(String(pid));
        }
        for (const v of Array.isArray(sub?.variants) ? sub.variants : []) {
          for (const pid of Array.isArray(v?.eligibleProfessionIds) ? v.eligibleProfessionIds : []) {
            eligibleIds.add(String(pid));
          }
        }
      }
    }
  }

  const eligibleProfessions =
    eligibleIds.size === 0
      ? []
      : candidateProfessions.filter((p) => p && p.isActive !== false && eligibleIds.has(String(p._id)));

  return {
    consultService,
    eligibleIds,
    eligibleProfessions,
  };
};
