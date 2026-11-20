/**
 * The number typed on the sign-in screen, as the API takes it (S4-WEB-132).
 *
 * The API takes E.164 and nothing else (`+919876543210`). People in India
 * type a mobile the way it is printed on a slip: `75388 91944`, `075388-91944`,
 * `+91 75388 91944`. Before this the screen sent the field as typed, the API
 * refused it with a 400, and the screen said "code sent" - so the owner waited
 * for a code that was never made (2026-11-20).
 *
 * Spaces, dashes, dots and brackets go. Ten digits starting 6-9 is an Indian
 * mobile and gains +91; so does one with a leading 0, or with 91 in front and
 * no plus. Anything with a plus is kept as written when it is E.164. Anything
 * else is not a number we can send a code to, and is null.
 */
const E164 = /^\+[1-9][0-9]{7,14}$/;
const INDIAN_MOBILE = /^[6-9][0-9]{9}$/;

export function phoneForSignIn(typed: string): string | null {
  let s = typed.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (s.startsWith('+')) return E164.test(s) ? s : null;
  if (!/^[0-9]+$/.test(s)) return null;
  if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
  if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  return INDIAN_MOBILE.test(s) ? `+91${s}` : null;
}
