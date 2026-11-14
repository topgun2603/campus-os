/**
 * The details a student record holds beyond its register line (S4-API-97):
 * address and contact, health basics, government identifiers, background.
 *
 * One list, read by the DTOs' shape, the service's INSERT and UPDATE, and the
 * record it returns, so a field cannot be accepted and then not saved, or
 * saved and then not shown.
 */

import { openPii, sealPii } from '../common/pii-cipher';
import { readDate } from './import-reading';

/**
 * The body's name and the column, in the order the profile shows them.
 *
 * Aadhaar's "column" is the name its field mask uses; since S4-API-100 there
 * is no plain column behind it - see PLAIN_DETAIL_FIELDS.
 */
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
  // S4-API-101: the day they were admitted, which tells a new admission's fee
  // from a returning pupil's. A date, so it is read back as text (see
  // detailColumn) and read day first from a file, as a date of birth is.
  { key: 'admittedOn', column: 'admitted_on' },
] as const;

export type DetailKey = (typeof DETAIL_FIELDS)[number]['key'];
export type DetailColumn = (typeof DETAIL_FIELDS)[number]['column'];

type DetailField = (typeof DETAIL_FIELDS)[number];
type PlainDetailField = Exclude<DetailField, { key: 'aadhaar' }>;
export type PlainDetailColumn = PlainDetailField['column'];

/**
 * The details kept as a plain column of their own: every one but Aadhaar.
 *
 * Aadhaar is sealed (S4-API-100): student.aadhaar_cipher holds it encrypted
 * and student.aadhaar_last4 the four digits a mask shows. It stays in
 * DETAIL_FIELDS, because it is accepted, validated, masked and audited by name
 * like the others, but every SELECT, INSERT and UPDATE is built from this list
 * and handles the sealed pair by name. The plain student.aadhaar column of
 * 0290 is read and written by nothing but the one-off backfill
 * (scripts/aadhaar-backfill.ts), and 0295 refuses any new value in it.
 */
export const PLAIN_DETAIL_FIELDS = DETAIL_FIELDS.filter(
  (field): field is PlainDetailField => field.key !== 'aadhaar',
);

/** A detail column as the SELECT reads it: a date as its ISO day, not a timestamp. */
export function detailColumn(column: PlainDetailColumn, alias = 's'): string {
  return column === 'admitted_on' ? `${alias}.admitted_on::text AS admitted_on` : `${alias}.${column}`;
}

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

/**
 * What a reader without the field shown is given: the last four, for matching
 * a paper form. Made from the stored last four, so it never needs the key.
 */
export function maskAadhaar(value: string | null): string | null {
  return value ? `XXXX-XXXX-${value.slice(-4)}` : null;
}

/**
 * What a sealed Aadhaar is bound to (S4-API-100): the field, the school and
 * the pupil, as GCM's additional data. A ciphertext moved to another pupil's
 * row, or another school's, does not open.
 */
export const aadhaarBinding = (tenantId: string, studentId: string): string =>
  `student.aadhaar:${tenantId}:${studentId}`;

/** A whole, validated Aadhaar as the two columns that keep it. */
export function sealAadhaar(
  value: string,
  tenantId: string,
  studentId: string,
  env: NodeJS.ProcessEnv = process.env,
): { cipher: string; last4: string } {
  return { cipher: sealPii(value, aadhaarBinding(tenantId, studentId), env), last4: value.slice(-4) };
}

/**
 * The whole number, for a reader whose field mask shows it. Throws - never
 * falls back to the mask - when the value does not open, because a number that
 * fails its tag was altered or moved, and saying so is the point.
 */
