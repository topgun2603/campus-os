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

/** A document, or the pages of one. */
export interface DocumentJob {
  kind?: 'document' | undefined;
  /** How many pages print: the count of `pageRange`, or the whole document. */
  pages: number;
  /** "1-5, 8" as `formatPageRange` writes it. Absent: every page. */
  pageRange?: string | null | undefined;
  /** Pages in the file where they could be read. Absent for a Word file, which the shop counts. */
  totalPages?: number | null | undefined;
  colour: PrintColour;
  sides: PrintSides;
  paper: PrintPaper;
  binding: PrintBinding;
}

export const IMAGE_SIZES = ['passport', 'r4x6', 'r5x7', 'a5', 'a4', 'a3'] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
export const IMAGE_FINISHES = ['plain', 'glossy'] as const;
export type ImageFinish = (typeof IMAGE_FINISHES)[number];
export const IMAGE_FITS = ['fit', 'fill'] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];

/** Short side, then long side, in millimetres. */
export const IMAGE_SIZE_MM: Record<ImageSize, readonly [number, number]> = {
  passport: [35, 45],
  r4x6: [102, 152],
  r5x7: [127, 178],
  a5: [148, 210],
  a4: [210, 297],
  a3: [297, 420],
};
export const IMAGE_SIZE_LABEL: Record<ImageSize, string> = { passport: 'Passport', r4x6: '4 × 6 in', r5x7: '5 × 7 in', a5: 'A5', a4: 'A4', a3: 'A3' };
export const IMAGE_FINISH_LABEL: Record<ImageFinish, string> = { plain: 'Plain paper', glossy: 'Glossy photo paper' };
export const IMAGE_FIT_LABEL: Record<ImageFit, string> = { fit: 'Show the whole picture', fill: 'Fill the paper, trim the edges' };

export const MIN_IMAGE_MM = 20;

/** One picture at one size. */
export interface ImageJob {
  kind: 'image';
  /** A size off the list, or null for the buyer's own. */
  size: ImageSize | null;
  widthMm: number;
  heightMm: number;
  colour: PrintColour;
  finish: ImageFinish;
  fit: ImageFit;
}

export type PrintOptions = DocumentJob | ImageJob;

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
  /** A shop with no colour machine. A colour job is refused here, not quietly printed in black. */
  noColour?: boolean | undefined;
  /** A colour print of a picture on plain paper, per size. */
  imagePaise?: Record<ImageSize, number> | undefined;
  /** A black and white picture, as a percentage of the colour price. */
  imageBwPct?: number | undefined;
  /** What glossy paper adds, in percent. Null for a shop that keeps none. */
  glossyExtraPct?: number | null | undefined;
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

export type PageRangeResult = { ok: true; pages: number[] } | { ok: false; reason: string };

/**
 * "1-5, 8, 11-12" into the pages it names, sorted and once each. `total` is the
 * pages in the file where they are known. Nothing past MAX_PAGES is ever
 * expanded, so a range cannot be made to cost anything to read.
 */
export function parsePageRange(text: string, total: number | null = null): PageRangeResult {
  const limit = total ?? MAX_PAGES;
  if (text.length > 400) return { ok: false, reason: 'That list of pages is too long.' };
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return { ok: false, reason: 'Say which pages to print, like 1-5, 8.' };
  const pages = new Set<number>();
  for (const part of parts) {
    const m = /^(\d{1,5})(?:\s*[-\u2013]\s*(\d{1,5}))?$/.exec(part);
    if (!m) return { ok: false, reason: `“${part.slice(0, 20)}” is not a page. Write pages like 1-5, 8.` };
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : Number(m[2]);
    if (from < 1) return { ok: false, reason: 'Pages start at 1.' };
    if (to < from) return { ok: false, reason: `${part} runs backwards. Write the lower page first.` };
    if (to > limit) return { ok: false, reason: total === null ? `A job can have up to ${MAX_PAGES} pages.` : `This file has ${total} ${total === 1 ? 'page' : 'pages'}, so ${to} is past the end.` };
    for (let n = from; n <= to; n += 1) pages.add(n);
  }
  return { ok: true, pages: [...pages].sort((x, y) => x - y) };
}

