import crypto from 'crypto';

/**
 * Generates a cryptographically random 16-digit numeric public Service ID string.
 * First digit is 1-9 so all 16 digits are preserved in display and copy/paste.
 * Stored as a String (never a JS Number) to avoid IEEE-754 precision loss.
 */
export const generateServiceOrderId = () => {
    let id = String(crypto.randomInt(1, 10));
    for (let i = 1; i < 16; i += 1) {
        id += String(crypto.randomInt(0, 10));
    }
    return id;
};

export const isValid16DigitServiceId = (value) => /^\d{16}$/.test(String(value || '').trim());

/**
 * Formats a sequential year-scoped Invoice ID, e.g. INV-2026-000001.
 */
export const formatSequentialInvoiceNumber = (year, seq) => {
    const safeYear = Number(year) || new Date().getFullYear();
    const safeSeq = Math.max(1, Math.floor(Number(seq) || 1));
    return `INV-${safeYear}-${String(safeSeq).padStart(6, '0')}`;
};

/**
 * Legacy helper retained for backward-compatibility with existing callers/tests.
 */
export const formatInvoiceNumber = (serviceOrderId) => {
    const clean = String(serviceOrderId || '').trim().toUpperCase();
    return clean ? `INV-${clean}` : '';
};

/**
 * Builds a unique service item identifier scoped under the booking's Service ID.
 */
export const buildItemServiceId = (serviceOrderId, index) => {
    const clean = String(serviceOrderId || '').trim().toUpperCase();
    if (!clean) return '';
    return `${clean}-${String(index + 1).padStart(2, '0')}`;
};

/**
 * Ensures every item inside a booking carries a distinct, non-duplicated serviceItemId.
 */
export const assignUniqueIdsToBookingItems = (items, serviceOrderId) => {
    if (!Array.isArray(items) || items.length === 0) return [];
    const orderId = String(serviceOrderId || '').trim().toUpperCase();
    const seen = new Set();

    return items.map((item, idx) => {
        const current = String(item?.serviceItemId || '').trim().toUpperCase();
        let nextId = current;

        if (!nextId || seen.has(nextId) || (orderId && !nextId.startsWith(`${orderId}-`))) {
            let seq = idx;
            nextId = buildItemServiceId(orderId, seq);
            while (seen.has(nextId)) {
                seq += 1;
                nextId = buildItemServiceId(orderId, seq);
            }
        }

        seen.add(nextId);
        if (typeof item?.toObject === 'function') {
            item.serviceItemId = nextId;
            return item;
        }
        return { ...item, serviceItemId: nextId };
    });
};

/**
 * Checks MongoDB for collisions before allocating a unique 16-digit serviceOrderId.
 */
export const allocateUniqueServiceOrderId = async (BookingModel, maxAttempts = 12) => {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const candidate = generateServiceOrderId();
        const existing = await BookingModel.exists({ serviceOrderId: candidate });
        if (!existing) {
            return candidate;
        }
    }
    throw new Error('Unable to allocate a unique 16-digit Service ID. Please retry.');
};

/**
 * Returns true only when MongoDB reports a duplicate-key error on our generated ID fields.
 */
export const isDuplicateOrderIdError = (err) => {
    if (!err || err.code !== 11000) return false;
    const keyPattern = err.keyPattern || {};
    if (
        keyPattern.serviceOrderId ||
        keyPattern.invoiceNumber ||
        keyPattern['items.serviceItemId']
    ) {
        return true;
    }
    const msg = String(err.message || '');
    return /serviceOrderId|invoiceNumber|items\.serviceItemId/i.test(msg);
};

/**
 * Creates and saves a Booking document with DB-verified unique 16-digit serviceOrderId
 * and per-item serviceItemIds. Invoice IDs are issued separately via the Invoice collection
 * when the booking becomes eligible.
 */
export const saveBookingWithUniqueIds = async (bookingData, BookingModel, maxAttempts = 5) => {
    let lastError = null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const serviceOrderId = await allocateUniqueServiceOrderId(BookingModel);
        const items = assignUniqueIdsToBookingItems(bookingData.items || [], serviceOrderId);
        const statusHistory =
            Array.isArray(bookingData.statusHistory) && bookingData.statusHistory.length > 0
                ? bookingData.statusHistory
                : [{ status: bookingData.status || 'pending', at: new Date(), note: 'Booking created' }];

        const doc = new BookingModel({
            ...bookingData,
            serviceOrderId,
            items,
            statusHistory,
        });

        try {
            return await doc.save();
        } catch (err) {
            if (isDuplicateOrderIdError(err) && attempt < maxAttempts - 1) {
                lastError = err;
                continue;
            }
            throw err;
        }
    }
    throw lastError || new Error('Unable to save booking with unique Service ID.');
};

