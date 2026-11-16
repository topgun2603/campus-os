import { gstStateName } from './gstin';

/**
 * The printed invoice: what goes on the page, and nothing about how it was
 * fetched (S2-PAY-09, ADR-0012).
 *
 * Pure functions over a plain object, so the rules a tax authority reads the
 * page by - which document this is, how the tax splits, what rounds where -
 * are stated once and tested on awkward numbers, and so a fee invoice and a
 * course order cannot print by two different rules.
 *
 * **Which document it is.** A *tax invoice* when the supply is taxable: the
 * numbering series it came from is the taxable one, or tax was charged on it.
 * Otherwise a *bill of supply* (Rule 49), which is what exempt tuition is
 * billed on. A bill of supply carries the supplier's GSTIN when the school has
 * one and none when it has not; it never carries a place of supply or a tax
 * line. ADR-0012 assumption 5 - waiting on the owner's CA - and that is why a
 * registered school's *tuition* is a bill of supply and not a tax invoice.
 *
 * **The split.** Tax is computed once, upstream, rounded half up. Here it is
 * only divided: all of it as IGST when the supply crosses a state border,
 * otherwise CGST and SGST in halves. When the tax is an odd number of paise
 * the odd paisa goes to SGST. That is an arbitrary default and says so:
 * ADR-0012 question 10 (owner question A10) asks the CA which half should
 * take it, and the answer changes this one function.
 */

export type DocumentKind = 'tax_invoice' | 'bill_of_supply';
/** English, Tamil, Hindi: the order a language is offered in. */
export const PAPER_LANGUAGES = ['en', 'ta', 'hi'] as const;
export type PaperLanguage = (typeof PAPER_LANGUAGES)[number];

export interface PaperLine {
  description: string;
  /** HSN or SAC code, when the line has one. */
  hsnSac: string | null;
  quantity: number;
  /** The line's taxable value, in paise. */
  amountPaise: number;
}

export interface InvoicePaper {
  kind: DocumentKind;
  /** The number the series gave it. */
  number: string;
  /** ISO date the invoice was issued. */
  issuedOn: string;
  dueOn: string | null;
  schoolName: string;
  campusName: string;
  supplierGstin: string | null;
  /** Two-digit GST state code, taxable documents only. */
  placeOfSupply: string | null;
  /** Who the bill is to, and the line under it (admission number, buyer). */
  billedTo: string;
  billedToDetail: string | null;
  lines: PaperLine[];
  /** Concessions, shown as one deduction. Fee invoices only. */
  concessionPaise: number;
  /** Tax charged, in paise; zero on a bill of supply. */
  taxPaise: number;
  /** The rate, when the sale records one. */
  gstRateBp: number | null;
  /** Whether the supply crosses a state border; null when it cannot be told. */
  interState: boolean | null;
  totalPaise: number;
  paidPaise: number;
  /** void and refunded documents still print, and say so across the page. */
  stamp: 'void' | 'refunded' | null;
}

export interface TaxSplit {
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

/** CGST and SGST in halves, or all IGST; the odd paisa to SGST. */
export function splitTax(taxPaise: number, interState: boolean | null): TaxSplit {
  if (!Number.isSafeInteger(taxPaise) || taxPaise < 0) {
    throw new RangeError('Tax must be a non-negative whole number of paise.');
  }
  if (interState) return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise };
  const cgst = Math.floor(taxPaise / 2);
  return { cgstPaise: cgst, sgstPaise: taxPaise - cgst, igstPaise: 0 };
}

/**
 * Whether a supply is taxable, from what the row recorded.
 *
 * Taxable if the series that numbered it is the taxable one or tax was
 * charged; a pre-0016 invoice has no series and no tax and is a bill of
 * supply, which is what tuition always was.
 */
export function documentKind(seriesSupply: string | null, taxPaise: number): DocumentKind {
  return seriesSupply === 'taxable' || taxPaise > 0 ? 'tax_invoice' : 'bill_of_supply';
}

/** Whole paise as rupees with the Indian grouping: 1,50,000.00. */
export function formatRupees(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100).toString();
  const frac = String(abs % 100).padStart(2, '0');
  const head = whole.length > 3 ? whole.slice(0, -3) : '';
  const tail = whole.slice(-3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}` : tail;
  return `${negative ? '-' : ''}${grouped}.${frac}`;
}

/** 2026-06-01 -> 01/06/2026, the way a school writes it. */
export function formatDate(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** 1800 -> "18%", 250 -> "2.5%". */
export function formatRate(bp: number): string {
  const pct = bp / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2).replace(/0$/, '')}%`;
}

interface Labels {
  taxInvoice: string;
  billOfSupply: string;
  billOfSupplyNote: string;
  invoiceNo: string;
  date: string;
  dueDate: string;
  supplier: string;
  gstin: string;
  placeOfSupply: string;
  billedTo: string;
  description: string;
  sacHsn: string;
  qty: string;
  taxableValue: string;
  concession: string;
  totalTaxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  total: string;
  paid: string;
  balance: string;
  voidStamp: string;
  refundedStamp: string;
  footer: string;
}

