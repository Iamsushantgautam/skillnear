export const parseValidProviderCoords = (raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const lat = Number(raw.lat ?? raw.latitude);
    const lng = Number(raw.lng ?? raw.longitude);
    if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180 ||
        (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
    ) {
        return null;
    }
    const rawTs = raw.timestamp ?? raw.updatedAt;
    const parsedTs = rawTs ? new Date(rawTs).getTime() : NaN;
    // Never accept timestamps in the distant future or ancient epochs
    const nowMs = Date.now();
    const safeTsMs =
        Number.isFinite(parsedTs) && parsedTs > 0 && parsedTs <= nowMs + 60 * 1000
            ? parsedTs
            : nowMs;
    return {
        lat,
        lng,
        updatedAt: new Date(safeTsMs).toISOString(),
    };
};

export const extractProviderLocationFromDoc = (providerDoc) => {
    const coords = providerDoc?.geoCoordinates?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        Math.abs(lat) > 90 ||
        Math.abs(lng) > 180 ||
        (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
    ) {
        return null;
    }
    const hist = Array.isArray(providerDoc?.locationHistory) ? providerDoc.locationHistory : [];
    const lastPing = hist.length > 0 ? hist[hist.length - 1] : null;
    const updatedAt = lastPing?.timestamp
        ? new Date(lastPing.timestamp).toISOString()
        : providerDoc?.updatedAt
          ? new Date(providerDoc.updatedAt).toISOString()
          : null;
    return { lat, lng, updatedAt };
};

/**
 * Persists a freshly captured GPS fix from an accepting provider onto their User document
 * in GeoJSON [lng, lat] order, then returns the authorized { lat, lng, updatedAt } payload
 * (or falls back to the provider's last stored real coordinate — never mocks coordinates).
 */
export const persistAndResolveAcceptLocation = async ({
    UserModel,
    providerId,
    incomingLocation = null,
}) => {
    const validIncoming = parseValidProviderCoords(incomingLocation);
    if (validIncoming && providerId && UserModel) {
        const tsDate = new Date(validIncoming.updatedAt);
        await UserModel.updateOne(
            { _id: providerId },
            {
                $set: {
                    geoCoordinates: {
                        type: 'Point',
                        coordinates: [validIncoming.lng, validIncoming.lat],
                    },
                },
                $push: {
                    locationHistory: {
                        $each: [
                            {
                                latitude: validIncoming.lat,
                                longitude: validIncoming.lng,
                                timestamp: tsDate,
                            },
                        ],
                        $slice: -50,
                    },
                },
            }
        ).catch(() => {});
        return validIncoming;
    }

    if (!providerId || !UserModel) return null;
    const doc = await UserModel.findById(providerId)
        .select('geoCoordinates locationHistory updatedAt')
        .lean()
        .catch(() => null);
    return extractProviderLocationFromDoc(doc);
};
