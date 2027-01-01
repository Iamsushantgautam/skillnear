/**
 * Explicit allowlist serializers for User documents.
 * Never use blacklist `.select('-password ...')` for public responses.
 */

export const PUBLIC_PROVIDER_SELECT = [
    '_id',
    'name',
    'fullName',
    'username',
    'avatar',
    'profileImage',
    'role',
    'isActive',
    'isBanned',
    'createdAt',
    'providerDetails.isApproved',
    'providerDetails.isVerified',
    'providerDetails.providerType',
    'providerDetails.title',
    'providerDetails.about',
    'providerDetails.experience',
    'providerDetails.experienceYears',
    'providerDetails.skills',
    'providerDetails.availability',
    'providerDetails.serviceAreas',
    'providerDetails.approvedProfessionIds',
    'providerDetails.rating',
    'providerDetails.numReviews',
    'providerDetails.shopDetails.shopName',
    'providerDetails.shopDetails.isHomeService',
    'providerDetails.shopDetails.openHours',
    'providerDetails.shopDetails.category',
].join(' ');

export const serializeLoginSession = (entry, currentSessionId = '') => {
    if (!entry) return null;
    const obj = typeof entry.toObject === 'function' ? entry.toObject() : entry;
    if (obj.revokedAt) return null;
    return {
        _id: obj._id,
        sessionId: String(obj.sessionId || ''),
        deviceName: obj.deviceName || 'Unknown device',
        browser: obj.browser || '',
        os: obj.os || '',
        deviceType: obj.deviceType || 'desktop',
        loggedInAt: obj.loggedInAt || null,
        lastActiveAt: obj.lastActiveAt || null,
        isCurrent: Boolean(currentSessionId && obj.sessionId === currentSessionId),
    };
};

/**
 * Public-facing allowlist for approved providers / shops.
 * Excludes email, phone, private addresses, exact GPS, loginSessions,
 * location/address history, KYC docs, pending items, OTP hashes, tokens, and internal flags.
 */
export const serializePublicProvider = (userDoc) => {
    if (!userDoc) return null;
    const u = typeof userDoc.toObject === 'function' ? userDoc.toObject() : userDoc;
    if (u.role !== 'provider' || !u.providerDetails?.isApproved || u.isBanned || u.isActive === false) {
        return null;
    }
    const pd = u.providerDetails || {};
    const publicShopDetails = pd.shopDetails && typeof pd.shopDetails === 'object'
        ? {
              shopName: String(pd.shopDetails.shopName || '').trim(),
              isHomeService: Boolean(pd.shopDetails.isHomeService),
              openHours: String(pd.shopDetails.openHours || '').trim(),
              category: String(pd.shopDetails.category || '').trim(),
          }
        : undefined;

    return {
        _id: u._id,
        name: u.fullName || u.name || 'Provider',
        fullName: u.fullName || u.name || 'Provider',
        username: u.username || '',
        avatar: u.profileImage || u.avatar || '',
        profileImage: u.profileImage || u.avatar || '',
        role: 'provider',
        createdAt: u.createdAt || null,
        providerDetails: {
            isApproved: true,
            isVerified: Boolean(pd.isVerified),
            providerType: pd.providerType || 'Individual',
            title: String(pd.title || '').trim(),
            about: String(pd.about || '').trim(),
            experience: pd.experience || '',
            experienceYears: Number.isFinite(Number(pd.experienceYears)) ? Number(pd.experienceYears) : null,
            skills: Array.isArray(pd.skills) ? pd.skills : [],
            availability: pd.availability !== false,
            serviceAreas: Array.isArray(pd.serviceAreas) ? pd.serviceAreas : [],
            approvedProfessionIds: Array.isArray(pd.approvedProfessionIds) ? pd.approvedProfessionIds : [],
            rating: Number.isFinite(Number(pd.rating)) && Number(pd.rating) > 0 ? Number(pd.rating) : 0,
            numReviews: Number.isFinite(Number(pd.numReviews)) && Number(pd.numReviews) > 0 ? Number(pd.numReviews) : 0,
            ...(publicShopDetails ? { shopDetails: publicShopDetails } : {}),
        },
    };
};

/**
 * Authenticated owner allowlist — never leaks password, OTP hashes/ciphertext,
 * or refresh token hashes.
 */
export const serializeSelfUser = (userDoc) => {
    if (!userDoc) return null;
    const u = typeof userDoc.toObject === 'function' ? userDoc.toObject() : userDoc;
    return {
        _id: u._id,
        name: u.fullName || u.name || '',
        fullName: u.fullName || u.name || '',
        username: u.username || '',
        email: u.email || '',
        phone: u.phone || '',
        avatar: u.profileImage || u.avatar || '',
        profileImage: u.profileImage || u.avatar || '',
        role: u.role || 'customer',
        activeMode: u.activeMode || (u.role === 'provider' ? 'provider' : 'customer'),
        isEmailVerified: Boolean(u.isEmailVerified),
        isActive: u.isActive !== false,
        address: u.address || null,
        addresses: Array.isArray(u.addresses) ? u.addresses : [],
        geoCoordinates: u.geoCoordinates || null,
        locationHistory: Array.isArray(u.locationHistory) ? u.locationHistory.slice(-10) : [],
        profileVersion: Number(u.profileVersion || 1),
        favorites: Array.isArray(u.favorites) ? u.favorites : [],
        providerDetails: u.providerDetails || null,
        createdAt: u.createdAt || null,
        updatedAt: u.updatedAt || null,
    };
};

/**
 * Admin allowlist — includes operational moderation fields while strictly stripping
 * authentication secrets (password, OTP hashes/ciphertext, refresh token hashes).
 */
export const serializeAdminUser = (userDoc) => {
    if (!userDoc) return null;
    const u = typeof userDoc.toObject === 'function' ? userDoc.toObject() : userDoc;
    const safeSessions = Array.isArray(u.loginSessions)
        ? u.loginSessions.filter((s) => s && !s.revokedAt).map((s) => serializeLoginSession(s, '')).filter(Boolean)
        : [];
    return {
        _id: u._id,
        name: u.fullName || u.name || '',
        fullName: u.fullName || u.name || '',
        username: u.username || '',
        email: u.email || '',
        phone: u.phone || '',
        avatar: u.profileImage || u.avatar || '',
        profileImage: u.profileImage || u.avatar || '',
        role: u.role || 'customer',
        activeMode: u.activeMode || (u.role === 'provider' ? 'provider' : 'customer'),
        isEmailVerified: Boolean(u.isEmailVerified),
        isActive: u.isActive !== false,
        isBanned: Boolean(u.isBanned),
        address: u.address || null,
        addresses: Array.isArray(u.addresses) ? u.addresses : [],
        geoCoordinates: u.geoCoordinates || null,
        providerDetails: u.providerDetails || null,
        favorites: Array.isArray(u.favorites) ? u.favorites : [],
        activeSessionsCount: safeSessions.length,
        createdAt: u.createdAt || null,
        updatedAt: u.updatedAt || null,
    };
};
