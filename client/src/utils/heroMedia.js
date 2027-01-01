import { resolveAsset } from './assetResolver';
import { getCategoryPath } from './catalog';
import { normalizeAssetSrc } from './homeCatalog';

const ICON_RULES = [
  { test: /men.*(salon|massage|groom)/, assetId: 'ast_291f71cae04f' },
  { test: /(women|beauty|spa|salon)/, assetId: 'ast_6f4971442aa3' },
  { test: /clean|housekeep|sofa|bathroom|kitchen/, assetId: 'ast_cfd5a05948fc' },
  { test: /paint|waterproof/, assetId: 'ast_fc101fbfd4d7' },
  { test: /purifier|water\s*filter|\bro\b/, assetId: 'ast_624b2f732f65' },
  { test: /smart\s*lock|door\s*lock/, assetId: 'ast_ffc808bd3fc0' },
  { test: /air\s*conditioner/, assetId: 'ast_44c40b604eb3' },
  { test: /\bac\b|appliance|geyser|fridge|washing/, assetId: 'ast_eae8c33d0fea' },
  { test: /electric|plumb|carpent|handyman|repair/, assetId: 'ast_1a02b19c2c05' },
];

export const getCategoryIcon = (categoryName = '', categoryId = '') => {
  const haystack = `${categoryName} ${categoryId}`.toLowerCase();
  const match = ICON_RULES.find((rule) => rule.test.test(haystack));
  return match ? resolveAsset(match.assetId) : null;
};

/**
 * Resolves hero category slots strictly from live MongoDB heroConfig and catalog categories.
 * Never falls back to hardcoded category names or local fake icon arrays.
 */
export const getHeroIconGroups = (categories = [], heroConfig = null) => {
  const catBySlug = new Map(
    categories.map((cat) => [String(cat.categoryId || cat.slug || '').toLowerCase(), cat])
  );
  const catById = new Map(
    categories.map((cat) => [String(cat._id || cat.categoryId || ''), cat])
  );

  const mapConfigSlot = (slot) => {
    const liveCat =
      catBySlug.get(String(slot.slug || '').toLowerCase()) ||
      catById.get(String(slot.categoryId || ''));
    const slug = slot.slug || liveCat?.categoryId || liveCat?.slug || '';
    const dbPrimary = normalizeAssetSrc(slot.serviceId ? (slot.image || slot.secondaryImage || '') : (slot.image || liveCat?.image || ''));
    const path = slug ? getCategoryPath(slug, slot.serviceId || '') : '/';
    const to = slot.subServiceId ? path + '&subService=' + encodeURIComponent(slot.subServiceId) : path;
    return {
      id: [slot.categoryId || slug, slot.serviceId, slot.subServiceId].filter(Boolean).join(':'),
      name: slot.label || slot.name || liveCat?.name || slug,
      image: dbPrimary,
      isIcon: true,
      to,
    };
  };

  if (heroConfig && (Array.isArray(heroConfig.primary) || Array.isArray(heroConfig.secondary))) {
    const primary = Array.isArray(heroConfig.primary) ? heroConfig.primary.map(mapConfigSlot) : [];
    const secondary = Array.isArray(heroConfig.secondary) ? heroConfig.secondary.map(mapConfigSlot) : [];
    return {
      primary,
      secondaryTitle: secondary.length > 0 ? String(heroConfig.secondaryTitle || '').trim() : '',
      secondary,
    };
  }

  // Fallback strictly to live database categories when heroConfig has not been configured yet
  const livePrimary = categories.slice(0, 6).map((cat) => {
    const slug = cat.categoryId || cat.slug || '';
    return {
      id: cat._id || slug,
      name: cat.name || cat.title || slug,
      image: normalizeAssetSrc(cat.image || ''),
      isIcon: true,
      to: slug ? getCategoryPath(slug) : '/',
    };
  });

  return {
    primary: livePrimary,
    secondaryTitle: '',
    secondary: [],
  };
};

