/**
 * Zero-dependency server-side A4 black-and-white PDF 1.4 invoice generator.
 * Pure white background, black text, muted gray secondary labels, hairline rules.
 * Supports multi-page pagination with repeated itemized table headers and Page X of Y footers.
 * Strictly uses ASCII-safe WinAnsi text ("Rs.") because PDF Type1 Helvetica lacks U+20B9.
 */

const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN_L = 44;
const MARGIN_R = 551.28;
const CONTENT_W = MARGIN_R - MARGIN_L; // 507.28pt

const COL_X = {
    item: MARGIN_L + 4,      // 48..290
    qty: 315,                // right-aligned near 330
    rate: 392,               // right-aligned
    duration: 458,           // right-aligned
    amount: MARGIN_R - 4,    // 547.28 right-aligned
};

const pdfEscape = (value) =>
    String(value ?? '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)')
        .replace(/\s+/g, ' ')
        .trim();

const formatRs = (paise) => {
    const num = Number(paise || 0) / 100;
    return `Rs. ${Number.isFinite(num) ? num.toFixed(2) : '0.00'}`;
};

import {
    formatIstDateTime,
    formatIstBookingDate,
    computeDisplayDuration,
    formatDurationMinutes,
} from './istTime.js';

const formatDateTimeUtcLabel = (value) => formatIstDateTime(value, 'Unavailable');

const formatMinutes = (minutes) => {
    const m = Number(minutes);
    if (!Number.isFinite(m) || m <= 0) return '-';
    const rounded = Math.round(m);
    const hrs = Math.floor(rounded / 60);
    const rem = rounded % 60;
    const hrWord = hrs === 1 ? 'hour' : 'hours';
    const minWord = rem === 1 ? 'minute' : 'minutes';
    if (hrs === 0) return `${rem} ${minWord}`;
    if (rem === 0) return `${hrs} ${hrWord}`;
    return `${hrs} ${hrWord} ${rem} ${minWord}`;
};

const wrapText = (text, maxChars = 42) => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return [''];
    const words = clean.split(' ');
    const lines = [];
    let current = '';
    for (const word of words) {
        if (!current) {
            current = word.length > maxChars ? word.slice(0, maxChars) : word;
            if (word.length > maxChars) {
                lines.push(current);
                current = word.slice(maxChars);
            }
        } else if (current.length + 1 + word.length <= maxChars) {
            current += ` ${word}`;
        } else {
            lines.push(current);
            current = word;
        }
    }
    if (current) lines.push(current);
    return lines;
};

// Rough Helvetica character width estimate for right-alignment
const estimateWidth = (str, size, bold = false) =>
    String(str || '').length * size * (bold ? 0.56 : 0.51);

const pushText = (ops, { x, y, size = 9, bold = false, text = '', gray = 0, align = 'left' }) => {
    const safe = pdfEscape(text);
    if (!safe) return;
    const drawX = align === 'right' ? x - estimateWidth(safe, size, bold) : x;
    ops.push(`${gray.toFixed(2)} g`);
    ops.push(`BT /F${bold ? '2' : '1'} ${size} Tf ${drawX.toFixed(2)} ${y.toFixed(2)} Td (${safe}) Tj ET`);
};

const pushLine = (ops, x1, y1, x2, y2, width = 0.6, gray = 0.78) => {
    ops.push(`${gray.toFixed(2)} G ${width.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
};

const pushRect = (ops, x, y, w, h, fillGray = null, strokeGray = null, strokeW = 0.6) => {
    if (fillGray !== null) ops.push(`${fillGray.toFixed(2)} g`);
    if (strokeGray !== null) ops.push(`${strokeGray.toFixed(2)} G ${strokeW.toFixed(2)} w`);
    ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fillGray !== null && strokeGray !== null ? 'B' : fillGray !== null ? 'f' : 'S'}`);
};

