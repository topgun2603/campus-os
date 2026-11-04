/**
 * A rate card as its form holds it (S4-PUB-36): rupees and percentages as typed, turned
 * into the paise the API keeps. The API checks the same limits and has the last word; this
 * is here so the owner is told which box is wrong, in place, on a phone.
 */
import { IMAGE_SIZES, type ImageSize, type PrintRates } from './print-job.ts';

export interface RateForm {
  bw: string;
  bwDouble: string;
  noColour: boolean;
  colour: string;
  colourDouble: string;
  legalPct: string;
  a3Pct: string;
  staple: string;
  spiral: string;
  soft: string;
  readyMinutes: number;
  photos: boolean;
  image: Record<ImageSize, string>;
  imageBwPct: string;
  glossy: boolean;
  glossyPct: string;
}

export type RateField = Exclude<keyof RateForm, 'image' | 'noColour' | 'photos' | 'glossy'> | `image.${ImageSize}`;

const MAX_PAISE = 10_000_00;
const inRupees = (p: number | undefined): string => (p === undefined ? '' : String(p / 100));

/** Rupees as typed, to paise; null when it is not an amount of money. */
export function paiseOf(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const paise = Math.round(Number(t) * 100);
  return paise <= MAX_PAISE ? paise : null;
}

const pctOf = (text: string, max: number): number | null => {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  return Number(t) <= max ? Number(t) : null;
};

export function formOf(r: PrintRates | null, readyMinutes: number): RateForm {
  const image = Object.fromEntries(IMAGE_SIZES.map((s) => [s, inRupees(r?.imagePaise?.[s])])) as Record<ImageSize, string>;
  return {
    bw: inRupees(r?.bwPaise),
    bwDouble: inRupees(r?.bwDoublePaise),
    noColour: r?.noColour === true,
    colour: r?.noColour ? '' : inRupees(r?.colourPaise),
    colourDouble: r?.noColour ? '' : inRupees(r?.colourDoublePaise),
    legalPct: r ? String(r.legalExtraPct) : '',
    a3Pct: r ? String(r.a3ExtraPct) : '',
    staple: inRupees(r?.staplePaise),
    spiral: inRupees(r?.spiralPaise),
    soft: inRupees(r?.softPaise),
    readyMinutes: r?.readyMinutes ?? readyMinutes,
    photos: Boolean(r?.imagePaise),
    image,
    imageBwPct: r?.imageBwPct === undefined ? '100' : String(r.imageBwPct),
    glossy: r?.glossyExtraPct !== null && r?.glossyExtraPct !== undefined,
    glossyPct: r?.glossyExtraPct === null || r?.glossyExtraPct === undefined ? '' : String(r.glossyExtraPct),
  };
}

export type RateCheck = { ok: true; rates: PrintRates } | { ok: false; problems: Partial<Record<RateField, string>> };

/** Every box that is wrong, or the card to send. */
export function checkRates(f: RateForm): RateCheck {
  const problems: Partial<Record<RateField, string>> = {};
  const price = (field: RateField, text: string, zeroOk = false): number => {
    const p = paiseOf(text);
    if (p === null || (p === 0 && !zeroOk)) {
      problems[field] = zeroOk ? 'Enter an amount in rupees, or 0 if it is free.' : 'Enter an amount in rupees, more than 0.';
      return 0;
    }
    return p;
  };
  const pct = (field: RateField, text: string, max: number): number => {
    const p = pctOf(text, max);
    if (p === null) {
      problems[field] = `Enter a whole number from 0 to ${max}.`;
      return 0;
    }
    return p;
  };
  const bwPaise = price('bw', f.bw);
  const bwDoublePaise = price('bwDouble', f.bwDouble);
  const colourPaise = f.noColour ? 0 : price('colour', f.colour);
  const colourDoublePaise = f.noColour ? 0 : price('colourDouble', f.colourDouble);
  const legalExtraPct = pct('legalPct', f.legalPct, 500);
  const a3ExtraPct = pct('a3Pct', f.a3Pct, 500);
  const staplePaise = price('staple', f.staple, true);
  const spiralPaise = price('spiral', f.spiral, true);
  const softPaise = price('soft', f.soft, true);
  const photos: Pick<PrintRates, 'imagePaise' | 'imageBwPct' | 'glossyExtraPct'> = {};
  if (f.photos) {
    photos.imagePaise = Object.fromEntries(IMAGE_SIZES.map((s) => [s, price(`image.${s}`, f.image[s])])) as Record<ImageSize, number>;
    photos.imageBwPct = pct('imageBwPct', f.imageBwPct, 100);
    photos.glossyExtraPct = f.glossy ? pct('glossyPct', f.glossyPct, 500) : null;
  }
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return {
    ok: true,
    rates: { bwPaise, bwDoublePaise, colourPaise, colourDoublePaise, noColour: f.noColour, legalExtraPct, a3ExtraPct, staplePaise, spiralPaise, softPaise, readyMinutes: f.readyMinutes, ...photos },
  };
}
