/**
 * Minimal zero-dependency PDF 1.4 generator for approved SkillNear Provider Applications.
 * Includes application ID, approval date, personal/professional summary, service localities,
 * and approved catalog offerings with fixed & hourly rates.
 * Strictly excludes full government ID numbers and uploaded identity document images.
 */

const escapePdfText = (value = '') =>
    String(value ?? '')
        .replace(/[^\x20-\x7E]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');

const wrapLine = (text, maxChars = 84) => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return [''];
    const words = clean.split(' ');
    const lines = [];
    let current = '';
    for (const w of words) {
        if (!current) {
            current = w.slice(0, maxChars);
        } else if (current.length + 1 + w.length <= maxChars) {
            current += ` ${w}`;
        } else {
            lines.push(current);
            current = w.slice(0, maxChars);
        }
    }
    if (current) lines.push(current);
    return lines;
};

const formatInr = (paise) => {
    const num = Number(paise || 0);
    if (!Number.isFinite(num) || num <= 0) return '-';
    return `INR ${(num / 100).toFixed(0)}`;
};

import { formatIstDate } from './istTime.js';

const formatDate = (value) => formatIstDate(value, 'Unavailable');

export const generateApprovedApplicationPdf = (snapshot) => {
    const appNo = snapshot?.applicationNumber || 'N/A';
    const revision = snapshot?.revision || 1;
    const approvalDate = formatDate(snapshot?.approvalDate || snapshot?.reviewedAt);
    const personal = snapshot?.personalDetails || {};
    const professional = snapshot?.professionalDetails || {};
    const locations = Array.isArray(snapshot?.serviceLocations) ? snapshot.serviceLocations : [];
    const offerings = Array.isArray(snapshot?.selectedOfferings) ? snapshot.selectedOfferings : [];
    const docs = Array.isArray(snapshot?.documents) ? snapshot.documents : [];

    // Build rows: { text, size, bold, gap }
    const rows = [
        { text: 'SKILLNEAR - APPROVED PROVIDER APPLICATION', size: 15, bold: true, gap: 6 },
        { text: `Application ID: ${appNo} (Revision ${revision})   |   Status: APPROVED`, size: 10, bold: false, gap: 4 },
        { text: `Approved Date: ${approvalDate}   |   Submitted: ${formatDate(snapshot?.submittedAt)}`, size: 10, bold: false, gap: 14 },

        { text: '1. PERSONAL & PROFESSIONAL SUMMARY', size: 11, bold: true, gap: 6 },
        { text: `Full Name: ${personal.fullName || '-'}`, size: 10, gap: 3 },
        { text: `Email: ${personal.email || '-'}`, size: 10, gap: 3 },
        { text: `Mobile: ${personal.phone || '-'}`, size: 10, gap: 3 },
        ...(personal.businessName
            ? [{ text: `Business Name: ${personal.businessName}`, size: 10, gap: 3 }]
            : []),
        { text: `Professional Title: ${professional.title || '-'}`, size: 10, gap: 3 },
        { text: `Experience: ${Number(professional.experienceYears || 0)} years`, size: 10, gap: 4 },
        ...wrapLine(`About: ${professional.description || '-'}`, 88).map((line) => ({
            text: line,
            size: 10,
            gap: 2,
        })),
        { text: '', size: 8, gap: 10 },

        { text: '2. APPROVED SERVICE LOCALITIES', size: 11, bold: true, gap: 6 },
        ...(locations.length
            ? locations.map((loc) => ({
                  text: `- ${loc.localityName || '-'}, ${loc.city || 'Lucknow'} (${loc.pincode || '-'}), ${loc.state || 'UP'} - Radius: ${loc.radiusKm || 5} km`,
                  size: 10,
                  gap: 3,
              }))
            : [{ text: '- No localities recorded', size: 10, gap: 3 }]),
        { text: '', size: 8, gap: 10 },

        { text: '3. APPROVED SERVICES & PRICING', size: 11, bold: true, gap: 6 },
    ];

    if (offerings.length) {
        for (const off of offerings) {
            const label = [off.categoryName, off.serviceGroupTitle, off.subServiceTitle, off.variantTitle]
                .filter(Boolean)
                .join(' > ');
            const modeLabel =
                off.bookingMode === 'FIXED_PRICE'
                    ? 'Fixed Price'
                    : off.bookingMode === 'HOURLY_PROVIDER'
                    ? 'Hourly'
                    : 'Fixed + Hourly';
            const fixedText = off.fixedPriceInPaise > 0 ? `${formatInr(off.fixedPriceInPaise)}/service` : 'N/A';
            const proposedDiff =
                off.proposedFixedPriceInPaise > 0 && off.proposedFixedPriceInPaise !== off.fixedPriceInPaise
                    ? ` (Provider rate: ${formatInr(off.proposedFixedPriceInPaise)}/service)`
                    : '';
            const hourlyText = off.hourlyRateInPaise > 0 ? `${formatInr(off.hourlyRateInPaise)}/hour` : 'N/A';
            for (const line of wrapLine(`- ${label}`, 86)) {
                rows.push({ text: line, size: 10, bold: true, gap: 2 });
            }
            rows.push({
                text: `  Mode: ${modeLabel} | Fixed: ${fixedText}${proposedDiff} | Hourly: ${hourlyText}`,
                size: 9,
                bold: false,
                gap: 6,
            });
        }
    } else {
        rows.push({ text: '- No offerings recorded', size: 10, gap: 3 });
    }

    const consultations = Array.isArray(snapshot?.categoryConsultations) ? snapshot.categoryConsultations : [];
    if (consultations.length > 0) {
        rows.push({ text: '', size: 8, gap: 8 });
        rows.push({ text: 'CATEGORY CONSULTATION SERVICES', size: 10, bold: true, gap: 4 });
        for (const c of consultations) {
            rows.push({
                text: `- ${c.categoryName || c.categorySlug}: ${c.feeInPaise > 0 ? formatInr(c.feeInPaise) : 'Free'}${c.description ? ` - ${c.description}` : ''}`,
                size: 9,
                bold: false,
                gap: 3,
            });
        }
    }

    const schedule = Array.isArray(snapshot?.weeklySchedule) ? snapshot.weeklySchedule : [];
    const dayLabels = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    if (schedule.length > 0) {
        rows.push({ text: '', size: 8, gap: 8 });
        rows.push({ text: 'WORKING HOURS', size: 10, bold: true, gap: 4 });
        for (const d of schedule) {
            rows.push({
                text: `- ${dayLabels[d.dayOfWeek] || 'Day'}: ${d.isAvailable ? `${d.startHour} - ${d.endHour}` : 'Closed'}`,
                size: 9,
                bold: false,
                gap: 2,
            });
        }
    }

    rows.push({ text: '', size: 8, gap: 10 });
    rows.push({ text: '4. VERIFICATION RECORD (IDENTIFIERS MASKED)', size: 11, bold: true, gap: 6 });
    rows.push({
        text: `${docs.length} supporting document(s) reviewed. Raw identity numbers and document images are excluded from this PDF for privacy.`,
        size: 9,
        gap: 4,
    });
    for (const d of docs) {
        rows.push({
            text: `- ${d.label || d.docType}: ${String(d.verificationStatus || 'verified').toUpperCase()}${d.maskedId ? ` (Ref: ${d.maskedId})` : ''}`,
            size: 9,
            gap: 3,
        });
    }

    // Paginate cleanly across Letter pages (612 x 792 pt)
    const pages = [];
    const topY = 748;
    const bottomY = 56;
    let currentOps = [];
    let y = topY;

    const flushPage = () => {
        if (currentOps.length > 0) {
            pages.push(currentOps.join('\n'));
            currentOps = [];
        }
        y = topY;
    };

    for (const row of rows) {
        const lineHeight = row.size + row.gap + 2;
        if (y - lineHeight < bottomY) {
            flushPage();
        }
        if (row.text) {
            const fontKey = row.bold ? '/F2' : '/F1';
            currentOps.push(`BT ${fontKey} ${row.size} Tf 48 ${y} Td (${escapePdfText(row.text)}) Tj ET`);
        }
        y -= lineHeight;
    }
    flushPage();

    // Assemble valid PDF 1.4 object table
    const objects = [];
    const addObj = (body) => {
        objects.push(body);
        return objects.length;
    };

    const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
    const pagesObjIdPlaceholder = addObj(''); // filled below
    const pageIds = [];

    for (const ops of pages) {
        const streamBuf = Buffer.from(ops, 'utf8');
        const contentId = addObj(`<< /Length ${streamBuf.length} >>\nstream\n${ops}\nendstream`);
        const pageId = addObj(
            `<< /Type /Page /Parent ${pagesObjIdPlaceholder} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
        );
        pageIds.push(pageId);
    }

    objects[pagesObjIdPlaceholder - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjIdPlaceholder} 0 R >>`);

    const chunks = [];
    const header = '%PDF-1.4\n%\xFF\xFF\xFF\xFF\n';
    chunks.push(Buffer.from(header, 'binary'));

    const offsets = [0];
    let offset = chunks[0].length;
    for (let i = 0; i < objects.length; i += 1) {
        offsets.push(offset);
        const entry = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'binary');
        chunks.push(entry);
        offset += entry.length;
    }

    const xrefStart = offset;
    const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
    for (let i = 1; i < offsets.length; i += 1) {
        xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
    }
    const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    chunks.push(Buffer.from(trailer, 'binary'));

    return Buffer.concat(chunks);
};
