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

  /*
   * What a school's own fee bill carries besides the tax particulars
   * (S4-API-132). All optional: a course purchase has none of them and
   * prints exactly as it did.
   */
  /** The campus's address and board, under its name. */
  campusAddress?: string | null;
  board?: string | null;
  /** Which instalment of how many, in which academic year. */
  term?: { instalmentNo: number; of: number | null; academicYear: string } | null;
  /** The pupil, beyond the name and admission number. */
  pupil?: { className: string | null; rollNo: string | null; guardian: string | null; phone: string | null } | null;
  /** What the fees came to before any concession. */
  grossPaise?: number;
  /** Each concession given on the bill, by its scheme. */
  concessions?: { label: string; amountPaise: number }[];
  /** Money received against the bill, oldest first; a returned cheque says so. */
  payments?: PaperPayment[];
  /** Paid, part paid, or overdue: printed as a stamp. Issued and void say nothing here. */
  standing?: 'paid' | 'part_paid' | 'overdue' | null;
}

export interface PaperPayment {
  paidOn: string;
  receiptNo: string | null;
  method: string;
  amountPaise: number;
  /** A cheque the bank returned: listed, struck through, and not counted. */
  returned: boolean;
}

/** One copy with no label, or labelled copies for the family and the office. */
export const PAPER_COPIES = ['one', 'parent', 'school', 'both'] as const;
export type PaperCopies = (typeof PAPER_COPIES)[number];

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
 * The labels a school's fee bill needs beyond the tax particulars
 * (S4-API-132), kept apart from LABELS so a course purchase's page is
 * untouched by them.
 */
interface BillLabels {
  academicYear: string;
  term: (n: number, of: number | null) => string;
  className: string;
  admissionNo: string;
  rollNo: string;
  guardian: string;
  phone: string;
  board: string;
  feesBeforeConcession: string;
  concessionsTitle: string;
  paymentsTitle: string;
  receiptNo: string;
  method: string;
  amount: string;
  returned: string;
  noPayments: string;
  inWords: string;
  balanceInWords: string;
  payBy: (date: string) => string;
  howToPay: string;
  signatory: string;
  parentCopy: string;
  schoolCopy: string;
  paidStamp: string;
  partPaidStamp: string;
  overdueStamp: string;
  methods: Record<string, string>;
}

