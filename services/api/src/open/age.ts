/**
 * Who may sign up themselves, from a year of birth alone (ADR-0020, owner D42).
 *
 * A year cannot say whether this year's birthday has passed, so every
 * borderline goes the child's way:
 *
 *   born this many years ago   could be     treated as
 *   13 or fewer                12 or less    under 13: refused, a parent adds them
 *   14 to 18                   13 to 18      under 18: a parent must consent
 *   19 or more                 18 or more    an adult
 *
 * So a learner who turns 13 later this year waits until next January, and one
 * who turned 18 earlier this year still asks a parent. Both cost a little
 * friction; the other way round would cost a child's data processed without
 * consent.
 *
 * The year is India's, since the learners and the law are.
 */
export type AgeBracket = 'under_13' | 'minor' | 'adult' | 'invalid';

export function currentYearInIndia(now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(now),
  );
}

export function ageBracket(yearOfBirth: number, now: Date = new Date()): AgeBracket {
  const thisYear = currentYearInIndia(now);
  if (!Number.isInteger(yearOfBirth) || yearOfBirth > thisYear || yearOfBirth < thisYear - 120) {
    return 'invalid';
  }
  const span = thisYear - yearOfBirth;
  if (span <= 13) return 'under_13';
  if (span <= 18) return 'minor';
  return 'adult';
}

/** '+919876543210' -> '+91******3210'. Enough to recognise, not enough to dial. */
export function maskPhone(phone: string): string {
  if (phone.length <= 7) return '*'.repeat(phone.length);
  return `${phone.slice(0, 3)}${'*'.repeat(phone.length - 7)}${phone.slice(-4)}`;
}
