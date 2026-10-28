/**
 * The 80G rules a donation receipt follows (S4-API-10), in one place.
 *
 * Every rule here that a chartered accountant might read differently is also
 * in the owner's question list for the CA, with the default this file follows.
 * Changing one is changing a constant here, and the tests that pin it.
 */

/**
 * Section 80G(5D): a donation in cash above Rs 2,000 is not deductible. In
 * paise. The receipt is still issued - the school has the money - and says
 * plainly that it carries no 80G deduction.
 */
export const CASH_80G_LIMIT_PAISE = 200_000;

/**
 * Above this, an 80G receipt needs the donor's PAN. The school reports every
 * 80G donor in Form 10BD with an identification number, and a deduction the
 * department cannot match to a PAN is a deduction the donor loses; Rs 2,000
 * is the default the owner's CA is asked to confirm (owner question CA-80G-2).
 * At or below it a PAN is asked for and not required.
 */
export const PAN_REQUIRED_ABOVE_PAISE = 200_000;

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/**
 * The fourth character is the holder's status: P individual, C company, H HUF,
 * F firm, A AOP, T trust, B BOI, L local authority, J artificial juridical
 * person, G government.
 */
const HOLDER = new Set(['P', 'C', 'H', 'F', 'A', 'T', 'B', 'L', 'J', 'G']);

/** Upper-cased and stripped of spaces; null when nothing was given. */
export function normalisePan(value: string | null | undefined): string | null {
  const text = value?.replace(/\s+/g, '').toUpperCase();
  return text ? text : null;
}

/** The Income Tax Department's shape, and a holder status that exists. */
export function isValidPan(pan: string): boolean {
  return PAN.test(pan) && HOLDER.has(pan.charAt(3));
}

/** XXXXXX234F: the last four characters, which identify it to its holder and nobody else. */
export function maskPan(pan: string | null): string | null {
  if (!pan) return null;
  return `XXXXXX${pan.slice(-4)}`;
}

/** April to March, written '2026-27', for a day written 'YYYY-MM-DD'. */
export function financialYearOf(day: string): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Today in India, 'YYYY-MM-DD'. Receipts are dated where the school is. */
export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function underHundred(n: number): string {
  if (n < 20) return ONES[n] as string;
  const ten = TENS[Math.floor(n / 10)] as string;
  return n % 10 ? `${ten} ${ONES[n % 10]}` : ten;
}

function underThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest) parts.push(underHundred(rest));
  return parts.join(' ');
}

/** A whole number in the Indian system: crore, lakh, thousand. */
function indianWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  if (lakh) parts.push(`${underHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${underHundred(thousand)} Thousand`);
  if (rest) parts.push(underThousand(rest));
  return parts.join(' ');
}

/**
 * The amount as a receipt writes it: "Rupees Two Lakh Fifty Thousand Only",
 * with "and Fifty Paise" when there are paise.
 */
export function amountInWords(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise <= 0) throw new RangeError('An amount in words needs a positive whole number of paise.');
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  const head = rupees ? `Rupees ${indianWords(rupees)}` : 'Rupees Zero';
  return rest ? `${head} and ${underHundred(rest)} Paise Only` : `${head} Only`;
}

export interface Registration {
  trust_name: string;
  trust_pan: string;
  trust_address: string | null;
  registration_no: string;
  valid_from: string;
  valid_until: string;
}

export const REASONS = {
  notAsked: 'The donor did not ask for an 80G receipt.',
  noRegistration: 'The school has not recorded an 80G registration, so this receipt carries no 80G deduction.',
  outsideValidity: (from: string, until: string) =>
    `The school's 80G registration is valid from ${from} to ${until}, and this donation falls outside it.`,
  cashOver2000:
    'Cash donation above Rs 2,000: not eligible for deduction under section 80G (section 80G(5D)). ' +
    'Give by cheque, bank transfer or online for an 80G receipt.',
} as const;

/**
 * Whether a receipt for this donation claims 80G, and if not, why - in the
 * words the receipt prints. The PAN rule is not here: a donation that needs a
 * PAN and has none is refused before it is recorded, not receipted without 80G.
 */
export function eligibility(input: {
  wants80g: boolean;
  mode: string;
  amountPaise: number;
  receivedOn: string;
  registration: Registration | null;
}): { eligible: true; reason: null } | { eligible: false; reason: string } {
  if (input.mode === 'cash' && input.amountPaise > CASH_80G_LIMIT_PAISE) {
    return { eligible: false, reason: REASONS.cashOver2000 };
  }
  if (!input.wants80g) return { eligible: false, reason: REASONS.notAsked };
  const reg = input.registration;
  if (!reg) return { eligible: false, reason: REASONS.noRegistration };
  if (input.receivedOn < reg.valid_from || input.receivedOn > reg.valid_until) {
    return { eligible: false, reason: REASONS.outsideValidity(reg.valid_from, reg.valid_until) };
  }
  return { eligible: true, reason: null };
}

/** Whether recording this donation needs a PAN first. */
export function needsPan(input: { wants80g: boolean; mode: string; amountPaise: number }): boolean {
  if (!input.wants80g) return false;
  // Cash above the limit is never 80G, so a PAN would buy the donor nothing.
  if (input.mode === 'cash' && input.amountPaise > CASH_80G_LIMIT_PAISE) return false;
  return input.amountPaise > PAN_REQUIRED_ABOVE_PAISE;
}

/** Form 10BD's mode of receipt. */
export function form10bdMode(mode: string): string {
  return mode === 'cash' ? 'Cash' : 'Electronic modes including account payee cheque/draft';
}

/** Form 10BD's donation type. */
export function form10bdType(type: string): string {
  return type === 'corpus' ? 'Corpus' : type === 'specific_grant' ? 'Specific grant' : 'Others';
}