const LABELS: Record<PaperLanguage, Labels> = {
  en: {
    taxInvoice: 'Tax Invoice',
    billOfSupply: 'Bill of Supply',
    billOfSupplyNote: 'Supply exempt from tax',
    invoiceNo: 'Invoice number',
    date: 'Date',
    dueDate: 'Due date',
    supplier: 'Supplier',
    gstin: 'GSTIN',
    placeOfSupply: 'Place of supply',
    billedTo: 'Billed to',
    description: 'Description',
    sacHsn: 'SAC / HSN',
    qty: 'Qty',
    taxableValue: 'Taxable value',
    concession: 'Less: concessions',
    totalTaxable: 'Taxable value',
    cgst: 'CGST',
    sgst: 'SGST',
    igst: 'IGST',
    total: 'Total',
    paid: 'Paid',
    balance: 'Balance due',
    voidStamp: 'VOID',
    refundedStamp: 'REFUNDED',
    footer: 'This is a computer-generated document.',
  },
  ta: {
    taxInvoice: 'வரி விலைப்பட்டியல்',
    billOfSupply: 'வழங்கல் பட்டியல்',
    billOfSupplyNote: 'வரி விலக்கு பெற்ற வழங்கல்',
    invoiceNo: 'விலைப்பட்டியல் எண்',
    date: 'தேதி',
    dueDate: 'செலுத்த வேண்டிய தேதி',
    supplier: 'வழங்குநர்',
    gstin: 'GSTIN',
    placeOfSupply: 'வழங்கல் இடம்',
    billedTo: 'பெறுநர்',
    description: 'விவரம்',
    sacHsn: 'SAC / HSN',
    qty: 'அளவு',
    taxableValue: 'வரிக்குட்பட்ட மதிப்பு',
    concession: 'கழிக்க: சலுகைகள்',
    totalTaxable: 'வரிக்குட்பட்ட மதிப்பு',
    cgst: 'CGST',
    sgst: 'SGST',
    igst: 'IGST',
    total: 'மொத்தம்',
    paid: 'செலுத்தியது',
    balance: 'செலுத்த வேண்டிய மீதி',
    voidStamp: 'ரத்து',
    refundedStamp: 'பணம் திருப்பப்பட்டது',
    footer: 'இது கணினியால் உருவாக்கப்பட்ட ஆவணம்.',
  },
  hi: {
    taxInvoice: 'कर चालान',
    billOfSupply: 'आपूर्ति का बिल',
    billOfSupplyNote: 'कर से मुक्त आपूर्ति',
    invoiceNo: 'चालान संख्या',
    date: 'दिनांक',
    dueDate: 'देय तिथि',
    supplier: 'आपूर्तिकर्ता',
    gstin: 'जीएसटीआईएन',
    placeOfSupply: 'आपूर्ति का स्थान',
    billedTo: 'बिल प्राप्तकर्ता',
    description: 'विवरण',
    sacHsn: 'एसएसी / एचएसएन',
    qty: 'मात्रा',
    taxableValue: 'कर योग्य मूल्य',
    concession: 'घटाएँ: रियायतें',
    totalTaxable: 'कर योग्य मूल्य',
    cgst: 'सीजीएसटी',
    sgst: 'एसजीएसटी',
    igst: 'आईजीएसटी',
    total: 'कुल',
    paid: 'भुगतान किया',
    balance: 'शेष देय',
    voidStamp: 'रद्द',
    refundedStamp: 'धनवापसी',
    footer: 'यह कंप्यूटर द्वारा तैयार किया गया दस्तावेज़ है।',
  },
};

/** The escape for text going into markup: names are typed by people. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** A filename a browser will accept: the number has slashes in it. */
export function paperFilename(number: string, extension: 'html' | 'pdf'): string {
  return `${number.replace(/[^A-Za-z0-9._-]+/g, '-')}.${extension}`;
}

/**
 * The page.
 *
 * Inline styles and no external anything: it is printed by a browser that may
 * have no network, and the Tamil and Devanagari fall back through the fonts a
 * school's office machine is likely to have.
 */
