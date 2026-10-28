/**
 * When a campus figure may be shown to the head of a group (S4-API-12).
 *
 * Benchmarking compares campuses on attendance, fee collection and marks. The
 * reader holds group_benchmarking R, which reads no pupil's row: a trust's
 * director compares campuses without opening a child's record or bill. So
 * every figure is an aggregate, and an aggregate is only as private as the
 * smallest group it is ever computed over.
 *
 * **At least ten pupils behind every building block.** A figure is never
 * computed straight over a window; it is summed from blocks that each stand
 * on their own, and a block over fewer than MIN_PUPILS pupils is left out
 * before anything is added up:
 *
 *   - attendance: one campus's register on one school day. A Saturday
 *     remedial class of four is not a day of the campus's attendance.
 *   - marks: one published paper at one campus (a paper is one class's, so
 *     one campus's). A paper three children sat is not in the average.
 *   - fee collection: one campus's bills falling due in one calendar month.
 *
 * Because the blocks are fixed - days, papers, months; never a range a caller
 * draws - reading two windows and subtracting gives at most a whole block,
 * which is itself ten pupils or more. Windows are whole calendar months for
 * the same reason.
 *
 * **Why ten.** The class comparison a parent reads (S3-API-33) withholds below
 * five children the parent cannot read, because a class of thirty to forty-
 * five rarely falls under it. A campus figure goes to somebody who reaches no
 * child at all, and is published across the group's leadership, so the bar is
 * set at the cell size most statistics publishers use for counts about people:
 * ten. A real campus clears it on any school day; what it catches - a new
 * campus in its first week, a paper a handful of children sat, a month with
 * three bills - is exactly where one pupil's number would be readable off the
 * figure. Changing it is this constant and its test; it is not a setting a
 * school can lower.
 *
 * **The group figure is over the campuses shown.** A group average that
 * included a withheld campus would let it be worked out from the others. So
 * the group figure is computed from the shown campuses' blocks only, and says
 * how many campuses it covers.
 *
 * **No group size is returned.** Neither the pupils behind a figure nor the
 * days or papers in it: a count beside an average is half of the arithmetic
 * that isolates someone. The roll per campus is returned, because it is a
 * campus fact the director already has, not a property of the figure.
 *
 * Figures are rounded to one decimal place: campuses of hundreds differ by
 * less than a whole percent, and a tenth of a percent over ten pupils or more
 * is not a pupil.
 */
export const MIN_PUPILS = 10;

/** Why a figure is not shown, when it is not. */
export const WITHHELD = ['too_few_pupils', 'no_data'] as const;
export type Withheld = (typeof WITHHELD)[number];

/** The metrics the handoff's benchmarking screen switches between. */
export const METRICS = ['attendance', 'fee_collection', 'marks_average'] as const;
export type Metric = (typeof METRICS)[number];

/** One decimal place, the way every figure here is shown. */
export const figure = (value: number): number => Math.round(value * 10) / 10;
