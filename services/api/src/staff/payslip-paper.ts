import {
  PAGE_STYLE,
  escapeHtml,
  formatDate,
  formatRupees,
  rupeesInWords,
  type PaperLanguage,
} from '../tax/invoice-paper';

/**
 * The printable payslip (S4-API-143): one A4 sheet per person per month.
 *
 * Every figure on it comes from the database - the payslip is the sum of its
 * lines, kept so by triggers - and nothing here adds anything up except the
 * two column totals, which are the payslip's own gross and deductions, read
 * back rather than summed. A payslip somebody is handed must agree with the
 * run the school approved, to the paisa.
 *
 * It shares the fee bill's page style, so a school's papers look like one
 * school's, and it prints from any browser with no network: inline styles,
 * no fonts or images fetched.
 */
export interface PayslipPaperLine {
  name: string;
  amountPaise: number;
  statutory: boolean;
}

export interface PayslipPaper {
  /** The payslip's id: the file name and nothing else. */
  id: string;
  schoolName: string;
  campusName: string;
  campusAddress: string | null;
  /** The month, as the run's period: always the 1st, `YYYY-MM-01`. */
  period: string;
  runStatus: 'draft' | 'approved' | 'paid' | 'cancelled';
  /** When the run was marked paid, `YYYY-MM-DD` in India; null until then. */
  paidOn: string | null;
  employee: {
    fullName: string;
    employeeNo: string;
    designation: string | null;
    department: string | null;
    category: string | null;
    joinedOn: string | null;
    pan: string | null;
    uan: string | null;
    aadhaarLast4: string | null;
  };
  lopDays: number;
  earnings: PayslipPaperLine[];
  deductions: PayslipPaperLine[];
  grossPaise: number;
  deductionPaise: number;
  netPaise: number;
}

export const PAYSLIP_COPIES = ['one', 'employee', 'office', 'both'] as const;
export type PayslipCopies = (typeof PAYSLIP_COPIES)[number];

interface PayslipLabels {
  payslip: string;
  payslipFor: (month: string) => string;
  employee: string;
  employeeNo: string;
  designation: string;
  department: string;
  category: string;
  joinedOn: string;
  pan: string;
  uan: string;
  aadhaar: string;
  status: string;
  statuses: Record<PayslipPaper['runStatus'], string>;
  paidOn: (day: string) => string;
  daysInMonth: string;
  lopDays: string;
  paidDays: string;
  earnings: string;
  deductions: string;
  amount: string;
  statutory: string;
  noDeductions: string;
  noEarnings: string;
  gross: string;
  totalDeductions: string;
  net: string;
  inWords: string;
  employeeCopy: string;
  officeCopy: string;
  signatory: string;
  employeeSign: string;
  draftNote: string;
  draftStamp: string;
  cancelledStamp: string;
  footer: string;
  runTitle: (month: string, campus: string) => string;
}

const LOCALES: Record<PaperLanguage, string> = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' };

