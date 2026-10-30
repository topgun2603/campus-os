/**
 * Course authoring, as plain functions (S3-WEB-06).
 *
 * The playlist and price functions moved to @ai-school/authoring (S4-PUB-06)
 * so the marketplace's creator studio builds courses with the same rules
 * rather than a copy. They are re-exported here so the console's imports did
 * not move. What stays is the console's own: the academic year a new course
 * starts in, and the school's listing terms (a creator's share, a SAC code),
 * which the studio does not ask a creator for.
 */
import { isSac, MAX_GST_BP, parsePercent, parseRupees } from '@ai-school/authoring';

export {
  addLesson,
  isSac,
  lessonsOf,
  MAX_GST_BP,
  MAX_PRICE_PAISE,
  moveLesson,
  moveLessonTo,
  moveSection,
  parsePercent,
  parseRupees,
  percentText,
  placeLesson,
  playlistBody,
  removeLesson,
  renameSection,
  reorderSections,
  rupees,
  sameOrder,
  sectionsOf,
  splitSection,
  taxOf,
} from '@ai-school/authoring';
export type { Lesson, Parsed, PlaylistItem, Section } from '@ai-school/authoring';

/** The next academic year label (Indian school year, April to March): "2026-27". */
export function academicYearFor(now: Date): string {
  const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// ------------------------------------------------------------------- terms

export interface TermsText {
  price: string;
  gst: string;
  sac: string;
  share: string;
}

export type TermsErrors = Partial<Record<keyof TermsText, string>>;

/** The words under each field's error: the key into `t.authoring.price.errors`. */
export type TermsErrorKey = 'empty' | 'format' | 'range' | 'rate' | 'sac' | 'share';

export type TermsResult =
  | { ok: true; pricePaise: number; gstRateBp: number; hsnSac: string; creatorShareBp: number }
  | { ok: false; errors: Partial<Record<keyof TermsText, TermsErrorKey>> };

/**
 * The price form's text as the API's SetCourseListing, or what is wrong with each
 * field. A price that is not money is caught here, in the author's words; the API
 * refuses the same things, and is the boundary either way.
 */
export function termsFrom(text: TermsText): TermsResult {
  const errors: Partial<Record<keyof TermsText, TermsErrorKey>> = {};
  const price = parseRupees(text.price);
  if (!price.ok) errors.price = price.reason;
  const gst = parsePercent(text.gst, MAX_GST_BP);
  if (!gst.ok) errors.gst = 'rate';
  const sacOk = isSac(text.sac);
  if (!sacOk) errors.sac = 'sac';
  const share = parsePercent(text.share, 10000);
  if (!share.ok) errors.share = 'share';
  if (!price.ok || !gst.ok || !sacOk || !share.ok) return { ok: false, errors };
  return {
    ok: true,
    pricePaise: price.value,
    gstRateBp: gst.value,
    hsnSac: text.sac.trim(),
    creatorShareBp: share.value,
  };
}
