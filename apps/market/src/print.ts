/**
 * What a print job costs at a xerox shop (S4-PUB-32). Pure, on whole paise, so
 * the print page, the basket and the server that places the order agree.
 *
 * A shop's rates are what it charges at the counter, GST included, so what a
 * buyer is shown is what they pay. The GST inside is carved out on the line
 * (SAC 998912, 18%) by the basket's own arithmetic.
 */

export const PRINT_GST_BP = 1800;
export const PRINT_SAC = '998912';

export const COLOURS = ['bw', 'colour'] as const;
export const SIDES = ['single', 'double'] as const;
export const PAPERS = ['a4', 'legal', 'a3'] as const;
export const BINDINGS = ['none', 'staple', 'spiral', 'soft'] as const;

export type PrintColour = (typeof COLOURS)[number];
export type PrintSides = (typeof SIDES)[number];
export type PrintPaper = (typeof PAPERS)[number];
export type PrintBinding = (typeof BINDINGS)[number];

export const MAX_PAGES = 2000;
export const MAX_COPIES = 500;

export interface PrintOptions {
  pages: number;
  colour: PrintColour;
  sides: PrintSides;
  paper: PrintPaper;
  binding: PrintBinding;
}

/** Per printed side, on A4. A shop sets its own. */
export interface PrintRates {
  bwPaise: number;
  colourPaise: number;
  /** Per printed side when both sides are used: usually a little less. */
  bwDoublePaise: number;
  colourDoublePaise: number;
  legalExtraPct: number;
  a3ExtraPct: number;
  staplePaise: number;
  spiralPaise: number;
  softPaise: number;
  /** "Ready in 30 minutes". */
  readyMinutes: number;
}

export const COLOUR_LABEL: Record<PrintColour, string> = { bw: 'Black & white', colour: 'Colour' };
export const SIDES_LABEL: Record<PrintSides, string> = { single: 'One side', double: 'Both sides' };
export const PAPER_LABEL: Record<PrintPaper, string> = { a4: 'A4', legal: 'Legal', a3: 'A3' };
export const BINDING_LABEL: Record<PrintBinding, string> = { none: 'No binding', staple: 'Staple', spiral: 'Spiral', soft: 'Soft cover' };

export interface PrintQuote {
  sheets: number;
  sidePaise: number;
  bindingPaise: number;
  /** One copy: every page plus its binding. */
  perCopyPaise: number;
}

const whole = (n: unknown, max: number): boolean => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;

export const validPrintOptions = (o: Partial<PrintOptions> | null | undefined): o is PrintOptions =>
  !!o &&
  whole(o.pages, MAX_PAGES) &&
  (COLOURS as readonly unknown[]).includes(o.colour) &&
  (SIDES as readonly unknown[]).includes(o.sides) &&
  (PAPERS as readonly unknown[]).includes(o.paper) &&
  (BINDINGS as readonly unknown[]).includes(o.binding);

export function printQuote(o: PrintOptions, r: PrintRates): PrintQuote {
  const base = o.colour === 'bw' ? (o.sides === 'double' ? r.bwDoublePaise : r.bwPaise) : o.sides === 'double' ? r.colourDoublePaise : r.colourPaise;
  const extra = o.paper === 'a3' ? r.a3ExtraPct : o.paper === 'legal' ? r.legalExtraPct : 0;
  // Rounded up to the whole rupee per job rather than per page, as a counter does.
  const sidePaise = Math.ceil((base * (100 + extra)) / 100);
  const bindingPaise = o.binding === 'staple' ? r.staplePaise : o.binding === 'spiral' ? r.spiralPaise : o.binding === 'soft' ? r.softPaise : 0;
  const pagesPaise = Math.ceil((sidePaise * o.pages) / 100) * 100;
  return { sheets: o.sides === 'double' ? Math.ceil(o.pages / 2) : o.pages, sidePaise, bindingPaise, perCopyPaise: pagesPaise + bindingPaise };
}

/** "24 pages · Black & white · Both sides · A4 · Spiral". */
export function printLabel(o: PrintOptions): string {
  const parts = [`${o.pages} ${o.pages === 1 ? 'page' : 'pages'}`, COLOUR_LABEL[o.colour], SIDES_LABEL[o.sides], PAPER_LABEL[o.paper]];
  if (o.binding !== 'none') parts.push(BINDING_LABEL[o.binding]);
  return parts.join(' · ');
}

const FILE_NAME_RE = /[^\p{L}\p{N} ._()-]/gu;

/** A file's name as a line may carry it: no paths, no markup, a sensible length. */
export const safeFileName = (raw: unknown): string =>
  (typeof raw === 'string' ? raw : '')
    .split(/[\\/]/)
    .pop()!
    .replace(FILE_NAME_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

/**
 * Pages in a PDF, read in the browser without sending it anywhere. A PDF's
 * page objects can be compressed out of sight, so zero means "ask the buyer",
 * never "no pages".
 */
export function countPdfPages(latin1: string): number {
  const hits = latin1.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  return hits ? Math.min(hits.length, MAX_PAGES) : 0;
}

export const ALLOWED_PRINT_FILE = /\.(pdf|docx?|pptx?|xlsx?|jpe?g|png)$/i;
export const MAX_PRINT_BYTES = 50 * 1024 * 1024;