const hasCompleteServiceIds = (doc) => {
    const orderId = String(doc?.serviceOrderId || '').trim();
    if (!orderId) return false;

    const items = Array.isArray(doc?.items) ? doc.items : [];
    const seen = new Set();
    for (const item of items) {
        const itemId = String(item?.serviceItemId || '').trim();
        if (!itemId || seen.has(itemId)) return false;
        seen.add(itemId);
    }
    return true;
};

/**
 * Idempotently backfills permanent unique 16-digit Service IDs on historical bookings
 * without overwriting any existing booking Service ID or Invoice identifier.
 * Fast-path performs zero DB queries once populated.
 */
export const ensureBookingIdsBackfilled = async (bookingDoc, BookingModel) => {
    if (!bookingDoc?._id || hasCompleteServiceIds(bookingDoc)) {
        return bookingDoc;
    }

    const existingOrderId = String(bookingDoc.serviceOrderId || '').trim();
    const serviceOrderId = existingOrderId || (await allocateUniqueServiceOrderId(BookingModel));
    const items = Array.isArray(bookingDoc.items) ? bookingDoc.items : [];

    const seen = new Set();
    const setPayload = {};
    if (!existingOrderId) {
        setPayload.serviceOrderId = serviceOrderId;
    }

    const nextItemIds = [];
    let needsItemWrite = false;
    for (let i = 0; i < items.length; i += 1) {
        const current = String(items[i]?.serviceItemId || '').trim();
        let nextId = current;
        if (!nextId || seen.has(nextId)) {
            let seq = i;
            nextId = buildItemServiceId(serviceOrderId, seq);
            while (seen.has(nextId)) {
                seq += 1;
                nextId = buildItemServiceId(serviceOrderId, seq);
            }
            setPayload[`items.${i}.serviceItemId`] = nextId;
            needsItemWrite = true;
        }
        seen.add(nextId);
        nextItemIds.push(nextId);
    }

    if (Object.keys(setPayload).length === 0) {
        return bookingDoc;
    }

    const filter = existingOrderId
        ? { _id: bookingDoc._id }
        : {
              _id: bookingDoc._id,
              $or: [
                  { serviceOrderId: { $exists: false } },
                  { serviceOrderId: null },
                  { serviceOrderId: '' },
              ],
          };

    try {
        const result = await BookingModel.updateOne(filter, { $set: setPayload });
        if (result && result.matchedCount === 0 && !existingOrderId) {
            const latest = await BookingModel.findById(bookingDoc._id)
                .select('serviceOrderId invoiceNumber items.serviceItemId')
                .lean();
            if (latest?.serviceOrderId) {
                bookingDoc.serviceOrderId = latest.serviceOrderId;
                if (latest.invoiceNumber) bookingDoc.invoiceNumber = latest.invoiceNumber;
                if (Array.isArray(latest.items) && Array.isArray(bookingDoc.items)) {
                    latest.items.forEach((it, idx) => {
                        if (bookingDoc.items[idx] && it?.serviceItemId) {
                            bookingDoc.items[idx].serviceItemId = it.serviceItemId;
                        }
                    });
                }
                return bookingDoc;
            }
        }
    } catch (err) {
        if (isDuplicateOrderIdError(err) && !existingOrderId) {
            const retryOrderId = await allocateUniqueServiceOrderId(BookingModel);
            const retrySet = { serviceOrderId: retryOrderId };
            items.forEach((_, idx) => {
                retrySet[`items.${idx}.serviceItemId`] = buildItemServiceId(retryOrderId, idx);
            });
            await BookingModel.updateOne(filter, { $set: retrySet });
            bookingDoc.serviceOrderId = retryOrderId;
            items.forEach((it, idx) => {
                it.serviceItemId = retrySet[`items.${idx}.serviceItemId`];
            });
            return bookingDoc;
        }
        throw err;
    }

    bookingDoc.serviceOrderId = serviceOrderId;
    if (needsItemWrite) {
        items.forEach((it, idx) => {
            if (it) it.serviceItemId = nextItemIds[idx];
        });
    }
    return bookingDoc;
};
