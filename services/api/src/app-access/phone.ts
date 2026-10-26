/**
 * Indian mobile numbers arrive written a dozen ways.
 *
 * "98765 43210", "098765 43210", "+91 98765-43210" and "919876543210" are
 * one number, and app_user stores exactly one form of it - E.164, the shape
 * its CHECK constraint and every phone column in this schema insist on. The
 * same rule the public enquiry form applies (apps/sites/src/enquiry.ts), so a
 * number a parent typed there and the number an office types here find the
 * same login.
 *
 * Normalised rather than refused: an office typing a roster in should not be
 * made to reformat every number to satisfy a regular expression. Null when it
 * cannot be made into a number at all.
 */
export function toE164(raw: string | null | undefined, defaultCountry = '91'): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (plus) return check(digits);
  // A ten-digit Indian mobile, with or without the trunk zero.
  if (digits.length === 10) return check(`${defaultCountry}${digits}`);
  if (digits.length === 11 && digits.startsWith('0')) {
    return check(`${defaultCountry}${digits.slice(1)}`);
  }
  // Already carries a country code, written without the plus.
  return check(digits);
}

function check(digits: string): string | null {
  const e164 = `+${digits}`;
  return /^\+[1-9][0-9]{7,14}$/.test(e164) ? e164 : null;
}
