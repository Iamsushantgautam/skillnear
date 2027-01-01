import Booking from '../models/Booking.js';
import Invoice from '../models/Invoice.js';
import Counter from '../models/Counter.js';
import Service from '../models/Service.js';
import { isValidObjectId } from '../utils/security.js';
import {
    issueInvoiceForBooking,
    isBookingEligibleForInvoice,
    enrichInvoiceForDisplay,
} from '../services/invoiceService.js';
import { generateInvoicePdfBuffer } from '../utils/invoicePdfGenerator.js';

const loadAuthorizedBookingForInvoice = async (bookingId, user) => {
    if (!isValidObjectId(bookingId)) {
        return { errorStatus: 400, message: 'Invalid booking identifier.' };
    }
    const booking = await Booking.findById(bookingId)
        .populate('user', 'name fullName email')
        .populate('provider', 'name fullName')
        .populate({
            path: 'service',
            select: 'title category categoryId images',
            populate: { path: 'categoryId', select: 'name image' },
        });
    if (!booking) {
        return { errorStatus: 404, message: 'Booking not found.' };
    }
    const viewerId = String(user?._id || '');
    const isCustomer = String(booking.user?._id || booking.user || '') === viewerId;
    const isAssignedProvider = String(booking.provider?._id || booking.provider || '') === viewerId;
    if (user?.role !== 'admin' && !isCustomer && !isAssignedProvider) {
        return { errorStatus: 403, message: 'Not authorized to access this invoice.' };
    }
    return { booking };
};

const loadReferencedServicesMap = async (booking, invoice) => {
    const ids = new Set();
    const pushId = (val) => {
        const s = val && typeof val === 'object' ? String(val._id || '') : String(val || '');
        if (/^[a-f0-9]{24}$/i.test(s)) ids.add(s);
    };
    pushId(booking?.service);
    for (const bi of Array.isArray(booking?.items) ? booking.items : []) {
        pushId(bi?.serviceGroupId);
        pushId(bi?.service);
    }
    for (const it of Array.isArray(invoice?.items) ? invoice.items : []) {
        pushId(it?.serviceGroupId);
    }
    if (ids.size === 0) return new Map();
    const docs = await Service.find({ _id: { $in: Array.from(ids) } })
        .select('_id title subServices variants')
        .lean()
        .catch(() => []);
    return new Map(docs.map((d) => [String(d._id), d]));
};

// @desc    Get issued invoice JSON snapshot for an authorized booking
// @route   GET /api/bookings/:id/invoice
// @access  Private (Customer, Assigned Provider, Admin)
export const getBookingInvoice = async (req, res) => {
    try {
        const { booking, errorStatus, message } = await loadAuthorizedBookingForInvoice(
            req.params.id,
            req.user
        );
        if (errorStatus) return res.status(errorStatus).json({ message });

        let invoice = await Invoice.findOne({ bookingId: booking._id });
        if (!invoice && isBookingEligibleForInvoice(booking)) {
            invoice = await issueInvoiceForBooking(booking, {
                BookingModel: Booking,
                InvoiceModel: Invoice,
                CounterModel: Counter,
            });
        }

        if (!invoice) {
            return res.status(404).json({
                code: 'INVOICE_NOT_ISSUED',
                message: 'Invoice has not been issued for this booking yet.',
            });
        }

        const isHidden = Boolean(invoice.hiddenFromActive || booking.isDeleted);
        if (isHidden && req.user?.role !== 'admin') {
            return res.status(404).json({
                code: 'INVOICE_NOT_ISSUED',
                message: 'Invoice not found.',
            });
        }

        const serviceDocsById = await loadReferencedServicesMap(booking, invoice);
        return res.json(enrichInvoiceForDisplay(invoice, booking, serviceDocsById));
    } catch (error) {
        return res.status(500).json({ message: error.message || 'Could not load invoice.' });
    }
};

// @desc    Download server-generated A4 black-and-white PDF invoice
// @route   GET /api/bookings/:id/invoice/pdf
// @access  Private (Customer, Assigned Provider, Admin)
export const downloadBookingInvoicePdf = async (req, res) => {
    try {
        const { booking, errorStatus, message } = await loadAuthorizedBookingForInvoice(
            req.params.id,
            req.user
        );
        if (errorStatus) return res.status(errorStatus).json({ message });

        let invoice = await Invoice.findOne({ bookingId: booking._id });
        if (!invoice && isBookingEligibleForInvoice(booking)) {
            invoice = await issueInvoiceForBooking(booking, {
                BookingModel: Booking,
                InvoiceModel: Invoice,
                CounterModel: Counter,
            });
        }

        if (!invoice) {
            return res.status(404).json({
                code: 'INVOICE_NOT_ISSUED',
                message: 'Invoice PDF is available only after an invoice has been issued.',
            });
        }

        const isHiddenPdf = Boolean(invoice.hiddenFromActive || booking.isDeleted);
        if (isHiddenPdf && req.user?.role !== 'admin') {
            return res.status(404).json({
                code: 'INVOICE_NOT_ISSUED',
                message: 'Invoice PDF not found.',
            });
        }

        const serviceDocsById = await loadReferencedServicesMap(booking, invoice);
        const pdfBuffer = generateInvoicePdfBuffer(
            enrichInvoiceForDisplay(invoice, booking, serviceDocsById)
        );
        const safeName = String(invoice.invoiceNumber || invoice.serviceId || 'invoice').replace(/[^A-Za-z0-9_-]/g, '');
        res.set({
            'Content-Type': 'application/pdf',
            'Content-Disposition': `attachment; filename="SkillNear-Invoice-${safeName}.pdf"`,
            'Content-Length': pdfBuffer.length,
            'Cache-Control': 'private, no-store',
        });
        return res.send(pdfBuffer);
    } catch (error) {
        return res.status(500).json({ message: error.message || 'Could not generate invoice PDF.' });
    }
};