export function renderPaper(paper: InvoicePaper, language: PaperLanguage): string {
  const t = LABELS[language];
  const taxed = paper.kind === 'tax_invoice';
  const split = taxed && paper.taxPaise > 0 ? splitTax(paper.taxPaise, paper.interState) : null;
  const e = escapeHtml;
  const money = (paise: number) => `&#8377; ${formatRupees(paise)}`;

  const lines = paper.lines
    .map(
      (l) => `<tr>
        <td>${e(l.description)}</td>
        <td>${e(l.hsnSac ?? '')}</td>
        <td class="n">${l.quantity}</td>
        <td class="n">${money(l.amountPaise)}</td>
      </tr>`,
    )
    .join('');

  const rows: string[] = [];
  if (paper.concessionPaise > 0) {
    rows.push(`<tr><th colspan="3">${t.concession}</th><td class="n">- ${money(paper.concessionPaise)}</td></tr>`);
  }
  if (split) {
    const taxable = paper.totalPaise - paper.taxPaise;
    rows.push(`<tr><th colspan="3">${t.totalTaxable}</th><td class="n">${money(taxable)}</td></tr>`);
    const rate = paper.gstRateBp ? ` (${formatRate(paper.gstRateBp / (split.igstPaise ? 1 : 2))})` : '';
    if (split.igstPaise > 0) {
      rows.push(`<tr><th colspan="3">${t.igst}${rate}</th><td class="n">${money(split.igstPaise)}</td></tr>`);
    } else {
      rows.push(`<tr><th colspan="3">${t.cgst}${rate}</th><td class="n">${money(split.cgstPaise)}</td></tr>`);
      rows.push(`<tr><th colspan="3">${t.sgst}${rate}</th><td class="n">${money(split.sgstPaise)}</td></tr>`);
    }
  }
  rows.push(`<tr class="total"><th colspan="3">${t.total}</th><td class="n">${money(paper.totalPaise)}</td></tr>`);
  if (paper.paidPaise > 0) {
    rows.push(`<tr><th colspan="3">${t.paid}</th><td class="n">${money(paper.paidPaise)}</td></tr>`);
    const owed = paper.stamp ? 0 : Math.max(0, paper.totalPaise - paper.paidPaise);
    rows.push(`<tr><th colspan="3">${t.balance}</th><td class="n">${money(owed)}</td></tr>`);
  }

  const state = gstStateName(paper.placeOfSupply);
  const stamp = paper.stamp
    ? `<div class="stamp">${paper.stamp === 'void' ? t.voidStamp : t.refundedStamp}</div>`
    : '';

  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<title>${e(paper.number)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Nirmala UI', Mangal, Latha, 'Segoe UI', Arial, sans-serif;
         color: #14181f; margin: 0; font-size: 10.5pt; }
  .sheet { position: relative; }
  h1 { font-size: 17pt; margin: 0; }
  .campus { color: #4a5160; margin-bottom: 4mm; }
  h2 { font-size: 13pt; margin: 4mm 0 1mm; letter-spacing: .06em; text-transform: uppercase; }
  .note { color: #4a5160; margin-bottom: 4mm; }
  .meta { display: flex; justify-content: space-between; gap: 8mm; margin-bottom: 5mm; }
  .meta dl { margin: 0; } .meta dt { color: #4a5160; font-size: 9pt; }
  .meta dd { margin: 0 0 2mm; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 2mm 1.5mm; text-align: left; border-bottom: 1px solid #d5d9e0; }
  thead th { background: #f1f3f6; font-size: 9pt; }
  td.n, thead th.n { text-align: right; white-space: nowrap; }
  tfoot th { text-align: right; font-weight: normal; color: #4a5160; }
  tfoot .total th, tfoot .total td { font-weight: 700; color: #14181f; border-top: 2px solid #14181f; }
  .foot { margin-top: 10mm; color: #4a5160; font-size: 9pt; }
  .stamp { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
           font-size: 56pt; color: rgba(192,55,44,.25); transform: rotate(-24deg);
           letter-spacing: .1em; pointer-events: none; }
</style>
</head>
<body>
  <div class="sheet">
    ${stamp}
    <h1>${e(paper.schoolName)}</h1>
    <div class="campus">${e(paper.campusName)}</div>
    <h2>${taxed ? t.taxInvoice : t.billOfSupply}</h2>
    ${taxed ? '' : `<div class="note">${t.billOfSupplyNote}</div>`}
    <div class="meta">
      <dl>
        <dt>${t.invoiceNo}</dt><dd>${e(paper.number)}</dd>
        <dt>${t.date}</dt><dd>${e(formatDate(paper.issuedOn))}</dd>
        ${paper.dueOn ? `<dt>${t.dueDate}</dt><dd>${e(formatDate(paper.dueOn))}</dd>` : ''}
      </dl>
      <dl>
        <dt>${t.supplier}</dt><dd>${e(paper.schoolName)}</dd>
        ${paper.supplierGstin ? `<dt>${t.gstin}</dt><dd>${e(paper.supplierGstin)}</dd>` : ''}
        ${
          taxed && paper.placeOfSupply
            ? `<dt>${t.placeOfSupply}</dt><dd>${e(paper.placeOfSupply)}${state ? ` - ${e(state)}` : ''}</dd>`
            : ''
        }
      </dl>
      <dl>
        <dt>${t.billedTo}</dt><dd>${e(paper.billedTo)}</dd>
        ${paper.billedToDetail ? `<dd>${e(paper.billedToDetail)}</dd>` : ''}
      </dl>
    </div>
    <table>
      <thead><tr>
        <th>${t.description}</th><th>${t.sacHsn}</th><th class="n">${t.qty}</th><th class="n">${t.taxableValue}</th>
      </tr></thead>
      <tbody>${lines}</tbody>
      <tfoot>${rows.join('')}</tfoot>
    </table>
    <div class="foot">${t.footer}</div>
  </div>
</body>
</html>`;
}