const formatCustomerFeeLabelForPdf = (rawLabel, { taxInclusion = '' } = {}) => {
    const cleaned = String(rawLabel || '')
        .replace(/\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)/g, '')
        .replace(/\s*[-–—·]\s*\d+(?:\.\d+)?\s*%/g, '')
        .replace(/\s+\d+(?:\.\d+)?\s*%(?=\s|$)/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    const base = cleaned || 'Fee';
    return String(taxInclusion || '').toUpperCase() === 'INCLUSIVE'
        ? `${base} (incl.)`
        : base;
};

const drawTableHeader = (ops, y) => {
    pushRect(ops, MARGIN_L, y - 6, CONTENT_W, 20, 0.95, 0.78, 0.6);
    pushText(ops, { x: COL_X.item, y, size: 8.5, bold: true, text: 'ITEM / VARIANT', gray: 0.1 });
    pushText(ops, { x: COL_X.qty, y, size: 8.5, bold: true, text: 'QTY', gray: 0.1, align: 'right' });
    pushText(ops, { x: COL_X.rate, y, size: 8.5, bold: true, text: 'UNIT RATE', gray: 0.1, align: 'right' });
    pushText(ops, { x: COL_X.duration, y, size: 8.5, bold: true, text: 'DURATION', gray: 0.1, align: 'right' });
    pushText(ops, { x: COL_X.amount, y, size: 8.5, bold: true, text: 'AMOUNT', gray: 0.1, align: 'right' });
    return y - 20;
};

/**
 * Generates a Buffer containing a valid multi-page A4 black-and-white PDF invoice.
 */