const LABELS: Record<PaperLanguage, PayslipLabels> = {
  en: {
    payslip: 'Payslip',
    payslipFor: (month) => `Payslip for ${month}`,
    employee: 'Employee',
    employeeNo: 'Employee no.',
    designation: 'Designation',
    department: 'Department',
    category: 'Category',
    joinedOn: 'Date of joining',
    pan: 'PAN',
    uan: 'UAN (PF)',
    aadhaar: 'Aadhaar (last 4)',
    status: 'Status',
    statuses: { draft: 'Draft', approved: 'Approved', paid: 'Paid', cancelled: 'Cancelled' },
    paidOn: (day) => `Paid on ${day}`,
    daysInMonth: 'Days in the month',
    lopDays: 'Loss of pay days',
    paidDays: 'Paid days',
    earnings: 'Earnings',
    deductions: 'Deductions',
    amount: 'Amount',
    statutory: 'statutory',
    noDeductions: 'No deductions',
    noEarnings: 'No earnings',
    gross: 'Gross earnings',
    totalDeductions: 'Total deductions',
    net: 'Net pay',
    inWords: 'Net pay in words',
    employeeCopy: 'Employee copy',
    officeCopy: 'Office copy',
    signatory: 'Authorised signatory',
    employeeSign: 'Employee signature',
    draftNote: 'This run is still a draft: the figures may change until it is approved.',
    draftStamp: 'DRAFT',
    cancelledStamp: 'CANCELLED',
    footer: 'A computer-generated payslip from the school’s payroll.',
    runTitle: (month, campus) => `Payslips for ${month} · ${campus}`,
  },
  ta: {
    payslip: 'ஊதியச் சீட்டு',
    payslipFor: (month) => `${month} மாதத்திற்கான ஊதியச் சீட்டு`,
    employee: 'பணியாளர்',
    employeeNo: 'பணியாளர் எண்',
    designation: 'பதவி',
    department: 'துறை',
    category: 'பிரிவு',
    joinedOn: 'பணியில் சேர்ந்த நாள்',
    pan: 'PAN',
    uan: 'UAN (PF)',
    aadhaar: 'ஆதார் (கடைசி 4 இலக்கங்கள்)',
    status: 'நிலை',
    statuses: { draft: 'வரைவு', approved: 'அங்கீகரிக்கப்பட்டது', paid: 'வழங்கப்பட்டது', cancelled: 'ரத்து செய்யப்பட்டது' },
    paidOn: (day) => `${day} அன்று வழங்கப்பட்டது`,
    daysInMonth: 'மாதத்தின் நாட்கள்',
    lopDays: 'ஊதிய இழப்பு நாட்கள்',
    paidDays: 'ஊதியம் பெறும் நாட்கள்',
    earnings: 'வரவுகள்',
    deductions: 'பிடித்தங்கள்',
    amount: 'தொகை',
    statutory: 'சட்டப்படி',
    noDeductions: 'பிடித்தங்கள் இல்லை',
    noEarnings: 'வரவுகள் இல்லை',
    gross: 'மொத்த வரவுகள்',
    totalDeductions: 'மொத்தப் பிடித்தங்கள்',
    net: 'நிகர ஊதியம்',
    inWords: 'நிகர ஊதியம் சொற்களில்',
    employeeCopy: 'பணியாளர் நகல்',
    officeCopy: 'அலுவலக நகல்',
    signatory: 'அங்கீகரிக்கப்பட்ட கையொப்பம்',
    employeeSign: 'பணியாளர் கையொப்பம்',
    draftNote: 'இது இன்னும் வரைவு: அங்கீகரிக்கப்படும் வரை தொகைகள் மாறலாம்.',
    draftStamp: 'வரைவு',
    cancelledStamp: 'ரத்து',
    footer: 'பள்ளியின் ஊதியப் பதிவிலிருந்து கணினியால் உருவாக்கப்பட்ட ஊதியச் சீட்டு.',
    runTitle: (month, campus) => `${month} ஊதியச் சீட்டுகள் · ${campus}`,
  },
  hi: {
    payslip: 'वेतन पर्ची',
    payslipFor: (month) => `${month} की वेतन पर्ची`,
    employee: 'कर्मचारी',
    employeeNo: 'कर्मचारी संख्या',
    designation: 'पद',
    department: 'विभाग',
    category: 'श्रेणी',
    joinedOn: 'कार्यग्रहण तिथि',
    pan: 'PAN',
    uan: 'UAN (PF)',
    aadhaar: 'आधार (अंतिम 4 अंक)',
    status: 'स्थिति',
    statuses: { draft: 'ड्राफ़्ट', approved: 'स्वीकृत', paid: 'भुगतान किया गया', cancelled: 'रद्द' },
    paidOn: (day) => `${day} को भुगतान किया गया`,
    daysInMonth: 'माह के दिन',
    lopDays: 'बिना वेतन के दिन',
    paidDays: 'वेतन वाले दिन',
    earnings: 'आय',
    deductions: 'कटौतियाँ',
    amount: 'राशि',
    statutory: 'वैधानिक',
    noDeductions: 'कोई कटौती नहीं',
    noEarnings: 'कोई आय नहीं',
    gross: 'सकल आय',
    totalDeductions: 'कुल कटौती',
    net: 'शुद्ध वेतन',
    inWords: 'शुद्ध वेतन शब्दों में',
    employeeCopy: 'कर्मचारी प्रति',
    officeCopy: 'कार्यालय प्रति',
    signatory: 'अधिकृत हस्ताक्षरकर्ता',
    employeeSign: 'कर्मचारी के हस्ताक्षर',
    draftNote: 'यह रन अभी ड्राफ़्ट है: स्वीकृति तक राशियाँ बदल सकती हैं।',
    draftStamp: 'ड्राफ़्ट',
    cancelledStamp: 'रद्द',
    footer: 'स्कूल के पेरोल से कंप्यूटर द्वारा बनाई गई वेतन पर्ची।',
    runTitle: (month, campus) => `${month} की वेतन पर्चियाँ · ${campus}`,
  },
};

