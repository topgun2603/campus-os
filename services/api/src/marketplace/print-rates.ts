import { IMAGE_SIZES, type PrintRates } from './print-job';

/**
 * A shop's rate card, checked (S4-MKT-08). print-job.ts is the storefront's own
 * apps/market/src/print.ts, word for word, and a test holds them together, so the price a
 * buyer is shown and the price they are charged come from one set of rules.
 */
const paise = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 10_000_00;
const positive = (n: unknown): boolean => paise(n) && (n as number) > 0;
const pct = (n: unknown, max: number): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

/** The first thing wrong with a rate card, in words for its owner, or null. */
export function ratesProblem(r: Partial<PrintRates> | null | undefined): string | null {
  if (!r || typeof r !== 'object') return 'Enter your rates.';
  if (!positive(r.bwPaise) || !positive(r.bwDoublePaise)) return 'Enter what a black and white page costs, on one side and on both.';
  if (r.noColour !== true && (!positive(r.colourPaise) || !positive(r.colourDoublePaise))) return 'Enter what a colour page costs, or say you do not print colour.';
  if (!pct(r.legalExtraPct, 500) || !pct(r.a3ExtraPct, 500)) return 'What Legal and A3 add has to be from 0% to 500%.';
  if (!paise(r.staplePaise) || !paise(r.spiralPaise) || !paise(r.softPaise)) return 'Enter what each kind of binding costs.';
  if (!Number.isInteger(r.readyMinutes) || (r.readyMinutes as number) < 5 || (r.readyMinutes as number) > 10080) return 'Say how soon a job is ready.';
  if (r.imagePaise !== undefined) {
    if (typeof r.imagePaise !== 'object' || r.imagePaise === null || !IMAGE_SIZES.every((s) => positive((r.imagePaise as Record<string, unknown>)[s]))) return 'Enter what a picture costs at every size.';
    if (!pct(r.imageBwPct ?? 100, 100)) return 'A black and white picture is from 0% to 100% of the colour price.';
    if (r.glossyExtraPct !== null && r.glossyExtraPct !== undefined && !pct(r.glossyExtraPct, 500)) return 'What photo paper adds has to be from 0% to 500%.';
  }
  return null;
}

/** Only the card's own keys, so nothing else a form held is kept. */
export function cleanRates(r: PrintRates): PrintRates {
  return {
    bwPaise: r.bwPaise,
    bwDoublePaise: r.bwDoublePaise,
    colourPaise: r.colourPaise ?? 0,
    colourDoublePaise: r.colourDoublePaise ?? 0,
    legalExtraPct: r.legalExtraPct,
    a3ExtraPct: r.a3ExtraPct,
    staplePaise: r.staplePaise,
    spiralPaise: r.spiralPaise,
    softPaise: r.softPaise,
    readyMinutes: r.readyMinutes,
    noColour: r.noColour === true,
    ...(r.imagePaise ? { imagePaise: r.imagePaise, imageBwPct: r.imageBwPct ?? 100, glossyExtraPct: r.glossyExtraPct ?? null } : {}),
  };
}

/**
 * A price a shop states with GST in it, as a line the database's arithmetic accepts:
 * the taxable value whose GST brings it back to that price, or as near as whole paise allow.
 */
export function inclusiveLine(totalPaise: number, gstRateBp: number): { taxable: number; gst: number } {
  const gstOf = (t: number) => Math.floor((t * gstRateBp + 5000) / 10000);
  const start = Math.round((totalPaise * 10000) / (10000 + gstRateBp));
  for (const t of [start, start - 1, start + 1]) {
    if (t + gstOf(t) === totalPaise) return { taxable: t, gst: gstOf(t) };
  }
  return { taxable: start, gst: gstOf(start) };
}