const BILL_LABELS: Record<PaperLanguage, BillLabels> = {
  en: {
    academicYear: 'Academic year',
    term: (n, of) => (of ? `Instalment ${n} of ${of}` : `Instalment ${n}`),
    className: 'Class',
    admissionNo: 'Admission no.',
    rollNo: 'Roll no.',
    guardian: 'Parent / guardian',
    phone: 'Phone',
    board: 'Board',
    feesBeforeConcession: 'Fees',
    concessionsTitle: 'Concessions given',
    paymentsTitle: 'Payments received',
    receiptNo: 'Receipt no.',
    method: 'Paid by',
    amount: 'Amount',
    returned: 'Returned by the bank, not counted',
    noPayments: 'Nothing has been paid against this bill yet.',
    inWords: 'Amount in words',
    balanceInWords: 'Balance due in words',
    payBy: (d) => `Please pay by ${d}.`,
    howToPay: 'Pay in the parent app, or at the school office by cash or cheque. Quote the bill number on a cheque.',
    signatory: 'Authorised signatory',
    parentCopy: 'Parent’s copy',
    schoolCopy: 'School copy',
    paidStamp: 'PAID',
    partPaidStamp: 'PART PAID',
    overdueStamp: 'OVERDUE',
    methods: { upi: 'UPI', card: 'Card', netbanking: 'Net banking', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer' },
  },
  ta: {
    academicYear: 'கல்வியாண்டு',
    term: (n, of) => (of ? `தவணை ${n} / ${of}` : `தவணை ${n}`),
    className: 'வகுப்பு',
    admissionNo: 'சேர்க்கை எண்',
    rollNo: 'வரிசை எண்',
    guardian: 'பெற்றோர் / பாதுகாவலர்',
    phone: 'தொலைபேசி',
    board: 'வாரியம்',
    feesBeforeConcession: 'கட்டணம்',
    concessionsTitle: 'வழங்கப்பட்ட சலுகைகள்',
    paymentsTitle: 'பெறப்பட்ட தொகைகள்',
    receiptNo: 'ரசீது எண்',
    method: 'செலுத்திய முறை',
    amount: 'தொகை',
    returned: 'வங்கியால் திருப்பி அனுப்பப்பட்டது, கணக்கில் இல்லை',
    noPayments: 'இந்தப் பட்டியலுக்கு இதுவரை எதுவும் செலுத்தப்படவில்லை.',
    inWords: 'தொகை எழுத்தில்',
    balanceInWords: 'மீதித் தொகை எழுத்தில்',
    payBy: (d) => `${d} க்குள் செலுத்தவும்.`,
    howToPay: 'பெற்றோர் செயலியில் செலுத்தலாம், அல்லது பள்ளி அலுவலகத்தில் ரொக்கம் அல்லது காசோலையாக. காசோலையில் பட்டியல் எண்ணைக் குறிப்பிடவும்.',
    signatory: 'அங்கீகரிக்கப்பட்ட கையொப்பம்',
    parentCopy: 'பெற்றோர் நகல்',
    schoolCopy: 'பள்ளி நகல்',
    paidStamp: 'செலுத்தப்பட்டது',
    partPaidStamp: 'பகுதி செலுத்தப்பட்டது',
    overdueStamp: 'தாமதம்',
    methods: { upi: 'UPI', card: 'அட்டை', netbanking: 'இணைய வங்கி', cash: 'ரொக்கம்', cheque: 'காசோலை', bank_transfer: 'வங்கிப் பரிமாற்றம்' },
  },
  hi: {
    academicYear: 'शैक्षणिक वर्ष',
    term: (n, of) => (of ? `किस्त ${n} / ${of}` : `किस्त ${n}`),
    className: 'कक्षा',
    admissionNo: 'प्रवेश संख्या',
    rollNo: 'अनुक्रमांक',
    guardian: 'माता-पिता / अभिभावक',
    phone: 'फ़ोन',
    board: 'बोर्ड',
    feesBeforeConcession: 'शुल्क',
    concessionsTitle: 'दी गई रियायतें',
    paymentsTitle: 'प्राप्त भुगतान',
    receiptNo: 'रसीद संख्या',
    method: 'भुगतान का तरीका',
    amount: 'राशि',
    returned: 'बैंक द्वारा लौटाया गया, गिना नहीं गया',
    noPayments: 'इस बिल पर अभी तक कोई भुगतान नहीं हुआ है।',
    inWords: 'राशि शब्दों में',
    balanceInWords: 'शेष राशि शब्दों में',
    payBy: (d) => `कृपया ${d} तक भुगतान करें।`,
    howToPay: 'अभिभावक ऐप में भुगतान करें, या विद्यालय कार्यालय में नकद या चेक से। चेक पर बिल संख्या लिखें।',
    signatory: 'अधिकृत हस्ताक्षरकर्ता',
    parentCopy: 'अभिभावक की प्रति',
    schoolCopy: 'विद्यालय की प्रति',
    paidStamp: 'भुगतान हुआ',
    partPaidStamp: 'आंशिक भुगतान',
    overdueStamp: 'अतिदेय',
    methods: { upi: 'UPI', card: 'कार्ड', netbanking: 'नेट बैंकिंग', cash: 'नकद', cheque: 'चेक', bank_transfer: 'बैंक ट्रांसफ़र' },
  },
};

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const ten = TENS[Math.floor(n / 10)] ?? '';
  return n % 10 ? `${ten}-${ONES[n % 10] ?? ''}` : ten;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds] ?? ''} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/**
 * An amount in words, the Indian way: crore, lakh, thousand.
 *
 * In English whatever the page's language, because that is how a cheque is
 * written and what a bank reads. 5370050 paise is "Rupees Fifty-Three
 * Thousand Seven Hundred and Fifty Paise Only".
 */
