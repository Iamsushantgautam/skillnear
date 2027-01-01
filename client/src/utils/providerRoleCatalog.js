// Match only active selectable leaves; explicit variant/sub-service overrides take precedence.
const active = (item) => item && item.isActive !== false && item.isAvailable !== false && item.isDeleted !== true && item.isApproved !== false;
const ids = (items) => (Array.isArray(items) ? items : []).map((p) => String(p?._id || p?.professionId || p));
export const filterProviderRoleCatalog = (services, roleIds) => {
  const roles = new Set(ids(roleIds));
  const matches = (group, sub, variant) => {
    const mapped = variant?.professionOverride === true ? variant : sub?.professionOverride === true ? sub : group;
    return ids(mapped?.eligibleProfessionIds).some((id) => roles.has(id));
  };
  return (Array.isArray(services) ? services : []).flatMap((group) => {
    if (!active(group) || group.businessType === 'shop') return [];
    if (group.isConsultation === true) return matches(group) ? [group] : [];
    const subs = Array.isArray(group.subServices) ? group.subServices : [];
    const flat = Array.isArray(group.variants) ? group.variants : [];
    if (subs.length) {
      const filtered = subs.flatMap((sub) => {
        if (!active(sub)) return [];
        const variants = Array.isArray(sub.variants) ? sub.variants : [];
        if (!variants.length) return matches(group, sub) ? [sub] : [];
        const eligible = variants.filter((v) => active(v) && matches(group, sub, v));
        return eligible.length ? [{ ...sub, variants: eligible }] : [];
      });
      return filtered.length ? [{ ...group, subServices: filtered }] : [];
    }
    if (flat.length) {
      const eligible = flat.filter((v) => active(v) && matches(group, null, v));
      return eligible.length ? [{ ...group, variants: eligible }] : [];
    }
    return matches(group) ? [group] : [];
  });
};
