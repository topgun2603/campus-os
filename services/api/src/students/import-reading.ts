/**
 * How a student import reads a class name and a date of birth (S4-API-88).
 *
 * Owner, 2026-11-13: a file with Class "9" and dates like 12-06-2014 imported
 * nobody - the school's class is "Grade 9", and only 2014-06-12 was accepted.
 * Both are how an Indian school office writes them, so both are read.
 */

const ROMAN: Record<string, number> = {
  i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12,
};

/**
 * The number a class name stands for, or null when it names none.
 *
 * "9", "Grade 9", "Class IX", "Std. 9", "9th" and "IX" are all 9. "LKG",
 * "Nursery" and "Grade 9 Science" are null: a name with anything else in it
 * is matched by its whole name only, never guessed at.
 */
export function classNumber(name: string | null | undefined): number | null {
  const rest = (name ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/^(grade|class|standard|std\.?|year)\s*/, '')
    .replace(/(st|nd|rd|th)$/, '')
    .trim();
  if (/^\d{1,2}$/.test(rest)) return Number(rest);
  return ROMAN[rest] ?? null;
}

/**
 * A date of birth as ISO, or null when it cannot be read.
 *
 * 2014-06-12 as written; otherwise day first, as India writes it: 12-06-2014,
 * 12/06/2014, 12.06.2014 and 1-6-2014 are all 12 or 1 June. A month-first file
 * from a US-locale export reads wrong rather than failing, which is why the
 * import's check step shows every row with the date it read before anything
 * is saved. A day that does not exist (31-02-2014) is null, never rolled over.
 */
export function readDate(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const indian = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (indian) {
    [day, month, year] = [Number(indian[1]), Number(indian[2]), Number(indian[3])];
  } else {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
