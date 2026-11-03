/**
 * "Delivered by Thursday": an estimate from the seller's PIN code to the
 * buyer's. India Post's first digit is the postal region and the first two
 * the circle, so distance is read from how much of the PIN the two share.
 * An estimate, labelled as one: the seller confirms a date when they accept.
 */

export const PIN_RE = /^[1-9][0-9]{5}$/;

export type DeliveryEstimate =
  | { kind: 'ok'; minDays: number; maxDays: number; from: string; to: string; zone: 'local' | 'regional' | 'national' }
  | { kind: 'invalid' };

const DAY = 86_400_000;

/** Adds working days, skipping Sundays (couriers in India deliver on Saturdays). */
export function addWorkingDays(start: number, days: number): number {
  let t = start;
  let left = days;
  while (left > 0) {
    t += DAY;
    if (new Date(t).getUTCDay() !== 0) left -= 1;
  }
  return t;
}

export function estimateDelivery(fromPin: string, toPin: string, dispatchDays: number, now: number): DeliveryEstimate {
  if (!PIN_RE.test(toPin) || !PIN_RE.test(fromPin)) return { kind: 'invalid' };
  const zone = fromPin.slice(0, 3) === toPin.slice(0, 3) ? 'local' : fromPin[0] === toPin[0] ? 'regional' : 'national';
  const transit = zone === 'local' ? [1, 2] : zone === 'regional' ? [2, 4] : [4, 7];
  const minDays = dispatchDays + transit[0]!;
  const maxDays = dispatchDays + transit[1]!;
  return {
    kind: 'ok',
    minDays,
    maxDays,
    from: new Date(addWorkingDays(now, minDays)).toISOString(),
    to: new Date(addWorkingDays(now, maxDays)).toISOString(),
    zone,
  };
}

const DATE = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "Thu 12 Nov – Sat 14 Nov". */
export function estimateText(e: DeliveryEstimate): string {
  if (e.kind !== 'ok') return 'Enter a six-digit PIN code';
  const a = DATE.format(new Date(e.from));
  const b = DATE.format(new Date(e.to));
  return a === b ? a : `${a} – ${b}`;
}
