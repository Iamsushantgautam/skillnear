const SITE_NAME = 'SkillNear';
const DEFAULT_ORIGIN = 'https://skillnear.vercel.app';
const DEFAULT_DESCRIPTION =
  'Book trusted local home services and verified professionals in Lucknow for plumbing, electrical, cleaning, carpentry, repairs, and more.';

const PRIVATE_PREFIXES = [
  '/account',
  '/dashboard',
  '/chat',
  '/checkout',
  '/cart',
  '/finding',
  '/bookings',
  '/invoice',
  '/login',
  '/register',
  '/forgot-password',
  '/provider-booking',
  '/become-a-provider',
  '/provider-app',
  '/admin',
];

const STATIC_ROUTE_META = {
  '/': {
    title: 'SkillNear | Trusted Local Home Services in Lucknow',
    description: DEFAULT_DESCRIPTION,
  },
  '/providers': {
    title: 'Find Local Service Providers in Lucknow | SkillNear',
    description: 'Browse verified local professionals by category, locality, and hourly availability in Lucknow.',
  },
  '/shops': {
    title: 'Local Shops & Service Businesses | SkillNear',
    description: 'Discover nearby service shops and neighborhood professionals across Lucknow.',
  },
  '/about': {
    title: 'About SkillNear | Hyperlocal Service Marketplace',
    description: 'Learn how SkillNear connects households in Lucknow with verified local service professionals.',
  },
  '/founder': {
    title: 'Founder | SkillNear',
    description: 'Meet the founder behind SkillNear and our mission to empower local service professionals.',
  },
  '/how-it-works': {
    title: 'How SkillNear Works | Book Local Services Easily',
    description: 'See how SkillNear handles transparent pricing, nearby provider matching, OTP verification, and invoicing.',
  },
  '/success-stories': {
    title: 'Success Stories | SkillNear',
    description: 'Stories from local service professionals and customers using SkillNear.',
  },
  '/provider-guidelines': {
    title: 'Provider Guidelines | SkillNear',
    description: 'Service quality, verification, safety, and booking guidelines for SkillNear partners.',
  },
  '/contact': {
    title: 'Contact Support | SkillNear',
    description: 'Get in touch with the SkillNear team for booking help, partner onboarding, or feedback.',
  },
  '/privacy': {
    title: 'Privacy Policy | SkillNear',
    description: 'Read how SkillNear collects, protects, and uses account, location, and booking information.',
  },
  '/terms': {
    title: 'Terms & Conditions | SkillNear',
    description: 'Review SkillNear platform terms of use for customers and service providers.',
  },
  '/cookie-policy': { title: 'Cookie Policy | SkillNear', description: 'How SkillNear uses cookies, browser storage and similar technologies.' },
  '/cancellation-refund-policy': { title: 'Payment, Cancellation & Refund Policy | SkillNear', description: 'Understand payment methods, charges, booking cancellations and refunds.' },

  '/safety-verification-policy': { title: 'Safety & Verification Policy | SkillNear', description: 'Guidelines for a safe and accountable service marketplace.' },
  '/grievance-policy': { title: 'Grievance & Support Policy | SkillNear', description: 'How to request help and raise concerns about your SkillNear experience.' },

  '/login': { title: 'Sign In | SkillNear', description: 'Sign in to your SkillNear account.' },
  '/register': { title: 'Create Account | SkillNear', description: 'Create a free SkillNear account.' },
  '/forgot-password': { title: 'Reset Password | SkillNear', description: 'Reset your SkillNear account password.' },
  '/account': { title: 'Account | SkillNear', description: 'Manage your SkillNear account and bookings.' },
  '/dashboard': { title: 'Account | SkillNear', description: 'Manage your SkillNear account and bookings.' },
  '/bookings': { title: 'Service Booked | SkillNear', description: 'View your booked services and invoices.' },
  '/checkout': { title: 'Checkout | SkillNear', description: 'Confirm your service address and booking request.' },
  '/become-a-provider': { title: 'Become a Provider | SkillNear', description: 'Apply to offer your services on SkillNear.' },
};

const humanizeSlug = (slug = '') =>
  decodeURIComponent(String(slug || ''))
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();

export const resolveRouteSeo = (pathname = '/', origin = DEFAULT_ORIGIN) => {
  const cleanPath = String(pathname || '/').split('?')[0].split('#')[0] || '/';
  const isPrivate = PRIVATE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );

  let title = `${SITE_NAME} | Local Home Services`;
  let description = DEFAULT_DESCRIPTION;

  if (STATIC_ROUTE_META[cleanPath]) {
    title = STATIC_ROUTE_META[cleanPath].title;
    description = STATIC_ROUTE_META[cleanPath].description;
  } else if (cleanPath.startsWith('/categories/')) {
    const slug = cleanPath.replace('/categories/', '').split('/')[0];
    const label = humanizeSlug(slug) || 'Services';
    title = `${label} Services in Lucknow | ${SITE_NAME}`;
    description = `Explore ${label.toLowerCase()} services, sub-services, and transparent fixed pricing in Lucknow on ${SITE_NAME}.`;
  } else if (cleanPath.startsWith('/providers/category/')) {
    const slug = cleanPath.replace('/providers/category/', '').split('/')[0];
    const label = slug === 'all' ? 'All' : humanizeSlug(slug);
    title = `${label} Providers in Lucknow | ${SITE_NAME}`;
    description = `Browse verified ${label.toLowerCase()} professionals available for hourly booking in Lucknow.`;
  } else if (cleanPath.startsWith('/providers/')) {
    title = `Provider Profile | ${SITE_NAME}`;
    description = 'View provider experience, services, and hourly availability on SkillNear.';
  } else if (cleanPath.startsWith('/chat')) {
    title = `Booking Chat | ${SITE_NAME}`;
  } else if (cleanPath.startsWith('/finding/')) {
    title = `Finding Nearby Provider | ${SITE_NAME}`;
  } else if (cleanPath.startsWith('/invoice/')) {
    title = `Invoice | ${SITE_NAME}`;
  } else if (cleanPath.startsWith('/bookings/')) {
    title = `Booking Details | ${SITE_NAME}`;
  }

  const baseOrigin = origin || DEFAULT_ORIGIN;
  return {
    title,
    description,
    canonical: `${baseOrigin}${cleanPath === '/' ? '/' : cleanPath.replace(/\/+$/, '')}`,
    robots: isPrivate ? 'noindex, nofollow' : 'index, follow',
    isPrivate,
  };
};

const upsertMeta = (attr, key, content) => {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
};

const upsertLink = (rel, href) => {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
};

export const applyRouteSeo = (pathname = '/') => {
  if (typeof document === 'undefined') return;
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : DEFAULT_ORIGIN;
  const meta = resolveRouteSeo(pathname, origin);
  document.title = meta.title;
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.robots);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:url', meta.canonical);
  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertLink('canonical', meta.canonical);
};
