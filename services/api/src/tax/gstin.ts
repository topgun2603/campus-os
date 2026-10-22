import type { PoolClient } from 'pg';

/**
 * GST state codes and their names, as a tax invoice prints them.
 *
 * The same list as `gst_state_name()` in 0054, which is the floor: this copy
 * exists so that a request is refused with a sentence before it reaches a
 * CHECK, and a test holds the two to each other. 25 and 28 are absent because
 * no GSTIN is issued under them any more (they were merged into 26 and 37);
 * 96 and 99 because neither is a place a school or its buyers are. ADR-0012.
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

export const GST_STATE_CODES = Object.freeze(Object.keys(GST_STATES));

export function gstStateName(code: string | null | undefined): string | null {
  return code ? (GST_STATES[code] ?? null) : null;
}

const BASE36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * The check character a GSTIN's first fourteen characters call for.
 *
 * The standard GSTIN checksum: over base 36, each character's value is
 * multiplied by 1 and 2 alternately, starting with 1; each product's base-36
 * quotient and remainder are summed; the check character brings the sum to a
 * multiple of 36. `gstin_check_character()` in 0054 is the same arithmetic.
 */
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

/**
 * Why this is not a GSTIN a school could hold, in a sentence - or null when
 * it is one. Expects it normalised.
 *
 * Each failure gets its own sentence because each is a different mistake: a
 * character short, a PAN typed into the wrong box, a state that does not
 * exist, one character mistyped. The last is what the check character is for,
 * and the message does not say what it should have been - the mistyped
 * character is usually somewhere else, and "fixing" the last one to match
 * would record a valid-looking GSTIN that belongs to somebody else.
 */
export function gstinProblem(gstin: string): string | null {
  if (gstin.length !== 15) {
    return `A GSTIN is 15 characters; that is ${gstin.length}.`;
  }
  if (!SHAPE.test(gstin)) {
    return (
      'That is not shaped like a GSTIN: two digits for the state, the ten-character PAN, ' +
      'the entity number, Z, and a check character.'
    );
  }
  if (!gstStateName(gstin.slice(0, 2))) {
    return `${gstin.slice(0, 2)} is not a GST state code.`;
  }
  if (gstinCheckCharacter(gstin) !== gstin.charAt(14)) {
    return (
      'That GSTIN’s check character does not match the rest of it, so one of its characters ' +
      'is probably mistyped. Copy it again from the registration certificate.'
    );
  }
  return null;
}

/** Who supplies from a campus, in GST's terms. */
export interface CampusGst {
  /** The campus's own GSTIN, or the school's if the campus is in its state. */
  gstin: string | null;
  /** The campus's state, or the school's. */
  stateCode: string | null;
}

/**
 * A campus's GSTIN and state, from `app_campus_gst()` in 0054.
 *
 * Asked of the database rather than worked out here, so that the API and the
 * trigger that stamps an invoice at issue cannot disagree about which
 * registration covers a campus.
 */
export async function campusGst(client: PoolClient, branchId: string): Promise<CampusGst> {
  const { rows } = await client.query<{ gstin: string | null; state_code: string | null }>(
    'SELECT gstin, state_code FROM app_campus_gst($1)',
    [branchId],
  );
  return { gstin: rows[0]?.gstin ?? null, stateCode: rows[0]?.state_code ?? null };
}

/**
 * Whether a sale crosses a state border: IGST rather than CGST and SGST.
 *
 * Null when there is no supplier GSTIN, because a supplier who is not
 * registered charges neither.
 */
export function isInterState(supplierGstin: string | null, placeOfSupply: string | null): boolean | null {
  if (!supplierGstin || !placeOfSupply) return null;
  return supplierGstin.slice(0, 2) !== placeOfSupply;
}