/** '2026-11-01' -> 'November 2026' in the language asked for. */
export function monthName(period: string, language: PaperLanguage): string {
  const date = new Date(`${period.slice(0, 7)}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return period;
  return date.toLocaleDateString(LOCALES[language], { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** How many days the month has: 28 to 31. */
export function daysInMonth(period: string): number {
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) throw new RangeError(`Not a month: ${period}`);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Loss of pay may be half days; never shown as 2.50. */
function days(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function sheet(p: PayslipPaper, language: PaperLanguage, copyLabel: string | null): string {
  const t = LABELS[language];
  const e = escapeHtml;
  const money = (paise: number) => `&#8377; ${formatRupees(paise)}`;
  const month = monthName(p.period, language);
  const total = daysInMonth(p.period);
  const paidDays = Math.max(0, total - p.lopDays);

  const fact = (label: string, value: string | null) =>
    value ? `<dt>${label}</dt><dd>${e(value)}</dd>` : '';

  const column = (lines: PayslipPaperLine[], empty: string) =>
    lines.length
      ? lines
          .map(
            (l) =>
              `<tr><td>${e(l.name)}${l.statutory ? ` <span class="tag">${t.statutory}</span>` : ''}</td><td class="n">${money(l.amountPaise)}</td></tr>`,
          )
          .join('')
      : `<tr><td colspan="2" class="none">${empty}</td></tr>`;

  const stamp =
    p.runStatus === 'draft' ? `<div class="stamp">${t.draftStamp}</div>`
    : p.runStatus === 'cancelled' ? `<div class="stamp">${t.cancelledStamp}</div>`
    : '';
  const status =
    p.runStatus === 'paid' && p.paidOn ? t.paidOn(formatDate(p.paidOn)) : t.statuses[p.runStatus];

  return `<section class="sheet payslip" data-payslip="${e(p.id)}">
    ${stamp}
    ${copyLabel ? `<div class="copy">${copyLabel}</div>` : ''}
    <h1>${e(p.schoolName)}</h1>
    <div class="campus">${e(p.campusName)}${p.campusAddress ? ` · ${e(p.campusAddress)}` : ''}</div>
    <h2>${t.payslipFor(e(month))}</h2>
    ${p.runStatus === 'draft' ? `<p class="note">${t.draftNote}</p>` : ''}
    <div class="meta">
      <dl>
        ${fact(t.employee, p.employee.fullName)}
        ${fact(t.employeeNo, p.employee.employeeNo)}
        ${fact(t.designation, p.employee.designation)}
        ${fact(t.department, p.employee.department)}
        ${fact(t.category, p.employee.category)}
      </dl>
      <dl>
        ${fact(t.joinedOn, p.employee.joinedOn ? formatDate(p.employee.joinedOn) : null)}
        ${fact(t.pan, p.employee.pan)}
        ${fact(t.uan, p.employee.uan)}
        ${fact(t.aadhaar, p.employee.aadhaarLast4 ? `XXXX XXXX ${p.employee.aadhaarLast4}` : null)}
        ${fact(t.status, status)}
      </dl>
      <dl>
        <dt>${t.daysInMonth}</dt><dd>${total}</dd>
        <dt>${t.lopDays}</dt><dd>${days(p.lopDays)}</dd>
        <dt>${t.paidDays}</dt><dd>${days(paidDays)}</dd>
      </dl>
    </div>
    <div class="cols">
      <table class="small">
        <thead><tr><th>${t.earnings}</th><th class="n">${t.amount}</th></tr></thead>
        <tbody>${column(p.earnings, t.noEarnings)}</tbody>
        <tfoot><tr class="total"><th>${t.gross}</th><td class="n">${money(p.grossPaise)}</td></tr></tfoot>
      </table>
      <table class="small">
        <thead><tr><th>${t.deductions}</th><th class="n">${t.amount}</th></tr></thead>
        <tbody>${column(p.deductions, t.noDeductions)}</tbody>
        <tfoot><tr class="total"><th>${t.totalDeductions}</th><td class="n">${money(p.deductionPaise)}</td></tr></tfoot>
      </table>
    </div>
    <div class="netpay"><span>${t.net}</span><strong>${money(p.netPaise)}</strong></div>
    <dl class="words"><dt>${t.inWords}</dt><dd>${rupeesInWords(p.netPaise)}</dd></dl>
    <div class="signs"><span>${t.employeeSign}</span><span>${t.signatory}</span></div>
    <div class="foot">${t.footer}</div>
  </section>`;
}

const PAYSLIP_STYLE = `  .payslip .meta { flex-wrap: wrap; }
  .payslip .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; align-items: start; }
  .payslip .cols tfoot th { text-align: left; }
  .payslip .tag { font-size: 8pt; color: #4a5160; border: 1px solid #d5d9e0; border-radius: 1.5mm; padding: 0 1mm; }
  .payslip td.none { color: #8a909c; }
  .payslip .netpay { display: flex; justify-content: space-between; align-items: baseline; margin-top: 5mm;
                     padding: 3mm 4mm; background: #f1f3f6; border-radius: 2mm; font-size: 12pt; }
  .payslip .netpay strong { font-size: 15pt; }
  .payslip .signs { display: flex; justify-content: space-between; margin-top: 18mm; }
  .payslip .signs span { border-top: 1px solid #14181f; padding-top: 1.5mm; min-width: 55mm; text-align: center; font-size: 9.5pt; }
`;

/**
 * One or more payslips, each on its own sheet: once, or once for the
 * employee and once for the office. A payslip never runs across a page.
 */
export function renderPayslips(
  papers: PayslipPaper[],
  language: PaperLanguage,
  copies: PayslipCopies = 'one',
  title?: string,
): string {
  const t = LABELS[language];
  const labels: (string | null)[] =
    copies === 'both' ? [t.employeeCopy, t.officeCopy]
    : copies === 'employee' ? [t.employeeCopy]
    : copies === 'office' ? [t.officeCopy]
    : [null];
  const sheets = papers.flatMap((p) => labels.map((label) => sheet(p, language, label))).join('\n');
  const first = papers[0];
  const heading = title ?? (first ? `${t.payslip} · ${first.employee.fullName} · ${monthName(first.period, language)}` : t.payslip);
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(heading)}</title>
<style>
${PAGE_STYLE}${PAYSLIP_STYLE}</style>
</head>
<body>
${sheets}
</body>
</html>`;
}

/** The title of a whole run's payslips. */
export function runTitle(period: string, campus: string, language: PaperLanguage): string {
  return LABELS[language].runTitle(monthName(period, language), campus);
}
