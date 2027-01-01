import { resolveAsset } from './assetResolver.js';
import { getCategoryPath, toCategoryId } from './catalog.js';
import { getServiceDisplayPrice } from './serviceOptions.js';

const attachResolvedImage = (item) => ({
  ...item,
  get image() {
    return resolveAsset(this.assetId);
  },
});

export const SALON_SERVICE_ITEMS = [
  { id: 'threading', title: 'Threading', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_f24ec847d532', match: /threading|eyebrow/ },
  { id: 'spatula-waxing', title: 'Spatula Waxing', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_34a81ef61fb0', match: /spatula.*wax|\bwaxing\b/ },
  { id: 'peel-off-face-waxing', title: 'Peel-Off Face Waxing', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_7bbf6c5d4a13', match: /peel.*off.*wax|face.*wax/ },
  { id: 'shine-and-glow-facial', title: 'Shine & Glow Facial', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_cc8287e2543d', match: /shine.*glow.*facial|\bfacial\b/ },
  { id: 'korean-glass-hydration-facial', title: 'Korean Glass Hydration Facial', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_5860ba27c4d6', match: /korean.*glass|hydration.*facial/ },
  { id: 'cherry-blossom-glow-ritual', title: 'Cherry Blossom Glow Ritual', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_e62b3faf946a', match: /cherry.*blossom/ },
  { id: 'fruit-cleanup', title: 'Fruit Cleanup', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_8e3da5001768', match: /fruit.*clean|cleanup/ },
  { id: 'power-glow-cleanup', title: 'Power Glow Cleanup', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_9cef7c69710c', match: /power.*glow/ },
  { id: 'rose-manicure', title: 'Rose Manicure', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_01664842b303', match: /rose.*manicure|\bmanicure\b/ },
  { id: 'candle-spa-pedicure', title: 'Candle Spa Pedicure', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty/, assetId: 'ast_4585357300c9', match: /candle.*pedicure|\bpedicure\b/ },
  { id: 'head-massage', title: 'Head Massage', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty|massage/, assetId: 'ast_37f46c9b27cb', match: /head.*massage|\bmassage\b/ },
  { id: 'foot-massage', title: 'Foot Massage', categoryLabel: 'Salon at Home', categoryMatcher: /salon|spa|beauty|massage/, assetId: 'ast_2932c5ff654d', match: /foot.*massage/ },
].map(attachResolvedImage);

export const HOME_REPAIR_SERVICE_ITEMS = [
  { id: 'tap-repair', title: 'Tap Repair', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /plumb/, assetId: 'ast_341ec36cfc4e', match: /tap.*repair|tap.*replace|faucet|leaking.*pipe/ },
  { id: 'external-pvc-flush-tank-repair', title: 'External PVC Flush Tank Repair', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /plumb/, assetId: 'ast_0d33f2ccc6e5', match: /flush.*tank|cistern|pvc.*flush/ },
  { id: 'switchboard-switchbox-repair', title: 'Switchboard & Switchbox Repair', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /electric/, assetId: 'ast_91014c4cda09', match: /switchboard|switchbox|switch.*socket|wiring/ },
  { id: 'decorative-lights-installation', title: 'Decorative Lights Installation', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /electric/, assetId: 'ast_0a8511975d31', match: /decorative.*light|light.*install/ },
  { id: 'drill-and-hang-wall-decor', title: 'Drill & Hang Wall Decor', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /carpent/, assetId: 'ast_86dc323a3a15', match: /drill|wall.*decor|curtain.*rod|hang/ },
  { id: 'minor-wooden-door-repair', title: 'Minor Wooden Door Repair', categoryLabel: 'Home Repairs & Upgrades', categoryMatcher: /carpent/, assetId: 'ast_cda14ed73c0d', match: /door.*repair|wooden.*door|cabinet/ },
].map(attachResolvedImage);

export const APPLIANCE_SERVICE_ITEMS = [
  { id: 'deep-chimney-service', title: 'Deep Chimney Service', categoryLabel: 'Appliance Repair', categoryMatcher: /\bac\b|appliance|electronic|clean/, assetId: 'ast_5cc6c21be393', match: /chimney/ },
  { id: 'geyser-service', title: 'Geyser Service', categoryLabel: 'Appliance Repair', categoryMatcher: /plumb|electric|\bac\b|appliance/, assetId: 'ast_c672151486a4', match: /geyser|water.*heater/ },
  { id: 'refrigerator-checkup', title: 'Refrigerator Checkup', categoryLabel: 'Appliance Repair', categoryMatcher: /\bac\b|appliance|electronic/, assetId: 'ast_a1d3ae52a1ef', match: /refrigerator|fridge/ },
  { id: 'tv-checkup', title: 'TV Checkup', categoryLabel: 'Appliance Repair', categoryMatcher: /electronic|appliance|\bac\b/, assetId: 'ast_5ab1ae941986', match: /\btv\b|television/ },
  { id: 'washing-machine-checkup', title: 'Washing Machine Checkup', categoryLabel: 'Appliance Repair', categoryMatcher: /\bac\b|appliance|electronic/, assetId: 'ast_fc0acf6bbd72', match: /washing.*machine/ },
  { id: 'water-purifier-service-installation', title: 'Water Purifier Service & Installation', categoryLabel: 'Appliance Repair', categoryMatcher: /plumb|appliance|electronic/, assetId: 'ast_63cbb990ffc4', match: /water.*purifier|\bro\b.*service/ },
].map(attachResolvedImage);

export const SERVICE_ARTWORK_RULES = [
  ...SALON_SERVICE_ITEMS,
  ...HOME_REPAIR_SERVICE_ITEMS,
  ...APPLIANCE_SERVICE_ITEMS,
  // Group-level fallbacks for real SkillNear-DB service groups with empty images
  { key: 'bath-fittings', assetId: 'ast_341ec36cfc4e', match: /bath.*fitting|shower/ },
  { key: 'basin-sink', assetId: 'ast_341ec36cfc4e', match: /basin|\bsink\b|waste.*pipe|waste.*coupling/ },
  { key: 'grouting', assetId: 'ast_341ec36cfc4e', match: /grout/ },
  { key: 'water-filter', assetId: 'ast_63cbb990ffc4', match: /water.*filter/ },
  { key: 'drainage', assetId: 'ast_341ec36cfc4e', match: /drain/ },
  { key: 'toilet', assetId: 'ast_0d33f2ccc6e5', match: /toilet|cistern|flush/ },
  { key: 'tap-mixer', assetId: 'ast_341ec36cfc4e', match: /tap.*mixer|water.*mixer/ },
  { key: 'water-tank', assetId: 'ast_341ec36cfc4e', match: /water.*tank/ },
  { key: 'fans', assetId: 'ast_91014c4cda09', match: /\bfans?\b/ },
  { key: 'lights', assetId: 'ast_0a8511975d31', match: /\blights?\b/ },
  { key: 'doorbells', assetId: 'ast_91014c4cda09', match: /doorbell/ },
  { key: 'locks-handles', assetId: 'ast_cda14ed73c0d', match: /locks?\b|handle/ },
  { key: 'furniture-repair', assetId: 'ast_cda14ed73c0d', match: /furniture/ },
  { key: 'shelves-wall-mounting', assetId: 'ast_86dc323a3a15', match: /shelv|wall.*mount/ },
  { key: 'ac', assetId: 'ast_44c40b604eb3', match: /^ac\b|air.*condition/ },
  { key: 'manicure-pedicure', assetId: 'ast_01664842b303', match: /manicure.*pedicure/ },
].map((item) => ({ key: item.id || item.key, assetId: item.assetId, match: item.match }));

export const getMatchedServiceArtwork = (service) => {
  if (!service) return null;
  const slug = toCategoryId(service.slug || service.title || '');
  const text = `${service.title || ''} ${service.subCategory || ''} ${slug}`.toLowerCase();
  const matched = SERVICE_ARTWORK_RULES.find((rule) => rule.key === slug || rule.match.test(text));
  return matched ? resolveAsset(matched.assetId) : null;
};

/**
 * Resolves exact catalog match (and real price if present) plus all real
 * sub-services/category services for the 3-level Category -> Service -> Sub-services drawer.
 */
export const resolveItemCatalogState = (item, allServices = [], categories = []) => {
  const bookable = allServices.filter((s) => s && s.businessType !== 'shop' && s.isActive !== false);

  const exactMatches = bookable.filter((srv) => {
    const slug = toCategoryId(srv.slug || srv.title || '');
    const text = `${srv.title || ''} ${srv.subCategory || ''} ${slug}`.toLowerCase();
    return slug === item.id || item.match.test(text);
  });

  const categoryMatches = bookable.filter((srv) => {
    const catText = `${srv.category || ''} ${srv.categoryId?.name || ''} ${srv.categoryId?.slug || ''}`.toLowerCase();
    return item.categoryMatcher.test(catText);
  });

  const matchedCatDoc = categories.find((cat) =>
    item.categoryMatcher.test(`${cat.name} ${cat.categoryId}`.toLowerCase())
  );

  const exactService = exactMatches[0] || null;
  const priceInfo = exactService ? getServiceDisplayPrice(exactService) : null;
  const relatedServices = exactMatches.length > 0 ? exactMatches : categoryMatches;

  return {
    exactService,
    priceInfo,
    isExactMatch: Boolean(exactService),
    subServices: relatedServices,
    categoryPath: matchedCatDoc
      ? getCategoryPath(matchedCatDoc.categoryId)
      : '/',
    categoryName: matchedCatDoc?.name || item.categoryLabel,
  };
};

const SPOTLIGHT_BANNER_DEFS = [
  {
    id: 'home-cleaning',
    assetId: 'ast_eab7f6a41660',
    alt: 'Home cleaning — A fresher home, less effort.',
    match: /clean/,
    fallbackKeyword: 'cleaning',
  },
  {
    id: 'ac-service-repair',
    assetId: 'ast_d60366237e0e',
    alt: 'AC service & repair — Cool comfort, made easy.',
    match: /\bac\b|appliance/,
    fallbackKeyword: 'AC',
  },
  {
    id: 'painting-waterproofing',
    assetId: 'ast_2522c3de913b',
    alt: 'Painting & waterproofing — Give your walls a fresh start.',
    match: /paint|waterproof/,
    fallbackKeyword: 'painting',
  },
  {
    id: 'massage-for-men',
    assetId: 'ast_13143d87c3d3',
    alt: 'Massage for men — Relax, right at home.',
    match: /salon|massage|groom/,
    fallbackKeyword: 'salon',
  },
  {
    id: 'water-purifier-service',
    assetId: 'ast_167402248fd0',
    alt: 'Water purifier service — Care for your water purifier.',
    match: /purifier|plumb|appliance/,
    fallbackKeyword: 'water purifier',
  },
  {
    id: 'smart-lock-installation',
    assetId: 'ast_66333c84a8f4',
    alt: 'Smart lock installation — Smarter entry, made simple.',
    match: /lock|carpent|security/,
    fallbackKeyword: 'carpenter',
  },
];

export const getSpotlightBanners = (categories = []) =>
  SPOTLIGHT_BANNER_DEFS.map((banner) => {
    const matched = categories.find((cat) =>
      banner.match.test(`${cat.name} ${cat.categoryId}`.toLowerCase())
    );
    const to = matched
      ? getCategoryPath(matched.categoryId)
      : '/';
    return {
      id: banner.id,
      image: resolveAsset(banner.assetId),
      alt: banner.alt,
      to,
    };
  });
