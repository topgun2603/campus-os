/**
 * The details a student record holds beyond its register line, as the console
 * asks for them (S4-WEB-93, on S4-API-97).
 *
 * The checks here mirror the API's (services/api/src/students/student-details.ts
 * and students.dto.ts) so a bad PIN or a mistyped Aadhaar is caught beside the
 * box it was typed in, before anything is sent. The server still checks: this
 * is the courtesy, not the lock.
 */

/** The body's names, grouped by the form section that asks for them. */
export const DETAIL_SECTIONS = {
  contact: ['addressLine', 'city', 'state', 'pinCode', 'emergencyContactName', 'emergencyContactPhone'],
  health: ['bloodGroup', 'allergies'],
  ids: ['aadhaar', 'apaarId', 'pen', 'rollNumber'],
  background: ['religion', 'socialCategory', 'motherTongue', 'nationality', 'previousSchool'],
} as const;

export type DetailSection = keyof typeof DETAIL_SECTIONS;
export type DetailKey = (typeof DETAIL_SECTIONS)[DetailSection][number];

export const DETAIL_KEYS: readonly DetailKey[] = Object.values(DETAIL_SECTIONS).flat();

/** UDISE+ social categories, as the API's CHECK spells them. */
export const SOCIAL_CATEGORIES = ['General', 'OBC', 'SC', 'ST', 'EWS'] as const;

/** The longest each may be, as the API's DTO allows. */
export const DETAIL_MAX: Record<DetailKey, number> = {
  addressLine: 300,
  city: 80,
  state: 80,
  pinCode: 12,
  emergencyContactName: 120,
  emergencyContactPhone: 20,
  bloodGroup: 40,
  allergies: 500,
  aadhaar: 16,
  apaarId: 16,
  pen: 20,
  rollNumber: 20,
  religion: 60,
  socialCategory: 10,
  motherTongue: 60,
  nationality: 60,
  previousSchool: 160,
};

// ------------------------------------------------------------------ Verhoeff

const D: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

const P: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** True when the digits, check digit last, pass the Verhoeff check. */
export function verhoeffValid(digits: string): boolean {
  if (!/^[0-9]+$/.test(digits)) return false;
  let c = 0;
  [...digits].reverse().forEach((digit, i) => {
    c = D[c]?.[P[i % 8]?.[Number(digit)] ?? 0] ?? 0;
  });
  return c === 0;
}

/** Twelve digits, not starting 0 or 1, with a Verhoeff check digit last. */
export function aadhaarValid(value: string): boolean {
  return /^[2-9][0-9]{11}$/.test(value) && verhoeffValid(value);
}

/** Spaces and hyphens out, as Aadhaar, APAAR and PIN are printed with them. */
export function digitsOnly(value: string): string {
  return value.replace(/[\s-]/g, '');
}

/** +91 and ten digits when it is an Indian number; the input unchanged otherwise. */
export function indianPhone(value: string): string {
  const digits = value.replace(/[\s\-().]/g, '');
  const match = /^(?:\+91|0091|91(?=[0-9]{10}$)|0)?([1-9][0-9]{9})$/.exec(digits);
  return match ? `+91${match[1]}` : value;
}

// -------------------------------------------------------------------- checks

/** Why a detail would be refused, in a word the strings turn into a sentence. */
export type DetailProblem = 'pin' | 'phone' | 'aadhaar' | 'apaar' | 'category' | 'tooLong';

/** What the API would refuse this value for, or null when it would take it. Blank is fine. */
export function checkDetail(key: DetailKey, raw: string): DetailProblem | null {
  const value = raw.trim();
  if (value === '') return null;
  switch (key) {
    case 'pinCode':
      return /^[1-9][0-9]{5}$/.test(digitsOnly(value)) ? null : 'pin';
    case 'emergencyContactPhone':
      return /^\+91[0-9]{10}$/.test(indianPhone(value)) ? null : 'phone';
    case 'aadhaar':
      return aadhaarValid(digitsOnly(value)) ? null : 'aadhaar';
    case 'apaarId':
      return /^[0-9]{12}$/.test(digitsOnly(value)) ? null : 'apaar';
    case 'socialCategory':
      return (SOCIAL_CATEGORIES as readonly string[]).includes(value) ? null : 'category';
    default:
      return value.length > DETAIL_MAX[key] ? 'tooLong' : null;
  }
}

/** Every refused field, by key. */
export function checkDetails(values: Readonly<Record<DetailKey, string>>, skip: ReadonlySet<string>) {
  const out: Partial<Record<DetailKey, DetailProblem>> = {};
  for (const key of DETAIL_KEYS) {
    if (skip.has(key)) continue;
    const problem = checkDetail(key, values[key]);
    if (problem) out[key] = problem;
  }
  return out;
}

/** The section a field is asked in. */
export function sectionOf(key: DetailKey): DetailSection {
  return (Object.keys(DETAIL_SECTIONS) as DetailSection[]).find((s) =>
    (DETAIL_SECTIONS[s] as readonly string[]).includes(key),
  ) as DetailSection;
}

/** The form's starting values, from the record or blank for a new one. */
export function detailValues(
  record?: Partial<Record<DetailKey, string | null | undefined>> | undefined,
  withheld: ReadonlySet<string> = new Set(),
): Record<DetailKey, string> {
  const out = {} as Record<DetailKey, string>;
  // A withheld field starts blank, so its mask is never mistaken for a value
  // to compare against or to send.
  for (const key of DETAIL_KEYS) out[key] = withheld.has(key) ? '' : (record?.[key] ?? '');
  return out;
}

/**
 * What to send for the details.
 *
 * Admitting: only what was filled in. Correcting: only what changed from the
 * record, with an emptied box sent as null - which the API reads as "clear
 * it". A withheld field is never sent either way, so a role whose mask hides
 * it cannot meet the API's 403 by accident.
 */
export function detailDraft(
  initial: Readonly<Record<DetailKey, string>>,
  current: Readonly<Record<DetailKey, string>>,
  editing: boolean,
  withheld: ReadonlySet<string>,
): Partial<Record<DetailKey, string | null>> {
  const out: Partial<Record<DetailKey, string | null>> = {};
  for (const key of DETAIL_KEYS) {
    if (withheld.has(key)) continue;
    const now = current[key].trim();
    if (editing) {
      if (now !== initial[key].trim()) out[key] = now === '' ? null : now;
    } else if (now !== '') {
      out[key] = now;
    }
  }
  return out;
}
