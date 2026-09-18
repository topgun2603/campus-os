/**
 * Filling in an approved template, and refusing to do anything else.
 *
 * What is sent must match what the DLT operator approved, character for
 * character, with only the placeholders replaced. So this substitutes
 * and nothing more - it does not trim, pad, reword, truncate or
 * normalise whitespace. Every one of those is a helpful-looking change
 * that makes the message no longer the approved one, and the operator's
 * comparison is a string comparison.
 *
 * DLT's placeholders are positional and all spelled the same: `{#var#}`.
 * The names on the template are ours, for a screen to label the inputs
 * and for this to say which one is missing.
 */
export const PLACEHOLDER = '{#var#}';

export class TemplateMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TemplateMismatchError';
  }
}

/** How many values the body expects. */
export function placeholderCount(body: string): number {
  return body.split(PLACEHOLDER).length - 1;
}

/**
 * The approved text with the values in it, in order.
 *
 * Throws rather than filling a gap with an empty string. A message that
 * reads "fees of Rs  are due" has gone to a parent and cannot be
 * unsent, and the caller passing the wrong number of values is a bug
 * worth stopping at.
 */
export function render(
  body: string,
  variables: readonly string[],
  values: Readonly<Record<string, string>>,
): string {
  const expected = placeholderCount(body);

  if (variables.length !== expected) {
    // The database enforces this too. Checked again because a row can
    // be older than the constraint that would now refuse it.
    throw new TemplateMismatchError(
      `This template has ${expected} placeholders and ${variables.length} names for them.`,
    );
  }

  const missing = variables.filter((name) => {
    const value = values[name];
    return value === undefined || value === null || value === '';
  });
  if (missing.length) {
    throw new TemplateMismatchError(`No value given for ${missing.join(', ')}.`);
  }

  /*
   * One pass, left to right, rather than a replace per variable.
   *
   * A loop of `replace(PLACEHOLDER, value)` would re-scan the string it
   * has already written, so a value that itself contained `{#var#}` -
   * a child's name pasted from somewhere odd - would consume the next
   * variable's slot and shift every value after it by one.
   */
  const parts = body.split(PLACEHOLDER);
  let out = parts[0] ?? '';
  for (let i = 1; i < parts.length; i += 1) {
    const name = variables[i - 1];
    out += (name === undefined ? '' : (values[name] ?? '')) + (parts[i] ?? '');
  }
  return out;
}

/**
 * Roughly how many segments this message will be billed as.
 *
 * Not enforcement - the provider bills what it bills - but a school
 * setting up a template should be told that its wording costs three
 * messages rather than one, at the moment it can still shorten it.
 *
 * GSM-7 fits 160 characters in one segment and 153 per segment when
 * concatenated. Anything outside that alphabet - a rupee sign, Devanagari,
 * a curly quote pasted from a word processor - forces UCS-2, where the
 * numbers are 70 and 67. The rupee sign is the one that catches people:
 * a fee reminder that used "Rs" for years becomes three segments the day
 * somebody types ₹.
 */
const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà' +
  // Characters that cost two septets each.
  '^{}\\[~]|€';

export function isGsm7(text: string): boolean {
  return [...text].every((character) => GSM7.includes(character));
}

export function segments(text: string): number {
  if (text.length === 0) return 0;
  const seven = isGsm7(text);
  const single = seven ? 160 : 70;
  const perPart = seven ? 153 : 67;
  return text.length <= single ? 1 : Math.ceil(text.length / perPart);
}
