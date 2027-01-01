export const toCategoryId = (value = '') =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const getServiceCategorySlug = (service) => {
  if (!service) return '';
  if (service.categoryId && typeof service.categoryId === 'object' && service.categoryId.slug) {
    return service.categoryId.slug;
  }
  return toCategoryId(service.category || '');
};

export const getCategoryPath = (categoryOrId, serviceId = '') => {
  const categoryId = toCategoryId(categoryOrId);
  if (!categoryId) return '/';

  const params = new URLSearchParams();
  if (serviceId) params.set('service', String(serviceId));
  const qs = params.toString();
  return `/categories/${encodeURIComponent(categoryId)}${qs ? `?${qs}` : ''}`;
};

const LOCATION_QUERY_KEYS = [
  'pincode',
  'pin',
  'city',
  'location',
  'lat',
  'lng',
  'latitude',
  'longitude',
];

/**
 * Removes legacy location/PIN query params from category URLs while preserving
 * unrelated supported query parameters (e.g. ?service=...).
 */
export const stripLocationQueryParams = (searchParams) => {
  const next = new URLSearchParams(searchParams);
  let changed = false;
  for (const key of LOCATION_QUERY_KEYS) {
    if (next.has(key)) {
      next.delete(key);
      changed = true;
    }
  }
  return { next, changed };
};
