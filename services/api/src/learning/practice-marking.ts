/**
 * How a bank question becomes a practice question, and how it is marked.
 *
 * 0033 keeps a multiple choice question's options as opaque jsonb - "four
 * options, five, one with an image reference" - and its answer key as text.
 * Nothing until now had to turn that into something a phone can draw and a
 * server can mark, so the rule lives here, in one place, and every route that
 * serves or marks practice goes through it:
 *
 *   An option is a string, or an object whose `text` (or `label`, or `value`)
 *   is a string. Anything else - an image with no words, a number - is not
 *   something a pupil can be shown as a choice, and the question is not
 *   practisable.
 *
 *   The answer key names one option: by its text (ignoring case and the space
 *   around it), by an object option's `key` or `id`, or by a letter - "B",
 *   "(b)", "b." - counting from A. Text first, so an option that is itself
 *   the letter "B" is matched as text. A key that names no option, or more
 *   than one, is not something the server can mark honestly, and the question
 *   is not practisable.
 *
 * A question that is not practisable is refused when a set is written and
 * skipped when one is served. It is never marked on a guess.
 */

export interface PractisableQuestion {
  /** The choices, as the pupil reads them, in the bank's order. */
  readonly options: string[];
  /** Which of them is right, 0-based. */
  readonly answer: number;
}

const textOf = (option: unknown): string | null => {
  if (typeof option === 'string') return option.trim() ? option : null;
  if (option && typeof option === 'object') {
    const record = option as Record<string, unknown>;
    for (const field of ['text', 'label', 'value']) {
      const value = record[field];
      if (typeof value === 'string' && value.trim()) return value;
    }
  }
  return null;
};

const keyOf = (option: unknown): string | null => {
  if (!option || typeof option !== 'object') return null;
  const record = option as Record<string, unknown>;
  for (const field of ['key', 'id']) {
    const value = record[field];
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  return null;
};

const fold = (value: string): string => value.trim().toLocaleLowerCase('en');

/** The practice form of a bank question, or null when it cannot be one. */
export function practisable(
  questionType: string,
  options: unknown,
  answerKey: string,
): PractisableQuestion | null {
  if (questionType !== 'mcq' || !Array.isArray(options) || options.length < 2) return null;

  const texts = options.map(textOf);
  if (texts.some((t) => t === null)) return null;
  const shown = texts as string[];

  const wanted = fold(answerKey);
  if (!wanted) return null;

  const byText = shown.flatMap((t, i) => (fold(t) === wanted ? [i] : []));
  if (byText.length === 1) return { options: shown, answer: byText[0]! };
  if (byText.length > 1) return null;

  const byKey = options.flatMap((o, i) => {
    const key = keyOf(o);
    return key !== null && fold(key) === wanted ? [i] : [];
  });
  if (byKey.length === 1) return { options: shown, answer: byKey[0]! };
  if (byKey.length > 1) return null;

  const letter = /^\(?([a-z])\)?\.?$/.exec(wanted);
  if (letter) {
    const index = letter[1]!.charCodeAt(0) - 'a'.charCodeAt(0);
    if (index < shown.length) return { options: shown, answer: index };
  }

  return null;
}
