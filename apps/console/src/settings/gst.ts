/**
 * A GSTIN, checked the way the API checks it.
 *
 * A copy of `services/api/src/tax/gstin.ts`, deliberately: the console tells a
 * person which mistake they made as they type, before a request, and the API
 * (and the database under it) still refuses anything that gets past. A test
 * holds the two to the same cases. Change one and the other has to follow.
 *
 * The state list is the API's, ADR-0012: 25 and 28 are absent because no GSTIN
 * is issued under them any more, 96 and 99 because neither is a place a school
 * or its buyers are.
 */
export const GST_STATES: Readonly<Record<string, string>> = Object.freeze({
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
});

export function gstStateName(code: string | null | undefined): string | null {
  return code ? (GST_STATES[code] ?? null) : null;
}

const BASE36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The check character the first fourteen characters call for (the standard base-36 GSTIN checksum). */
export function gstinCheckCharacter(gstin: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = BASE36.indexOf(gstin.charAt(i));
    if (value < 0) throw new RangeError(`Not a GSTIN character: ${gstin.charAt(i) || '(missing)'}`);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return BASE36.charAt((36 - (sum % 36)) % 36);
}

/** What a person typed, as a GSTIN is written: upper case, no spaces. */
export function normaliseGstin(typed: string): string {
  return typed.replace(/\s/g, '').toUpperCase();
}

/** Why a GSTIN is not one, as data - the screen words it in the reader's language. */
export type GstinProblem =
  | { kind: 'length'; length: number }
  | { kind: 'shape' }
  | { kind: 'state'; code: string }
  | { kind: 'check' };

/**
 * The first reason this is not a GSTIN a school could hold, or null.
 *
 * The same four checks in the same order as the API, and like it, never says
 * what the check character should have been: the mistyped character is usually
 * another one, and "fixing" the last would record a valid-looking GSTIN that
 * belongs to somebody else. Expects it normalised.
 */
export function gstinProblem(gstin: string): GstinProblem | null {
  if (gstin.length !== 15) return { kind: 'length', length: gstin.length };
  if (!SHAPE.test(gstin)) return { kind: 'shape' };
  if (!gstStateName(gstin.slice(0, 2))) return { kind: 'state', code: gstin.slice(0, 2) };
  if (gstinCheckCharacter(gstin) !== gstin.charAt(14)) return { kind: 'check' };
  return null;
}

/** States by name, for a picker. */
export const GST_STATE_OPTIONS: readonly { code: string; name: string }[] = Object.entries(GST_STATES)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));
