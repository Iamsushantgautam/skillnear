/**
 * Initial seed definitions for the database-backed ProviderProfession collection.
 * NEVER import this file into runtime matching rules, dropdowns, or frontend logic.
 * Once seeded, admins own and edit all professions directly in MongoDB.
 */
export const INITIAL_PROVIDER_PROFESSIONS = [
    {
        name: 'Plumber',
        slug: 'plumber',
        icon: 'wrench',
        description: 'Pipes, taps, sinks, bathroom fittings, leaks, and general plumbing installations.',
        sortOrder: 0,
    },
    {
        name: 'Electrician',
        slug: 'electrician',
        icon: 'zap',
        description: 'Wiring, switches, sockets, fans, lighting, MCB panels, and electrical diagnostics.',
        sortOrder: 1,
    },
    {
        name: 'Carpenter',
        slug: 'carpenter',
        icon: 'hammer',
        description: 'Doors, locks, hinges, furniture assembly, wooden repairs, and custom fittings.',
        sortOrder: 2,
    },
    {
        name: 'Painter',
        slug: 'painter',
        icon: 'paintbrush',
        description: 'Interior and exterior wall painting, touch-ups, putty, primer, and waterproofing.',
        sortOrder: 3,
    },
    {
        name: 'Cleaning Professional',
        slug: 'cleaning-professional',
        icon: 'sparkles',
        description: 'Home deep cleaning, bathroom, kitchen, sofa, carpet, and move-in sanitization.',
        sortOrder: 4,
    },
    {
        name: "Men's Salon Professional",
        slug: 'mens-salon-professional',
        icon: 'scissors',
        description: 'Haircuts, beard grooming, styling, facials, and grooming services for men.',
        sortOrder: 5,
    },
    {
        name: "Women's Salon & Spa Professional",
        slug: 'womens-salon-spa-professional',
        icon: 'sparkles',
        description: 'Beauty, threading, waxing, facials, haircare, manicures, and spa services for women.',
        sortOrder: 6,
    },
    {
        name: 'Massage Therapist',
        slug: 'massage-therapist',
        icon: 'heart',
        description: 'Therapeutic, relaxation, deep tissue, and wellness massage services.',
        sortOrder: 7,
    },
    {
        name: 'Refrigerator Technician',
        slug: 'refrigerator-technician',
        icon: 'thermometer',
        description: 'Single-door, double-door, and side-by-side fridge diagnostics, gas refill, and repairs.',
        sortOrder: 8,
    },
    {
        name: 'Washing Machine Technician',
        slug: 'washing-machine-technician',
        icon: 'disc',
        description: 'Front-load, top-load, and semi-automatic washing machine checkup and repair.',
        sortOrder: 9,
    },
    {
        name: 'AC Technician',
        slug: 'ac-technician',
        icon: 'wind',
        description: 'Split and window AC servicing, installation, uninstallation, gas refilling, and repair.',
        sortOrder: 10,
    },
    {
        name: 'TV Technician',
        slug: 'tv-technician',
        icon: 'tv',
        description: 'LED, LCD, Smart TV diagnostics, wall mounting, and display/audio repair.',
        sortOrder: 11,
    },
    {
        name: 'RO & Water Purifier Technician',
        slug: 'ro-water-purifier-technician',
        icon: 'droplets',
        description: 'RO/UV water purifier installation, filter replacement, TDS check, and servicing.',
        sortOrder: 12,
    },
    {
        name: 'Geyser Technician',
        slug: 'geyser-technician',
        icon: 'flame',
        description: 'Instant and storage geyser installation, thermostat repair, and descaling.',
        sortOrder: 13,
    },
    {
        name: 'Generator Technician',
        slug: 'generator-technician',
        icon: 'cpu',
        description: 'Inverter and portable/standby generator servicing, wiring check, and repairs.',
        sortOrder: 14,
    },
];
