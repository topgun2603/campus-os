/**
 * When a figure about a group of children may be shown to one family.
 *
 * A parent's insight card compares their child with the class. The class is
 * other people's children, and the parent may read none of their rows - so
 * what is served is an aggregate, and an aggregate is only as private as the
 * smallest group it is ever computed over. Three rules, all in the queries
 * that use this file (S3-API-33):
 *
 * **At least five children the caller cannot read.** Not "at least five
 * children": the caller's own child is in the group, and a family with twins
 * in the class knows two of the values. Every child the caller already reaches
 * - their own children, their own record, a teacher's own section - is
 * subtracted before the threshold is applied, so an average can only ever
 * blur children whose rows the caller could not have read anyway. The rule is
 * the reach the caller's grants give them, not a role, so a principal (who
 * reaches the whole class) is shown no class figure at all: it would hide
 * nobody from them, and they have the register.
 *
 * Why five. It is the cell size most education statistics publishers suppress
 * below, a class in this market is thirty to forty-five children so the rule
 * almost never bites a real class, and what it does catch - a new section in
 * its first week, a paper only three children have sat, a Saturday remedial
 * class of two - is exactly where one child's number would otherwise be
 * readable off the average. Ten would cost more real classes than it protects.
 *
 * **Never an average that leaves the asking child out.** "The class without
 * you" is the same number as "the class" for somebody who knows their own
 * child's mark, but served beside it, or for two siblings in turn, it is a
 * difference that isolates somebody. Only the whole group's figure exists.
 *
 * **Groups that do not move under the reader.** Two readings of an average
 * whose group changed by one child, between them, are that child's value. So:
 *
 *   - An exam's group is everybody who sat that paper - its class, all
 *     sections - which is fixed once the marks are published. Not "the
 *     child's section today": a child moved between sections after the exam
 *     would change that group, and the before and after would be their mark.
 *   - Attendance is the child's class, all sections, for the same reason: the
 *     usual mid-year move is between sections of one class, and it changes
 *     nothing here. A day enters the figure only if at least five children
 *     the caller cannot read were on the register that day, so stepping a
 *     month forward by one day cannot isolate a day that two children were
 *     marked on.
 *   - Windows are whole calendar months (this one so far), never arbitrary
 *     ranges a caller could slide by a day.
 *   - The class figure is rounded to a whole percent, and no group size is
 *     ever returned.
 *
 * What remains is what any aggregate gives away: a class where every child
 * was present every day tells each parent that every child was. That is a
 * property of averages, not of this code, and five is the line at which it
 * stops being about one child.
 */
export const MIN_OTHERS = 5;

/** Why a class figure is not shown, when it is not. */
export const WITHHELD = ['too_few_children', 'no_class', 'nothing_recorded'] as const;
export type Withheld = (typeof WITHHELD)[number];

/** A class figure, rounded the way every one of them is: to a whole percent. */
export const classPercent = (value: number): number => Math.round(value);
