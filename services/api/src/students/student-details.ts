/**
 * The details a student record holds beyond its register line (S4-API-97):
 * address and contact, health basics, government identifiers, background.
 *
 * One list, read by the DTOs' shape, the service's INSERT and UPDATE, and the
 * record it returns, so a field cannot be accepted and then not saved, or
 * saved and then not shown.
 */

/** The body's name and the column, in the order the profile shows them. */
export const DETAIL_FIELDS = [
  { key: 'addressLine', column: 'address_line' },
  { key: 'city', column: 'city' },
  { key: 'state', column: 'state' },
  { key: 'pinCode', column: 'pin_code' },
  { key: 'emergencyContactName', column: 'emergency_contact_name' },
  { key: 'emergencyContactPhone', column: 'emergency_contact_phone' },
  { key: 'bloodGroup', column: 'blood_group' },
  { key: 'allergies', column: 'allergies' },
  { key: 'aadhaar', column: 'aadhaar' },
  { key: 'apaarId', column: 'apaar_id' },
  { key: 'pen', column: 'pen' },
  { key: 'rollNumber', column: 'roll_number' },
  { key: 'religion', column: 'religion' },
  { key: 'socialCategory', column: 'social_category' },
  { key: 'motherTongue', column: 'mother_tongue' },
  { key: 'nationality', column: 'nationality' },
  { key: 'previousSchool', column: 'previous_school' },
] as const;

export type DetailKey = (typeof DETAIL_FIELDS)[number]['key'];
export type DetailColumn = (typeof DETAIL_FIELDS)[number]['column'];

/** UDISE+ social categories, as the CHECK in 0290 spells them. */
export const SOCIAL_CATEGORIES = ['General', 'OBC', 'SC', 'ST', 'EWS'] as const;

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
  const reversed = [...digits].reverse();
  // The tables are total over 0-9, so a lookup is never undefined here; the
  // fallback only satisfies the index type.
  reversed.forEach((digit, i) => {
    c = D[c]?.[P[i % 8]?.[Number(digit)] ?? 0] ?? 0;
  });
  return c === 0;
}

/**
 * An Aadhaar number UIDAI could have issued: twelve digits, not starting with
 * 0 or 1 (none is issued so), with a Verhoeff check digit last. Catches the
 * transposed pair and the single wrong digit, which is most of what a clerk
 * copying a card gets wrong.
 */
export function aadhaarValid(value: string): boolean {
  return /^[2-9][0-9]{11}$/.test(value) && verhoeffValid(value);
}

/** What a reader without the field shown is given: the last four, for matching a paper form. */
export function maskAadhaar(value: string | null): string | null {
  return value ? `XXXX-XXXX-${value.slice(-4)}` : null;
}

// --------------------------------------------------------------- normalisers

/**
 * An Indian phone number as +91 and ten digits, or the input unchanged when it
 * is not one, so the validator can refuse it with the person's own text.
 *
 * Accepts what people write: 98400 12345, 098400-12345, +91 98400 12345,
 * (044) 2345 6789. A mobile is ten digits starting 6 to 9; a landline is the
 * STD code and number, ten digits together once its leading 0 is dropped.
 */
export function indianPhone(value: string): string {
  const digits = value.replace(/[\s\-().]/g, '');
  const match = /^(?:\+91|0091|91(?=[0-9]{10}$)|0)?([1-9][0-9]{9})$/.exec(digits);
  return match ? `+91${match[1]}` : value;
}

/** Spaces and hyphens out, as Aadhaar, APAAR and PIN are printed with them. */
export function digitsOnly(value: string): string {
  return value.replace(/[\s-]/g, '');
}