export const generateInvoicePdfBuffer = (invoice) => {
    const pagesOps = [];
    let ops = [];
    pagesOps.push(ops);

    const issuer = invoice?.issuer || {};
    const customer = invoice?.customerSnapshot || {};
    const provider = invoice?.providerSnapshot || {};
    const items = Array.isArray(invoice?.items) ? invoice.items : [];
    const footerLimit = 86;

    // ── Header (Page 1) ──
    pushRect(ops, MARGIN_L, 766, 30, 30, 0.06, null);
    pushText(ops, { x: MARGIN_L + 6.5, y: 777, size: 12, bold: true, text: 'SN', gray: 1 });
    pushText(ops, { x: MARGIN_L + 38, y: 782, size: 16, bold: true, text: issuer.businessName || 'SkillNear', gray: 0 });
    pushText(ops, {
        x: MARGIN_L + 38,
        y: 768,
        size: 8.5,
        text: issuer.address || issuer.supportEmail || 'support@skillnear.in',
        gray: 0.35,
    });
    if (issuer.gstin) {
        pushText(ops, { x: MARGIN_L + 38, y: 756, size: 8, text: `GSTIN: ${issuer.gstin}`, gray: 0.35 });
    }

    pushText(ops, { x: MARGIN_R, y: 782, size: 18, bold: true, text: 'INVOICE', gray: 0, align: 'right' });
    pushText(ops, { x: MARGIN_R, y: 768, size: 9, bold: true, text: invoice.invoiceNumber || 'N/A', gray: 0.1, align: 'right' });
    pushText(ops, { x: MARGIN_R, y: 755, size: 8.2, text: `Service ID: ${invoice.serviceId || 'N/A'}`, gray: 0.32, align: 'right' });
    pushText(ops, { x: MARGIN_R, y: 743, size: 8, text: `Issued: ${formatDateTimeUtcLabel(invoice.issuedAt)}`, gray: 0.38, align: 'right' });

    pushLine(ops, MARGIN_L, 732, MARGIN_R, 732, 1.0, 0.1);

    // ── Billing Parties & Service Info ──
    let y = 714;
    pushText(ops, { x: MARGIN_L, y, size: 8, bold: true, text: 'BILLED TO', gray: 0.38 });
    pushText(ops, { x: 310, y, size: 8, bold: true, text: 'SERVICE DETAILS', gray: 0.38 });
    y -= 14;
    pushText(ops, { x: MARGIN_L, y, size: 10.5, bold: true, text: customer.name || 'Customer', gray: 0 });
    pushText(ops, {
        x: 310,
        y,
        size: 9.5,
        bold: true,
        text: `Provider: ${provider.name || 'SkillNear Partner'}`,
        gray: 0,
    });
    y -= 13;
    const custAddrLines = wrapText(customer.address || invoice.serviceLocation || '-', 42).slice(0, 3);
    const metaRight = [
        `Category: ${invoice.categoryName || 'Service booking'}`,
        `Model: ${invoice.bookingMode === 'HOURLY_PROVIDER' ? 'Hourly Provider' : 'Fixed Price'}`,
        `Date: ${formatIstBookingDate(invoice.serviceDate)}`,
    ];
    for (let i = 0; i < Math.max(custAddrLines.length, metaRight.length); i += 1) {
        if (custAddrLines[i]) {
            pushText(ops, { x: MARGIN_L, y, size: 8.5, text: custAddrLines[i], gray: 0.25 });
        }
        if (metaRight[i]) {
            pushText(ops, { x: 310, y, size: 8.5, text: metaRight[i], gray: 0.25 });
        }
        y -= 12;
    }
    if (customer.email) {
        pushText(ops, { x: MARGIN_L, y, size: 8.2, text: customer.email, gray: 0.35 });
    }
    const elapsedMin = (() => {
        if (invoice.serviceStartedAt && invoice.serviceCompletedAt) {
            const displayDuration = computeDisplayDuration(
                invoice.serviceStartedAt,
                invoice.serviceCompletedAt
            );
            if (displayDuration) return displayDuration.totalMinutes;
        }
        if (
            invoice.actualDurationMinutes !== null &&
            invoice.actualDurationMinutes !== undefined &&
            Number.isFinite(Number(invoice.actualDurationMinutes))
        ) {
            return Math.floor(Number(invoice.actualDurationMinutes));
        }
        return null;
    })();
    if (invoice.serviceStartedAt) {
        pushText(ops, { x: 310, y, size: 8.1, text: `Service started: ${formatDateTimeUtcLabel(invoice.serviceStartedAt)}`, gray: 0.25 });
        y -= 11;
    }
    if (invoice.serviceCompletedAt) {
        pushText(ops, { x: 310, y, size: 8.1, text: `Service completed: ${formatDateTimeUtcLabel(invoice.serviceCompletedAt)}`, gray: 0.25 });
        y -= 11;
    }
    if (elapsedMin !== null) {
        pushText(ops, {
            x: 310,
            y,
            size: 8.3,
            bold: true,
            text: `Total duration: ${formatDurationMinutes(elapsedMin)}`,
            gray: 0.05,
        });
    } else if (!invoice.serviceStartedAt) {
        pushText(ops, {
            x: 310,
            y,
            size: 8.1,
            text: 'Status: Not started',
            gray: 0.35,
        });
    } else if (invoice.estimatedDurationMinutes) {
        pushText(ops, {
            x: 310,
            y,
            size: 8.2,
            text: `Est. duration: ${formatMinutes(invoice.estimatedDurationMinutes)}`,
            gray: 0.25,
        });
    }

    y -= 22;
    y = drawTableHeader(ops, y);

    const startContinuationPage = (repeatHeader = true) => {
        ops = [];
        pagesOps.push(ops);
        pushText(ops, { x: MARGIN_L, y: 800, size: 11, bold: true, text: `${issuer.businessName || 'SkillNear'} - INVOICE`, gray: 0 });
        pushText(ops, { x: MARGIN_R, y: 800, size: 8.5, text: `${invoice.invoiceNumber || ''} | Service ID: ${invoice.serviceId || ''}`, gray: 0.3, align: 'right' });
        pushLine(ops, MARGIN_L, 790, MARGIN_R, 790, 0.6, 0.7);
        y = 768;
        if (repeatHeader) {
            y = drawTableHeader(ops, y);
        }
    };

    // ── Itemized Rows ──
    for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        const titleLines = wrapText(it.leafName || it.title || 'Service item', 42);
        const subParts = [];
        if (it.category) subParts.push(it.category);
        if (it.variant) subParts.push(it.variant);
        if (it.serviceItemId) subParts.push(`ID: ${it.serviceItemId}`);
        const subLines = subParts.length > 0 ? wrapText(subParts.join(' | '), 52) : [];
        const rowH = titleLines.length * 11.5 + subLines.length * 9.5 + 10;

        if (y - rowH < footerLimit) {
            startContinuationPage(true);
        }

        let lineY = y;
        for (const tLine of titleLines) {
            pushText(ops, { x: COL_X.item, y: lineY, size: 9, bold: true, text: tLine, gray: 0.05 });
            lineY -= 11.5;
        }
        for (const sLine of subLines) {
            pushText(ops, { x: COL_X.item, y: lineY, size: 7.6, text: sLine, gray: 0.4 });
            lineY -= 9.5;
        }

        pushText(ops, { x: COL_X.qty, y, size: 8.8, text: String(it.quantity || 1), gray: 0.1, align: 'right' });
        pushText(ops, { x: COL_X.rate, y, size: 8.8, text: formatRs(it.unitRatePaise), gray: 0.1, align: 'right' });
        pushText(ops, {
            x: COL_X.duration,
            y,
            size: 8.5,
            text: it.durationLabel || formatMinutes(it.durationMinutes),
            gray: 0.25,
            align: 'right',
        });
        pushText(ops, { x: COL_X.amount, y, size: 9, bold: true, text: formatRs(it.amountPaise), gray: 0, align: 'right' });

        y -= rowH;
        pushLine(ops, MARGIN_L, y + 6, MARGIN_R, y + 6, 0.45, 0.86);
    }

    // ── Totals Block ──
    const totalsRows = [
        { label: 'Subtotal', val: formatRs(invoice.subtotalPaise), bold: false },
    ];
    if (Number(invoice.discountPaise) > 0) {
        totalsRows.push({ label: 'Discount', val: `-${formatRs(invoice.discountPaise)}`, bold: false });
    }
    if (Array.isArray(invoice.feeBreakdown) && invoice.feeBreakdown.length > 0) {
        for (const f of invoice.feeBreakdown) {
            totalsRows.push({
                label: formatCustomerFeeLabelForPdf(f.label || f.name || 'Fee', {
                    taxInclusion: f.taxInclusion,
                }),
                val: formatRs(f.amountPaise),
                bold: false,
            });
        }
    } else {
        const sub = Math.max(0, Math.round(Number(invoice.subtotalPaise || 0)));
        const disc = Math.max(0, Math.round(Number(invoice.discountPaise || 0)));
        const pf = Math.max(0, Math.round(Number(invoice.platformFeePaise || 0)));
        const tx = Math.max(0, Math.round(Number(invoice.taxPaise || 0)));
        const tot = Math.max(0, Math.round(Number(invoice.totalDuePaise || 0)));
        const taxIncludesFee = pf > 0 && tx > 0 && Math.abs(sub - disc + tx - tot) <= 2;
        if (pf > 0) {
            totalsRows.push({ label: 'Platform Fee', val: formatRs(pf), bold: false });
        }
        const taxDisplayPaise = taxIncludesFee ? Math.max(0, tx - pf) : tx;
        if (taxDisplayPaise > 0) {
            totalsRows.push({ label: 'Tax', val: formatRs(taxDisplayPaise), bold: false });
        }
    }
    totalsRows.push({ label: 'Total Amount Due', val: formatRs(invoice.totalDuePaise), bold: true, size: 11, ruleAbove: true });
    totalsRows.push({ label: 'Amount Paid', val: formatRs(invoice.amountPaidPaise), bold: false });
    if (Number(invoice.outstandingPaise) > 0) {
        totalsRows.push({ label: 'Outstanding Balance', val: formatRs(invoice.outstandingPaise), bold: true });
    }
    if (Number(invoice.refundedPaise) > 0) {
        totalsRows.push({ label: 'Refunded', val: formatRs(invoice.refundedPaise), bold: false });
    }
    totalsRows.push({
        label: 'Payment',
        val: `${invoice.paymentMethod || 'Pending'} (${String(invoice.paymentStatus || 'pending').toUpperCase()})`,
        bold: false,
    });

    const totalsHeight = totalsRows.length * 16 + 24;
    if (y - totalsHeight < footerLimit) {
        startContinuationPage(false);
    }

    y -= 10;
    const tLabelX = 330;
    for (const r of totalsRows) {
        if (r.ruleAbove) {
            pushLine(ops, tLabelX, y + 11, MARGIN_R, y + 11, 0.8, 0.15);
            y -= 4;
        }
        pushText(ops, {
            x: tLabelX,
            y,
            size: r.size || 9,
            bold: r.bold,
            text: r.label,
            gray: r.bold ? 0 : 0.3,
        });
        pushText(ops, {
            x: MARGIN_R,
            y,
            size: r.size || 9,
            bold: r.bold,
            text: r.val,
            gray: 0,
            align: 'right',
        });
        y -= r.size === 11 ? 18 : 15;
    }

    // ── Stamp Footer & Page X of Y on every page ──
    const totalPages = pagesOps.length;
    pagesOps.forEach((pOps, idx) => {
        pushLine(pOps, MARGIN_L, 62, MARGIN_R, 62, 0.5, 0.78);
        if (invoice.paymentReference) {
            pushText(pOps, {
                x: MARGIN_L,
                y: 49,
                size: 7.6,
                text: `Payment Ref: ${String(invoice.paymentReference).slice(0, 48)}`,
                gray: 0.35,
            });
        }
        pushText(pOps, {
            x: MARGIN_L,
            y: 37,
            size: 7.6,
            text: invoice.billingNotes || 'Computer-generated invoice. No signature required.',
            gray: 0.4,
        });
        pushText(pOps, {
            x: MARGIN_L,
            y: 26,
            size: 7.6,
            text: `Support: ${issuer.supportEmail || 'support@skillnear.in'}`,
            gray: 0.4,
        });
        pushText(pOps, {
            x: MARGIN_R,
            y: 26,
            size: 7.8,
            text: `Page ${idx + 1} of ${totalPages}`,
            gray: 0.35,
            align: 'right',
        });
    });

    // ── Assemble PDF 1.4 Byte Stream ──
    const objects = [];
    const addObj = (body) => {
        objects.push(body);
        return objects.length; // 1-indexed PDF obj id
    };

    const catalogId = addObj(''); // placeholder
    const pagesId = addObj('');   // placeholder
    const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

    const pageObjIds = [];
    for (const pOps of pagesOps) {
        const stream = pOps.join('\n');
        const streamLen = Buffer.byteLength(stream, 'latin1');
        const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
        const pageId = addObj(
            `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
        );
        pageObjIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

    const chunks = ['%PDF-1.4\n'];
    let offset = Buffer.byteLength(chunks[0], 'latin1');
    const offsets = [0];

    for (let i = 0; i < objects.length; i += 1) {
        offsets.push(offset);
        const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
        chunks.push(entry);
        offset += Buffer.byteLength(entry, 'latin1');
    }

    const xrefOffset = offset;
    chunks.push(`xref\n0 ${objects.length + 1}\n`);
    chunks.push('0000000000 65535 f \n');
    for (let i = 1; i < offsets.length; i += 1) {
        chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    chunks.push(
        `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    return Buffer.from(chunks.join(''), 'latin1');
};