export function openAadhaar(
  cipher: string,
  tenantId: string,
  studentId: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return openPii(cipher, aadhaarBinding(tenantId, studentId), env);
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

// ------------------------------------------------------------ one sentence each

/**
 * What a refused detail is told, once. The DTO's decorators and the
 * spreadsheet import (S4-WEB-93) read the same sentences, so a PIN refused on
 * the form and on line 14 of a file is refused in the same words.
 */
export const DETAIL_MESSAGES = {
  pinCode: 'A PIN code is six digits and does not start with 0.',
  emergencyContactPhone:
    'Give the emergency contact as an Indian phone number: ten digits, with or without +91.',
  aadhaar:
    'That is not an Aadhaar number: it is twelve digits, and the last is a check digit this one does not match. Copy it from the card again.',
  apaarId: 'An APAAR ID is twelve digits.',
  socialCategory: `A social category is one of ${SOCIAL_CATEGORIES.join(', ')}.`,
  admittedOn: 'Give the admission date as a day that exists: 12-06-2024, 12/06/2024 or 2024-06-12.',
} as const;

/** The longest each free-text detail may be, as the DTO's MaxLength holds it. */
export const DETAIL_MAX: Partial<Record<DetailKey, number>> = {
  addressLine: 300,
  city: 80,
  state: 80,
  emergencyContactName: 120,
  bloodGroup: 40,
  allergies: 500,
  pen: 20,
  rollNumber: 20,
  religion: 60,
  motherTongue: 60,
  nationality: 60,
  previousSchool: 160,
};

/** What a field is called in a sentence about a spreadsheet row. */
const SPOKEN: Record<DetailKey, string> = {
  addressLine: 'The address',
  city: 'The city',
  state: 'The state',
  pinCode: 'The PIN code',
  emergencyContactName: 'The emergency contact',
  emergencyContactPhone: 'The emergency contact phone',
  bloodGroup: 'The blood group',
  allergies: 'The allergies',
  aadhaar: 'The Aadhaar number',
  apaarId: 'The APAAR ID',
  pen: 'The PEN',
  rollNumber: 'The roll number',
  religion: 'The religion',
  socialCategory: 'The social category',
  motherTongue: 'The mother tongue',
  nationality: 'The nationality',
  previousSchool: 'The previous school',
  admittedOn: 'The admission date',
};

/**
 * One detail as a spreadsheet cell gives it: normalised as the DTO normalises
 * it, or the sentence it is refused with.
 *
 * Blank is null. The social category is matched without regard to case,
 * because "obc" in a file is the school's OBC and refusing it would be
 * pedantry. The blood group is not resolved here - that needs the school's
 * own list, which the import reads.
 */
export function readDetail(
  key: DetailKey,
  raw: string | null | undefined,
): { value: string | null } | { problem: string } {
  const text = (raw ?? '').trim();
  if (text === '') return { value: null };
  switch (key) {
    case 'pinCode': {
      const value = digitsOnly(text);
      return /^[1-9][0-9]{5}$/.test(value) ? { value } : { problem: DETAIL_MESSAGES.pinCode };
    }
    case 'emergencyContactPhone': {
      const value = indianPhone(text);
      return /^\+91[0-9]{10}$/.test(value)
        ? { value }
        : { problem: DETAIL_MESSAGES.emergencyContactPhone };
    }
    case 'aadhaar': {
      const value = digitsOnly(text);
      return aadhaarValid(value) ? { value } : { problem: DETAIL_MESSAGES.aadhaar };
    }
    case 'apaarId': {
      const value = digitsOnly(text);
      return /^[0-9]{12}$/.test(value) ? { value } : { problem: DETAIL_MESSAGES.apaarId };
    }
    case 'admittedOn': {
      const value = readDate(text);
      return value ? { value } : { problem: `${DETAIL_MESSAGES.admittedOn} This row has "${text}".` };
    }
    case 'socialCategory': {
      const value = SOCIAL_CATEGORIES.find((c) => c.toLocaleLowerCase() === text.toLocaleLowerCase());
      return value
        ? { value }
        : { problem: `${DETAIL_MESSAGES.socialCategory} This row has "${text}".` };
    }
    default: {
      const max = DETAIL_MAX[key] ?? 300;
      return text.length > max
        ? { problem: `${SPOKEN[key]} is longer than ${max} characters.` }
        : { value: text };
    }
  }
}

/** A blood group as a school writes it - "O+", "o +ve", "AB−" - for matching against its list. */
export function bloodKey(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[−–—]/g, '-')
    .replace(/\s+/g, '')
    .replace(/(positive|pos|\+ve)$/, '+')
    .replace(/(negative|neg|-ve)$/, '-');
}