export function rupeesInWords(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new RangeError('An amount in words needs whole, non-negative paise.');
  let rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  const parts: string[] = [];
  for (const [size, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']] as const) {
    const n = Math.floor(rupees / size);
    if (n) parts.push(`${n >= 1000 ? rupeesInWords(n * 100).replace(/^Rupees | Only$/g, '') : belowThousand(n)} ${name}`);
    rupees %= size;
  }
  if (rupees) parts.push(belowThousand(rupees));
  const words = parts.length ? parts.join(' ') : 'Zero';
  return `Rupees ${words}${rest ? ` and ${belowHundred(rest)} Paise` : ''} Only`;
}

/**
 * One copy of one bill: a sheet of A4.
 *
 * Inline styles and no external anything: it is printed by a browser that may
 * have no network, and the Tamil and Devanagari fall back through the fonts a
 * school's office machine is likely to have.
 */
function renderSheet(paper: InvoicePaper, language: PaperLanguage, copyLabel: string | null): string {
  const t = LABELS[language];
  const b = BILL_LABELS[language];
  const taxed = paper.kind === 'tax_invoice';
  const split = taxed && paper.taxPaise > 0 ? splitTax(paper.taxPaise, paper.interState) : null;
  const e = escapeHtml;
  const money = (paise: number) => `&#8377; ${formatRupees(paise)}`;
  const fees = paper.grossPaise !== undefined;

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
  if (fees && paper.concessionPaise > 0) {
    rows.push(`<tr><th colspan="3">${b.feesBeforeConcession}</th><td class="n">${money(paper.grossPaise ?? 0)}</td></tr>`);
  }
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
  const owed = paper.stamp ? 0 : Math.max(0, paper.totalPaise - paper.paidPaise);
  if (paper.paidPaise > 0 || fees) {
    if (paper.paidPaise > 0) rows.push(`<tr><th colspan="3">${t.paid}</th><td class="n">${money(paper.paidPaise)}</td></tr>`);
    if (paper.paidPaise > 0 || owed > 0) rows.push(`<tr class="due"><th colspan="3">${t.balance}</th><td class="n">${money(owed)}</td></tr>`);
  }

  const state = gstStateName(paper.placeOfSupply);
  const stampWords =
    paper.stamp === 'void' ? t.voidStamp
    : paper.stamp === 'refunded' ? t.refundedStamp
    : null;
  const standingWords =
    paper.standing === 'paid' ? b.paidStamp
    : paper.standing === 'part_paid' ? b.partPaidStamp
    : paper.standing === 'overdue' ? b.overdueStamp
    : null;
  const stamp = stampWords
    ? `<div class="stamp">${stampWords}</div>`
    : standingWords
      ? `<div class="stamp ${paper.standing === 'paid' ? 'paid' : paper.standing === 'part_paid' ? 'part' : 'late'}">${standingWords}</div>`
      : '';

  const pupil = paper.pupil;
  const pupilRows = pupil
    ? [
        paper.billedToDetail ? `<dt>${b.admissionNo}</dt><dd>${e(paper.billedToDetail)}</dd>` : '',
        pupil.className ? `<dt>${b.className}</dt><dd>${e(pupil.className)}</dd>` : '',
        pupil.rollNo ? `<dt>${b.rollNo}</dt><dd>${e(pupil.rollNo)}</dd>` : '',
        pupil.guardian ? `<dt>${b.guardian}</dt><dd>${e(pupil.guardian)}</dd>` : '',
        pupil.phone ? `<dt>${b.phone}</dt><dd>${e(pupil.phone)}</dd>` : '',
      ].join('')
    : paper.billedToDetail
      ? `<dd>${e(paper.billedToDetail)}</dd>`
      : '';

  const concessions = paper.concessions?.length
    ? `<h3>${b.concessionsTitle}</h3>
    <table class="small"><tbody>${paper.concessions
      .map((c) => `<tr><td>${e(c.label)}</td><td class="n">- ${money(c.amountPaise)}</td></tr>`)
      .join('')}</tbody></table>`
    : '';

  const payments = paper.payments
    ? `<h3>${b.paymentsTitle}</h3>
    ${
      paper.payments.length
        ? `<table class="small"><thead><tr><th>${t.date}</th><th>${b.receiptNo}</th><th>${b.method}</th><th class="n">${b.amount}</th></tr></thead><tbody>${paper.payments
            .map(
              (p) => `<tr${p.returned ? ' class="returned"' : ''}>
          <td>${e(formatDate(p.paidOn))}</td>
          <td>${e(p.receiptNo ?? '')}${p.returned ? `<div class="why">${b.returned}</div>` : ''}</td>
          <td>${e(b.methods[p.method] ?? p.method)}</td>
          <td class="n">${money(p.amountPaise)}</td>
        </tr>`,
            )
            .join('')}</tbody></table>`
        : `<p class="note">${b.noPayments}</p>`
    }`
    : '';

  const words = fees
    ? `<dl class="words">
      <dt>${b.inWords}</dt><dd>${e(rupeesInWords(paper.totalPaise))}</dd>
      ${owed > 0 && paper.paidPaise > 0 ? `<dt>${b.balanceInWords}</dt><dd>${e(rupeesInWords(owed))}</dd>` : ''}
    </dl>`
    : '';

  const howToPay =
    fees && owed > 0 && !paper.stamp
      ? `<p class="pay">${paper.dueOn ? `<strong>${e(b.payBy(formatDate(paper.dueOn)))}</strong> ` : ''}${b.howToPay}</p>`
      : '';

  const heading = [paper.campusName, paper.campusAddress].filter(Boolean).map((x) => e(x ?? '')).join(' · ');

  return `<section class="sheet">
    ${stamp}
    ${copyLabel ? `<div class="copy">${e(copyLabel)}</div>` : ''}
    <h1>${e(paper.schoolName)}</h1>
    <div class="campus">${heading}${paper.board ? ` · ${b.board}: ${e(paper.board.toUpperCase())}` : ''}</div>
    <h2>${taxed ? t.taxInvoice : t.billOfSupply}</h2>
    ${taxed ? '' : `<div class="note">${t.billOfSupplyNote}</div>`}
    <div class="meta">
      <dl>
        <dt>${t.invoiceNo}</dt><dd>${e(paper.number)}</dd>
        <dt>${t.date}</dt><dd>${e(formatDate(paper.issuedOn))}</dd>
        ${paper.dueOn ? `<dt>${t.dueDate}</dt><dd>${e(formatDate(paper.dueOn))}</dd>` : ''}
        ${paper.term ? `<dt>${b.academicYear}</dt><dd>${e(paper.term.academicYear)} · ${e(b.term(paper.term.instalmentNo, paper.term.of))}</dd>` : ''}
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
        ${pupilRows}
      </dl>
    </div>
    <table>
      <thead><tr>
        <th>${t.description}</th><th>${t.sacHsn}</th><th class="n">${t.qty}</th><th class="n">${t.taxableValue}</th>
      </tr></thead>
      <tbody>${lines}</tbody>
      <tfoot>${rows.join('')}</tfoot>
    </table>
    ${words}
    ${concessions}
    ${payments}
    ${howToPay}
    ${fees ? `<div class="sign"><span>${b.signatory}</span></div>` : ''}
    <div class="foot">${t.footer}</div>
  </section>`;
}

/** The print styles every sheet shares: a fee bill, a receipt and a payslip (S4-API-143) look like one school's paper. */
export const PAGE_STYLE = `  @page { size: A4; margin: 14mm; }
  body { font-family: 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Nirmala UI', Mangal, Latha, 'Segoe UI', Arial, sans-serif;
         color: #14181f; margin: 0; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { position: relative; }
  .sheet + .sheet { break-before: page; page-break-before: always; }
  @media screen { .sheet { max-width: 182mm; margin: 0 auto; padding: 12mm 0; } .sheet + .sheet { border-top: 1px dashed #b5bcc8; } }
  h1 { font-size: 17pt; margin: 0; }
  .campus { color: #4a5160; margin-bottom: 4mm; }
  h2 { font-size: 13pt; margin: 4mm 0 1mm; letter-spacing: .06em; text-transform: uppercase; }
  h3 { font-size: 10.5pt; margin: 5mm 0 1.5mm; }
  .note { color: #4a5160; margin-bottom: 4mm; }
  .copy { position: absolute; top: 0; right: 0; border: 1px solid #14181f; border-radius: 3mm; padding: 1mm 3mm; font-size: 9pt; font-weight: 600; }
  .meta { display: flex; justify-content: space-between; gap: 8mm; margin-bottom: 5mm; }
  .meta dl { margin: 0; } .meta dt { color: #4a5160; font-size: 9pt; }
  .meta dd { margin: 0 0 2mm; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  tr { break-inside: avoid; }
  th, td { padding: 2mm 1.5mm; text-align: left; border-bottom: 1px solid #d5d9e0; vertical-align: top; }
  thead th { background: #f1f3f6; font-size: 9pt; }
  td.n, thead th.n { text-align: right; white-space: nowrap; }
  tfoot th { text-align: right; font-weight: normal; color: #4a5160; }
  tfoot .total th, tfoot .total td { font-weight: 700; color: #14181f; border-top: 2px solid #14181f; }
  tfoot .due th, tfoot .due td { font-weight: 700; color: #14181f; }
  table.small th, table.small td { padding: 1.2mm 1.5mm; font-size: 9.5pt; }
  tr.returned td { color: #8a909c; text-decoration: line-through; }
  tr.returned .why { text-decoration: none; display: inline-block; font-size: 8.5pt; color: #c0372c; }
  .words { margin: 3mm 0 0; } .words dt { color: #4a5160; font-size: 9pt; } .words dd { margin: 0 0 1.5mm; font-weight: 600; }
  .pay { margin: 5mm 0 0; padding: 2.5mm 3mm; background: #f1f3f6; border-radius: 2mm; }
  .sign { display: flex; justify-content: flex-end; margin-top: 16mm; }
  .sign span { border-top: 1px solid #14181f; padding-top: 1.5mm; min-width: 55mm; text-align: center; font-size: 9.5pt; }
  .said { font-size: 11.5pt; margin: 2mm 0 4mm; }
  .receipt table th { text-align: left; font-weight: normal; color: #4a5160; width: 45%; }
  .foot { margin-top: 8mm; color: #4a5160; font-size: 9pt; }
  .stamp { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
           font-size: 56pt; color: rgba(192,55,44,.25); transform: rotate(-24deg);
           letter-spacing: .1em; pointer-events: none; }
  .stamp.paid { color: rgba(30,130,76,.18); }
  .stamp.part { color: rgba(176,120,20,.2); }
  .stamp.late { color: rgba(192,55,44,.2); }
`;

/** A whole document around some sheets. */
function page(language: PaperLanguage, title: string, sheets: string): string {
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
${PAGE_STYLE}</style>
</head>
<body>
${sheets}
</body>
</html>`;
}

/**
 * The page, or pages: each bill once, or once for the family and once for
 * the office. A bill per sheet, so a pupil's year or a pair of copies never
 * runs one bill across a page break.
 */
export function renderPapers(papers: InvoicePaper[], language: PaperLanguage, copies: PaperCopies = 'one', title?: string): string {
  const b = BILL_LABELS[language];
  const labels: (string | null)[] =
    copies === 'both' ? [b.parentCopy, b.schoolCopy]
    : copies === 'parent' ? [b.parentCopy]
    : copies === 'school' ? [b.schoolCopy]
    : [null];
  const sheets = papers.flatMap((p) => labels.map((label) => renderSheet(p, language, label))).join('\n');
  return page(language, title ?? papers[0]?.number ?? '', sheets);
}

/** One bill, one copy: the page every caller had before copies existed. */
export function renderPaper(paper: InvoicePaper, language: PaperLanguage): string {
  return renderPapers([paper], language, 'one');
}

/**
 * A fee receipt (S4-API-133): what a family is handed for money paid. Not a
 * tax document - the bill it was paid against is that - so it carries no tax
 * particulars, only what came in, against which bill, and what is left.
 */
export interface ReceiptPaper {
  receiptNo: string;
  paidOn: string;
  schoolName: string;
  campusName: string;
  campusAddress: string | null;
  board: string | null;
  supplierGstin: string | null;
  pupilName: string;
  admissionNo: string | null;
  className: string | null;
  receivedFrom: string | null;
  invoiceNumber: string;
  academicYear: string;
  instalmentNo: number;
  instalments: number | null;
  method: string;
  /** A cheque number, UPI or gateway reference, when there is one. */
  reference: string | null;
  amountPaise: number;
  /** What the bill came to, and what it still owes with this payment counted. */
  billTotalPaise: number;
  balanceAfterPaise: number;
  /** A refunded payment still prints, and says so across the page. */
  refunded: boolean;
}

interface ReceiptLabels {
  title: string;
  receiptNo: string;
  date: string;
  pupil: string;
  receivedFrom: string;
  received: (amount: string) => string;
  against: string;
  method: string;
  reference: string;
  amount: string;
  billTotal: string;
  balanceAfter: string;
  settled: string;
  receivedBy: string;
  thanks: string;
}

const RECEIPT_LABELS: Record<PaperLanguage, ReceiptLabels> = {
  en: {
    title: 'Fee Receipt',
    receiptNo: 'Receipt no.',
    date: 'Date',
    pupil: 'Pupil',
    receivedFrom: 'Received from',
    received: (a) => `Received with thanks the sum of ${a}`,
    against: 'Against bill',
    method: 'Paid by',
    reference: 'Reference',
    amount: 'Amount received',
    billTotal: 'Bill total',
    balanceAfter: 'Still owed on this bill',
    settled: 'This bill is now paid in full.',
    receivedBy: 'Received by',
    thanks: 'Please keep this receipt. A cheque is subject to realisation.',
  },
  ta: {
    title: 'கட்டண ரசீது',
    receiptNo: 'ரசீது எண்',
    date: 'தேதி',
    pupil: 'மாணவர்',
    receivedFrom: 'பெறப்பட்டது',
    received: (a) => `${a} நன்றியுடன் பெறப்பட்டது`,
    against: 'பட்டியல் எண்',
    method: 'செலுத்திய முறை',
    reference: 'குறிப்பு எண்',
    amount: 'பெற்ற தொகை',
    billTotal: 'பட்டியல் மொத்தம்',
    balanceAfter: 'இந்தப் பட்டியலில் மீதி',
    settled: 'இந்தப் பட்டியல் முழுமையாகச் செலுத்தப்பட்டது.',
    receivedBy: 'பெற்றவர்',
    thanks: 'இந்த ரசீதை வைத்திருக்கவும். காசோலை வங்கியில் வரவான பின்பே செல்லும்.',
  },
  hi: {
    title: 'शुल्क रसीद',
    receiptNo: 'रसीद संख्या',
    date: 'दिनांक',
    pupil: 'विद्यार्थी',
    receivedFrom: 'प्राप्त किया',
    received: (a) => `${a} की राशि धन्यवाद सहित प्राप्त हुई`,
    against: 'बिल संख्या',
    method: 'भुगतान का तरीका',
    reference: 'संदर्भ',
    amount: 'प्राप्त राशि',
    billTotal: 'बिल की कुल राशि',
    balanceAfter: 'इस बिल पर शेष',
    settled: 'इस बिल का पूरा भुगतान हो गया है।',
    receivedBy: 'प्राप्तकर्ता',
    thanks: 'कृपया यह रसीद संभाल कर रखें। चेक बैंक में जमा होने के बाद ही मान्य है।',
  },
};

function renderReceiptSheet(r: ReceiptPaper, language: PaperLanguage, copyLabel: string | null): string {
  const t = RECEIPT_LABELS[language];
  const b = BILL_LABELS[language];
  const base = LABELS[language];
  const e = escapeHtml;
  const money = (paise: number) => `&#8377; ${formatRupees(paise)}`;
  const heading = [r.campusName, r.campusAddress].filter(Boolean).map((x) => e(x ?? '')).join(' · ');
  return `<section class="sheet receipt">
    ${r.refunded ? `<div class="stamp">${base.refundedStamp}</div>` : ''}
    ${copyLabel ? `<div class="copy">${e(copyLabel)}</div>` : ''}
    <h1>${e(r.schoolName)}</h1>
    <div class="campus">${heading}${r.board ? ` · ${b.board}: ${e(r.board.toUpperCase())}` : ''}${r.supplierGstin ? ` · ${base.gstin}: ${e(r.supplierGstin)}` : ''}</div>
    <h2>${t.title}</h2>
    <div class="meta">
      <dl>
        <dt>${t.receiptNo}</dt><dd>${e(r.receiptNo)}</dd>
        <dt>${t.date}</dt><dd>${e(formatDate(r.paidOn))}</dd>
      </dl>
      <dl>
        <dt>${t.pupil}</dt><dd>${e(r.pupilName)}</dd>
        ${r.admissionNo ? `<dt>${b.admissionNo}</dt><dd>${e(r.admissionNo)}</dd>` : ''}
        ${r.className ? `<dt>${b.className}</dt><dd>${e(r.className)}</dd>` : ''}
      </dl>
      <dl>
        ${r.receivedFrom ? `<dt>${t.receivedFrom}</dt><dd>${e(r.receivedFrom)}</dd>` : ''}
        <dt>${t.against}</dt><dd>${e(r.invoiceNumber)}</dd>
        <dt>${b.academicYear}</dt><dd>${e(r.academicYear)} · ${e(b.term(r.instalmentNo, r.instalments))}</dd>
      </dl>
    </div>
    <p class="said">${e(t.received(rupeesInWords(r.amountPaise)))}.</p>
    <table>
      <tbody>
        <tr><th>${t.method}</th><td>${e(b.methods[r.method] ?? r.method)}</td></tr>
        ${r.reference ? `<tr><th>${t.reference}</th><td>${e(r.reference)}</td></tr>` : ''}
        <tr><th>${t.billTotal}</th><td class="n">${money(r.billTotalPaise)}</td></tr>
      </tbody>
      <tfoot>
        <tr class="total"><th>${t.amount}</th><td class="n">${money(r.amountPaise)}</td></tr>
        <tr class="due"><th>${t.balanceAfter}</th><td class="n">${money(r.balanceAfterPaise)}</td></tr>
      </tfoot>
    </table>
    ${r.balanceAfterPaise === 0 && !r.refunded ? `<p class="pay">${t.settled}</p>` : ''}
    <div class="sign"><span>${t.receivedBy}</span></div>
    <div class="foot">${t.thanks} ${base.footer}</div>
  </section>`;
}

/** One receipt, once or as the parent's and the school's copies. */
export function renderReceipt(receipt: ReceiptPaper, language: PaperLanguage, copies: PaperCopies = 'one'): string {
  const b = BILL_LABELS[language];
  const labels: (string | null)[] =
    copies === 'both' ? [b.parentCopy, b.schoolCopy]
    : copies === 'parent' ? [b.parentCopy]
    : copies === 'school' ? [b.schoolCopy]
    : [null];
  return page(language, receipt.receiptNo, labels.map((l) => renderReceiptSheet(receipt, language, l)).join('\n'));
}
