/**
 * Zero-dependency black-and-white A4 PDF 1.4 generator for verified provider settlement receipts.
 */

const PDF_PAGE_W = 595.28;
const PDF_PAGE_H = 841.89;
const MARGIN_X = 48;

const escapePdfText = (input) =>
    String(input ?? '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');

const formatRs = (paise) => {
    const val = (Number(paise || 0) / 100).toFixed(2);
    return `Rs. ${val}`;
};

import { formatIstDateTime } from './istTime.js';

const formatIst = (dateValue) => formatIstDateTime(dateValue, 'Unavailable');

export const generateSettlementReceiptPdf = ({ settlement, providerName = 'SkillNear Partner' }) => {
    const ops = [];
    const text = (x, y, str, { size = 10, bold = false, color = 0 } = {}) => {
        ops.push(`${color.toFixed(2)} g`);
        ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(str)}) Tj ET`);
    };
    const line = (x1, y1, x2, y2, width = 0.75, color = 0.8) => {
        ops.push(`${color.toFixed(2)} G ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    };

    let y = PDF_PAGE_H - 56;
    text(MARGIN_X, y, 'SKILLNEAR', { size: 18, bold: true });
    text(PDF_PAGE_W - MARGIN_X - 180, y, 'SETTLEMENT RECEIPT', { size: 14, bold: true });
    y -= 18;
    text(MARGIN_X, y, 'Provider Settlement Payment Confirmation', { size: 9.5, color: 0.35 });
    text(PDF_PAGE_W - MARGIN_X - 180, y, `Receipt: ${settlement.receiptNumber || settlement.settlementNumber}`, { size: 9.5, color: 0.25 });
    y -= 16;
    line(MARGIN_X, y, PDF_PAGE_W - MARGIN_X, y, 1.25, 0);
    y -= 30;

    const rows = [
        ['Settlement Number', settlement.settlementNumber],
        ['Provider', providerName],
        ['Status', String(settlement.status || 'PAID')],
        ['Settlement Type', String(settlement.settlementType || 'FULL')],
        ['Payment Method', settlement.gateway === 'DIRECT_UPI' ? 'Direct UPI' : String(settlement.gateway || 'Direct UPI')],
        ['Settlement Ref', String(settlement.gatewayOrderId || settlement.settlementNumber || 'N/A')],
        ['UTR / Bank Reference', String(settlement.utrNumber || settlement.gatewayPaymentId || 'Admin Verified')],
        ['Verified At (IST)', formatIst(settlement.verifiedAt || settlement.paidAt || settlement.createdAt)],
        ['Outstanding Before', formatRs(settlement.outstandingBeforePaise)],
        ['Amount Settled', formatRs(settlement.amountPaise)],
        ['Remaining Balance', formatRs(settlement.outstandingAfterPaise ?? 0)],
    ];

    for (const [label, value] of rows) {
        text(MARGIN_X, y, label, { size: 10.5, color: 0.35 });
        text(MARGIN_X + 200, y, value, { size: 10.5, bold: label === 'Amount Settled' || label === 'Remaining Balance' });
        y -= 22;
        line(MARGIN_X, y + 8, PDF_PAGE_W - MARGIN_X, y + 8, 0.5, 0.88);
    }

    y -= 20;
    text(
        MARGIN_X,
        y,
        'This is a computer-generated receipt confirming verified settlement credited to your SkillNear ledger.',
        { size: 8.5, color: 0.4 }
    );

    const stream = ops.join('\n');
    const objs = [
        '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
        '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
        `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj`,
        '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
        '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
        `6 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream endobj`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (const obj of objs) {
        offsets.push(Buffer.byteLength(pdf, 'utf8'));
        pdf += `${obj}\n`;
    }
    const xrefStart = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i++) {
        pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    return Buffer.from(pdf, 'utf8');
};