/** Pages back into the shortest thing a person would write: 1-5, 8. */
export function formatPageRange(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j += 1;
    out.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j + 1;
  }
  return out.join(', ');
}

const has = (list: readonly unknown[], v: unknown): boolean => list.includes(v);

/** A printable size: at least 2 cm, and on a sheet no bigger than A3 whichever way round. */
export const imageMmValid = (w: unknown, h: unknown): boolean => {
  if (!whole(w, 1000) || !whole(h, 1000)) return false;
  const [short, long] = (w as number) < (h as number) ? [w as number, h as number] : [h as number, w as number];
  return short >= MIN_IMAGE_MM && short <= IMAGE_SIZE_MM.a3[0] && long <= IMAGE_SIZE_MM.a3[1];
};

const validImage = (o: Partial<ImageJob>): boolean => {
  if (!has(COLOURS, o.colour) || !has(IMAGE_FINISHES, o.finish) || !has(IMAGE_FITS, o.fit) || !imageMmValid(o.widthMm, o.heightMm)) return false;
  if (o.size === null) return true;
  if (!has(IMAGE_SIZES, o.size)) return false;
  // A named size is that size, either way round: the name is what gets priced.
  const [short, long] = IMAGE_SIZE_MM[o.size as ImageSize];
  return (o.widthMm === short && o.heightMm === long) || (o.widthMm === long && o.heightMm === short);
};

const validDocument = (o: Partial<DocumentJob>): boolean => {
  if (!whole(o.pages, MAX_PAGES) || !has(COLOURS, o.colour) || !has(SIDES, o.sides) || !has(PAPERS, o.paper) || !has(BINDINGS, o.binding)) return false;
  const total = o.totalPages ?? null;
  if (total !== null && !whole(total, MAX_PAGES)) return false;
  if (total !== null && (o.pages as number) > total) return false;
  if (o.pageRange === undefined || o.pageRange === null) return total === null || o.pages === total;
  if (typeof o.pageRange !== 'string') return false;
  // The count is priced, so it has to be the count of the pages named.
  const range = parsePageRange(o.pageRange, total);
  return range.ok && range.pages.length === o.pages;
};

export const validPrintOptions = (o: Partial<DocumentJob> | Partial<ImageJob> | null | undefined): o is PrintOptions => {
  if (!o) return false;
  if (o.kind === 'image') return validImage(o);
  if (o.kind === undefined || o.kind === 'document') return validDocument(o as Partial<DocumentJob>);
  return false;
};

export function printQuote(o: DocumentJob, r: PrintRates): PrintQuote {
  const base = o.colour === 'bw' ? (o.sides === 'double' ? r.bwDoublePaise : r.bwPaise) : o.sides === 'double' ? r.colourDoublePaise : r.colourPaise;
  const extra = o.paper === 'a3' ? r.a3ExtraPct : o.paper === 'legal' ? r.legalExtraPct : 0;
  // Rounded up to the whole rupee per job rather than per page, as a counter does.
  const sidePaise = Math.ceil((base * (100 + extra)) / 100);
  const bindingPaise = o.binding === 'staple' ? r.staplePaise : o.binding === 'spiral' ? r.spiralPaise : o.binding === 'soft' ? r.softPaise : 0;
  const pagesPaise = Math.ceil((sidePaise * o.pages) / 100) * 100;
  return { sheets: o.sides === 'double' ? Math.ceil(o.pages / 2) : o.pages, sidePaise, bindingPaise, perCopyPaise: pagesPaise + bindingPaise };
}

