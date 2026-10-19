import type { PoolClient } from 'pg';

/**
 * Grading: what a percentage is called at this school.
 *
 * A band is [minPct, maxPct) - the lower bound in, the upper out - except the
 * top band, which ends at 100 and includes it. Sorted by their lower bound,
 * the bands start at 0, each starts where the one below it ended, and the last
 * ends at 100: no percentage has two grades and none has none. 0039 holds the
 * same rule in the database; this is the same rule with words a school can
 * act on.
 */
export interface Band {
  readonly label: string;
  readonly minPct: number;
  readonly maxPct: number;
  readonly gradePoint: number | null;
  readonly passes: boolean;
  readonly remark: string | null;
}

export interface ScaleRef {
  readonly id: string;
  readonly name: string;
  readonly revision: number;
  readonly bands: readonly Band[];
}

/** The grade a result carries, or why it carries none. */
export interface Grade {
  readonly grade: string | null;
  readonly gradePoint: number | null;
  readonly passed: boolean | null;
  readonly gradeRemark: string | null;
}

export const NO_GRADE: Grade = { grade: null, gradePoint: null, passed: null, gradeRemark: null };

/**
 * The presets the product ships, which a school clones and edits.
 *
 * CBSE's nine-point CCE scale, as schools use it for their own exams. Not the
 * board's grading of class 10 and 12 results, which is positional - A1 is the
 * top eighth of those who passed - and cannot be written as bands at all.
 * E1 and E2 carry no grade point: CBSE gives none, and a zero would pull a
 * CGPA down in a way the board's own arithmetic does not.
 */
export const PRESETS: readonly {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly bands: readonly Band[];
}[] = [
  {
    key: 'cbse_9_point',
    name: 'CBSE nine-point scale',
    description:
      'A1 to E2, as CBSE schools grade their own exams. Pass at 33%. Bands include their lower ' +
      'bound and exclude their upper, so 90.5% is A2 and 91% is A1.',
    bands: [
      { label: 'A1', minPct: 91, maxPct: 100, gradePoint: 10, passes: true, remark: 'Outstanding' },
      { label: 'A2', minPct: 81, maxPct: 91, gradePoint: 9, passes: true, remark: 'Excellent' },
      { label: 'B1', minPct: 71, maxPct: 81, gradePoint: 8, passes: true, remark: 'Very good' },
      { label: 'B2', minPct: 61, maxPct: 71, gradePoint: 7, passes: true, remark: 'Good' },
      { label: 'C1', minPct: 51, maxPct: 61, gradePoint: 6, passes: true, remark: 'Above average' },
      { label: 'C2', minPct: 41, maxPct: 51, gradePoint: 5, passes: true, remark: 'Average' },
      { label: 'D', minPct: 33, maxPct: 41, gradePoint: 4, passes: true, remark: 'Pass' },
      { label: 'E1', minPct: 21, maxPct: 33, gradePoint: null, passes: false, remark: 'Needs improvement' },
      { label: 'E2', minPct: 0, maxPct: 21, gradePoint: null, passes: false, remark: 'Needs improvement' },
    ],
  },
];

/** Top grade first, as a report card reads, with every field present. */
export function normalise(
  bands: readonly {
    label: string;
    minPct: number;
    maxPct: number;
    gradePoint?: number | null | undefined;
    passes: boolean;
    remark?: string | null | undefined;
  }[],
): Band[] {
  return bands
    .map((b) => ({
      label: b.label.trim(),
      minPct: b.minPct,
      maxPct: b.maxPct,
      gradePoint: b.gradePoint ?? null,
      passes: b.passes,
      remark: b.remark?.trim() || null,
    }))
    .sort((a, b) => b.minPct - a.minPct);
}

/** What is wrong with these bands, in a sentence, or null when nothing is. */
export function bandsProblem(bands: readonly Band[]): string | null {
  if (bands.length === 0) return 'A grading scale has at least one band.';
  const ascending = [...bands].sort((a, b) => a.minPct - b.minPct);
  const labels = new Set<string>();
  let previous: Band | undefined;
  for (const band of ascending) {
    if (!band.label) return 'Every band has a label.';
    if (labels.has(band.label)) return `Two bands are called ${band.label}.`;
    labels.add(band.label);
    if (band.minPct >= band.maxPct) return `Band ${band.label} ends before it starts.`;
    if (!previous && band.minPct !== 0) {
      return `The lowest band starts at ${band.minPct}%; a scale starts at 0.`;
    }
    if (previous && band.minPct > previous.maxPct) {
      return (
        `Nothing grades ${previous.maxPct}% to ${band.minPct}%: the bands have a gap. ` +
        'Each band starts where the one below it ends.'
      );
    }
    if (previous && band.minPct < previous.maxPct) {
      return (
        `Band ${band.label} starts at ${band.minPct}%, inside ${previous.label}, which runs to ` +
        `${previous.maxPct}%. Each band starts where the one below it ends.`
      );
    }
    if (previous?.passes && !band.passes) {
      return `Band ${band.label} fails although ${previous.label}, below it, passes.`;
    }
    previous = band;
  }
  if (previous && previous.maxPct !== 100) {
    return `The highest band ends at ${previous.maxPct}%; a scale ends at 100.`;
  }
  return null;
}

/** Marks over total, to two places: the number a result shows. */
export function percentageOf(marks: number, total: number): number {
  return Math.round((marks / total) * 10000) / 100;
}

/**
 * The band a percentage falls in. Looked up from the two-place percentage
 * the result shows, so "91.00%" is never printed beside an A2.
 */
export function bandFor(bands: readonly Band[], pct: number): Band | null {
  return (
    bands.find((b) => pct >= b.minPct && (pct < b.maxPct || (b.maxPct === 100 && pct === 100))) ??
    null
  );
}

export function gradeOf(scale: ScaleRef | null, pct: number | null): Grade {
  if (!scale || pct === null) return NO_GRADE;
  const band = bandFor(scale.bands, pct);
  if (!band) return NO_GRADE;
  return {
    grade: band.label,
    gradePoint: band.gradePoint,
    passed: band.passes,
    gradeRemark: band.remark,
  };
}

/** Reads one revision, or null. Row level security keeps it to this school. */
export async function loadScale(client: PoolClient, scaleId: string | null): Promise<ScaleRef | null> {
  if (!scaleId) return null;
  const { rows } = await client.query<{ id: string; name: string; revision: number; bands: Band[] }>(
    'SELECT id, name, revision, bands FROM grading_scale WHERE id = $1',
    [scaleId],
  );
  return rows[0] ?? null;
}

/** The scale in force for a paper's exam now: 0039's grading_scale_for_paper. */
export async function scaleInForce(client: PoolClient, paperId: string): Promise<ScaleRef | null> {
  const { rows } = await client.query<{ id: string | null }>(
    'SELECT grading_scale_for_paper($1) AS id',
    [paperId],
  );
  return loadScale(client, rows[0]?.id ?? null);
}