const PROMO_SLIDES = [
  {
    id: 'plumbers',
    eyebrow: 'Plumbers',
    headline: 'Leaks & fittings, fixed neatly.',
    subtitle: 'Tap repair, flush tanks, drainage, and bath fittings by local pros.',
    cta: 'View options',
    assetId: 'ast_341ec36cfc4e',
    imageAlt: 'Plumber tightening a basin faucet with a wrench',
    bg: '#e5f5f8',
    heroTint: '#d8eff4',
    textTone: 'dark',
    match: /\bplumb/,
  },
  {
    id: 'carpenters',
    eyebrow: 'Carpenters',
    headline: 'Doors, locks & woodwork.',
    subtitle: 'Door repair, hinges, handles, and furniture fixes scheduled at home.',
    cta: 'View options',
    assetId: 'ast_cda14ed73c0d',
    imageAlt: 'Carpenter adjusting a wooden door hinge',
    bg: '#f3eee4',
    heroTint: '#efe4d2',
    textTone: 'dark',
    match: /\bcarpent/,
  },
  {
    id: 'cleaning',
    eyebrow: 'Home cleaning',
    headline: 'Spotless rooms, less effort.',
    subtitle: 'Bathroom, kitchen, sofa, and full-home cleaning from local pros.',
    cta: 'View options',
    assetId: 'ast_0d63f254b375',
    imageAlt: 'Home cleaning professional vacuuming a living room rug',
    bg: '#e9f2f7',
    heroTint: '#d6e9f4',
    textTone: 'dark',
    match: /clean/,
  },
  {
    id: 'ac-repair',
    eyebrow: 'AC & appliance repair',
    headline: 'Cool comfort, handled right.',
    subtitle: 'Servicing, installation, and appliance repairs scheduled at your door.',
    cta: 'View options',
    assetId: 'ast_cb825e03a8d1',
    imageAlt: 'Technician inspecting an indoor split air conditioner unit',
    bg: '#0d3f6b',
    heroTint: '#c5ddf2',
    textTone: 'light',
    match: /\bac\b|appliance|electric/,
  },
  {
    id: 'electricians',
    eyebrow: 'Electricians',
    headline: 'Wiring, switches & lights.',
    subtitle: 'Switchboard repair, fan mounting, and electrical checks done safely.',
    cta: 'View options',
    assetId: 'ast_91014c4cda09',
    imageAlt: 'Electrician repairing a wall switchboard',
    bg: '#eef1f6',
    heroTint: '#dde3ee',
    textTone: 'dark',
    match: /\belectr/,
  },
];

const MOBILE_FEATURED_DEFS = [
  {
    id: 'plumbers',
    label: 'Plumbers',
    assetId: 'ast_341ec36cfc4e',
    alt: 'Plumbing repair service',
    match: /\bplumb/,
  },
  {
    id: 'carpenters',
    label: 'Carpenters',
    assetId: 'ast_cda14ed73c0d',
    alt: 'Carpentry and door repair',
    match: /\bcarpent/,
  },
  {
    id: 'electricians',
    label: 'Electricians',
    assetId: 'ast_91014c4cda09',
    alt: 'Electrical switchboard repair',
    match: /\belectr/,
  },
  {
    id: 'home-cleaning',
    label: 'Home cleaning',
    assetId: 'ast_0d63f254b375',
    alt: 'Home cleaning service',
    match: /clean/,
  },
  {
    id: 'ac-service',
    label: 'AC service',
    assetId: 'ast_cb825e03a8d1',
    alt: 'AC servicing and repair',
    match: /\bac\b|appliance/,
  },
];

export const getSpotlightSlides = (categories = []) =>
  PROMO_SLIDES.map((slide) => {
    const matched = categories.find((cat) =>
      slide.match.test(`${cat.name} ${cat.categoryId || cat.slug || ''}`.toLowerCase())
    );
    if (!matched) return null;
    return {
      ...slide,
      image: resolveAsset(slide.assetId),
      to: getCategoryPath(matched.categoryId || matched.slug),
    };
  }).filter(Boolean);

export const getMobileFeaturedItems = (categories = []) =>
  MOBILE_FEATURED_DEFS.map((item) => {
    const matched = categories.find((cat) =>
      item.match.test(`${cat.name} ${cat.categoryId || cat.slug || ''}`.toLowerCase())
    );
    if (!matched) return null;
    return {
      id: item.id,
      label: matched.name || item.label,
      image: resolveAsset(item.assetId),
      alt: item.alt,
      to: getCategoryPath(matched.categoryId || matched.slug),
    };
  }).filter(Boolean);
