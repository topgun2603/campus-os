import { createHash, randomInt } from 'node:crypto';

/**
 * Crockford's base32 alphabet: no I, L, O or U, so a code read aloud over the
 * phone or copied from a printed slip has nothing to confuse.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Ten characters, fifty bits. */
export const LINK_CODE_LENGTH = 10;

/** How long a code lives unless the school says otherwise, and the most it may say. */
export const LINK_CODE_DEFAULT_HOURS = 72;
export const LINK_CODE_MAX_HOURS = 168;

/**
 * Wrong codes a family may enter before being made to wait, and the window.
 *
 * Fifty bits are not guessable at five tries a quarter hour; the limit is
 * there so that trying is visibly pointless and visibly recorded.
 */
export const LINK_MAX_FAILURES = 5;
export const LINK_FAILURE_WINDOW_MINUTES = 15;

/** A new code, as the school hands it out: "7K2QF-9XM4A". */
export function generateLinkCode(): string {
  let raw = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i += 1) raw += ALPHABET[randomInt(0, ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/**
 * The code as it is hashed: upper case, separators gone, and the letters
 * people type for digits mapped back to them. Null when what is left cannot
 * be a code at all, so it is refused without a lookup.
 */
export function normaliseLinkCode(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (cleaned.length !== LINK_CODE_LENGTH) return null;
  for (const ch of cleaned) if (!ALPHABET.includes(ch)) return null;
  return cleaned;
}

/**
 * SHA-256, not scrypt. The lookup has to be by hash, and a code is fifty
 * random bits that live for days and work once: a slow hash would add nothing
 * the expiry and the single use do not already.
 */
export function hashLinkCode(normalised: string): string {
  return createHash('sha256').update(normalised).digest('hex');
}