/** The smallest size on the list a picture fits on, either way round: what the buyer's own size is charged as. */
export function imageBand(widthMm: number, heightMm: number): ImageSize | null {
  const [short, long] = widthMm < heightMm ? [widthMm, heightMm] : [heightMm, widthMm];
  return IMAGE_SIZES.find((s) => short <= IMAGE_SIZE_MM[s][0] && long <= IMAGE_SIZE_MM[s][1]) ?? null;
}

/** Why a shop cannot do a job, in words for the buyer, or null when it can. */
export function cannotPrint(o: PrintOptions, r: PrintRates): string | null {
  if (o.colour === 'colour' && r.noColour) return 'No colour printing';
  if (o.kind !== 'image') return null;
  if (!r.imagePaise) return 'Does not print photos';
  if (o.finish === 'glossy' && (r.glossyExtraPct === null || r.glossyExtraPct === undefined)) return 'No glossy photo paper';
  return null;
}

/** What one copy of any job costs at a shop. Null when the shop cannot do it. */
export function quoteJob(o: PrintOptions, r: PrintRates): PrintQuote | null {
  if (cannotPrint(o, r) !== null) return null;
  if (o.kind !== 'image') return printQuote(o, r);
  const band = imageBand(o.widthMm, o.heightMm);
  if (!band) return null;
  const colourPct = o.colour === 'bw' ? (r.imageBwPct ?? 100) : 100;
  const finishPct = o.finish === 'glossy' ? 100 + (r.glossyExtraPct ?? 0) : 100;
  // To the next whole rupee, on the print: nobody is charged ₹12.37 for a photo.
  const perCopyPaise = Math.ceil((r.imagePaise![band] * colourPct * finishPct) / 10000 / 100) * 100;
  return { sheets: 1, sidePaise: perCopyPaise, bindingPaise: 0, perCopyPaise };
}

/** "10.2 × 15.2 cm", as the shop reads it off a ruler. */
export const imageSizeText = (widthMm: number, heightMm: number): string => `${+(widthMm / 10).toFixed(1)} × ${+(heightMm / 10).toFixed(1)} cm`;

/** "Pages 1-5, 8 · 6 pages · Black & white · One side · A4 · Spiral", or "Passport · 3.5 × 4.5 cm · Colour · Glossy photo paper · Fit". */
export function printLabel(o: PrintOptions): string {
  if (o.kind === 'image') {
    const parts = [...(o.size ? [IMAGE_SIZE_LABEL[o.size]] : []), imageSizeText(o.widthMm, o.heightMm), COLOUR_LABEL[o.colour], IMAGE_FINISH_LABEL[o.finish], o.fit === 'fill' ? 'Fill' : 'Fit'];
    return parts.join(' · ');
  }
  const parts = [`${o.pages} ${o.pages === 1 ? 'page' : 'pages'}`, COLOUR_LABEL[o.colour], SIDES_LABEL[o.sides], PAPER_LABEL[o.paper]];
  if (o.pageRange) parts.unshift(`Pages ${o.pageRange}`);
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

/** The server reads a PDF's pages and proves a picture. It cannot do either for a Word file: that is saved as a PDF first. */
export const ALLOWED_PRINT_FILE = /\.(pdf|jpe?g|png|webp)$/i;
export const IMAGE_FILE = /\.(jpe?g|png|webp)$/i;
export const MAX_JOB_FILES = 10;

/** Below this a print looks soft. A warning, never a refusal: it is the buyer's photo. */
export const SOFT_DPI = 150;

/** Dots per inch a picture of these pixels gives at this size, whichever way round it is printed. */
export function imageDpi(pxW: number, pxH: number, widthMm: number, heightMm: number): number {
  const longPx = Math.max(pxW, pxH);
  const shortPx = Math.min(pxW, pxH);
  const longMm = Math.max(widthMm, heightMm);
  const shortMm = Math.min(widthMm, heightMm);
  return Math.round(Math.min(longPx / (longMm / 25.4), shortPx / (shortMm / 25.4)));
}
export const MAX_PRINT_BYTES = 50 * 1024 * 1024;
