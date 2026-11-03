/**
 * A phone number as a person types it, made into the E.164 the API takes.
 *
 * The form shows a fixed +91 and asks for the ten digits; people still paste
 * "+91 98765 43210", "098765 43210" or "9876543210", and all of those are the
 * same number. Anything that is not an Indian mobile after that clean-up is
 * refused here, with a message, before a code is asked for.
 */

/** Ten digits starting 6-9: the shape of every Indian mobile number. */
const MOBILE = /^[6-9][0-9]{9}$/;

export function toE164(input: string): string | null {
  let digits = input.replace(/[^0-9+]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('+')) return null;
  else if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return MOBILE.test(digits) ? `+91${digits}` : null;
}

/** "+919876543210" as "+91 98765 43210", for the "we sent a code to" line. */
export function displayPhone(e164: string): string {
  const local = e164.startsWith('+91') ? e164.slice(3) : e164;
  return local.length === 10 ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : e164;
}

/** Only digits, at most ten: what the phone field keeps as someone types. */
export function phoneDigits(input: string): string {
  const clean = input.replace(/[^0-9]/g, '');
  // A pasted +91 or leading 0 is dropped rather than eating the last digits.
  const local = clean.length > 10 && clean.startsWith('91') ? clean.slice(2) : clean.length > 10 && clean.startsWith('0') ? clean.slice(1) : clean;
  return local.slice(0, 10);
}

/** A six digit code, from whatever was typed or pasted. */
export function codeDigits(input: string): string {
  return input.replace(/[^0-9]/g, '').slice(0, 6);
}
