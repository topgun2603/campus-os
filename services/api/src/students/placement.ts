import type { PoolClient } from 'pg';

/**
 * Where a spreadsheet row puts a child, resolved from the words it uses.
 *
 * Shared by the student import and the roster import (S4-API-38), so the two
 * cannot drift into resolving "Grade 8 / B" differently. A file exported from
 * whatever the school ran before has "Anna Nagar" and "8-B" in columns, not
 * ids; turning those into a campus and a section is this, and nothing else.
 */
export interface Places {
  readonly branches: readonly { id: string; name: string; code: string }[];
  readonly sections: readonly {
    id: string;
    section: string;
    class_name: string;
    branch_id: string;
    academic_year: string;
  }[];
}

/** The columns of a row that say where a child sits. */
export interface PlaceColumns {
  readonly campus?: string | undefined;
  readonly className?: string | undefined;
  readonly section?: string | undefined;
}

export type Placement =
  | { ok: true; branchId: string; sectionId: string | null; placedIn: string }
  | { ok: false; message: string };

/**
 * The school's campuses and this year's sections, read once for a file.
 *
 * Both are read inside the tenant's transaction, so row level security has
 * already narrowed them to this school. Another school's campus is not a
 * campus a file can name; it reads as absent, which is the same refusal a
 * typo gets.
 */
export async function readPlaces(client: PoolClient): Promise<Places> {
  const branches = (
    await client.query<{ id: string; name: string; code: string }>(
      'SELECT id, name, code FROM branch ORDER BY created_at',
    )
  ).rows;

  /*
   * Sections of the newest year only.
   *
   * A spreadsheet says "Grade 8 / B" and means this year's. Matching
   * across years would make the same two words ambiguous the moment a
   * school has two years on record, and resolving that ambiguity
   * silently is how a child lands in last year's register.
   */
  const sections = (
    await client.query<Places['sections'][number]>(
      `SELECT sec.id, sec.name AS section, c.name AS class_name,
              c.branch_id, c.academic_year
         FROM section sec
         JOIN class c ON c.id = sec.class_id
        WHERE c.academic_year = (SELECT max(academic_year) FROM class)`,
    )
  ).rows;

  return { branches, sections };
}

export const norm = (value: string | undefined): string => (value ?? '').trim().toLocaleLowerCase();

/** A campus named by name or code, or a message saying there is none. */
export function resolveCampus(
  places: Places,
  campus: string | undefined,
): { ok: true; branchId: string | undefined } | { ok: false; message: string } {
  if (!campus?.trim()) return { ok: true, branchId: undefined };
  const found = places.branches.find(
    (b) => norm(b.name) === norm(campus) || norm(b.code) === norm(campus),
  );
  return found
    ? { ok: true, branchId: found.id }
    : { ok: false, message: `This school has no campus called "${campus.trim()}".` };
}

export function resolvePlacement(places: Places, row: PlaceColumns): Placement {
  const { branches, sections } = places;

  /*
   * The campus, if the row names one. Resolved before the section so
   * that a two-campus school with a Grade 6 at each can still be told
   * which of them this row means.
   */
  const campus = resolveCampus(places, row.campus);
  if (!campus.ok) return campus;
  const named = campus.branchId;

  /*
   * The section, if the row asks to be placed at all.
   *
   * A row with neither class nor section is not a mistake - a student
   * can be admitted before anyone decides where they sit, which is
   * exactly what a nullable section_id is for.
   */
  let sectionId: string | null = null;
  let fromSection: string | undefined;
  let placedIn = '';
  if (row.className?.trim() || row.section?.trim()) {
    const anywhere = sections.filter((s) => norm(s.class_name) === norm(row.className));
    // Narrowed by the campus only when the file named one. A class
    // that exists at both campuses is ambiguous without it, and one
    // that exists at a single campus is not ambiguous at all.
    const inClass = anywhere.filter((s) => !named || s.branch_id === named);
    if (row.className?.trim() && inClass.length === 0) {
      /*
       * A class the school has, at a campus the row did not name.
       * Said as the disagreement it is, rather than as "no such
       * class": the school can see Grade 9 on its own screen, and
       * the line to fix is either column. S1-API-26.
       */
      const elsewhere = [...new Set(anywhere.map((s) => s.branch_id))]
        .map((id) => branches.find((b) => b.id === id)?.name)
        .filter((name): name is string => Boolean(name));
      return {
        ok: false,
        message:
          elsewhere.length > 0
            ? `${row.className.trim()} is not at ${row.campus?.trim()}; this school has it at ${elsewhere.join(', ')}. A student's section has to be on the campus they are enrolled at.`
            : `There is no class called "${row.className.trim()}" this year.`,
      };
    }

    const candidates = row.section?.trim()
      ? inClass.filter((s) => norm(s.section) === norm(row.section))
      : inClass;

    if (candidates.length === 0) {
      return {
        ok: false,
        message: `${row.className?.trim()} has no section "${row.section?.trim()}". It has ${inClass
          .map((s) => s.section)
          .join(', ')}.`,
      };
    }
    if (candidates.length > 1) {
      // A class named without a section, where naming one matters -
      // or the same class at two campuses with no campus column.
      const across = new Set(candidates.map((s) => s.branch_id)).size > 1;
      return {
        ok: false,
        message: across
          ? `More than one campus has a ${row.className?.trim()}, so this row has to name one.`
          : `Which section of ${row.className?.trim()}? It has ${candidates
              .map((s) => s.section)
              .join(', ')}.`,
      };
    }
    sectionId = candidates[0]?.id ?? null;
    fromSection = candidates[0]?.branch_id;
    placedIn = `${candidates[0]?.class_name ?? ''} ${candidates[0]?.section ?? ''}`.trim();
  }

  /*
   * Which campus this student is admitted to.
   *
   * Taken from the section where there is one, because a class belongs
   * to a campus and naming both is asking the school to repeat itself.
   * The first run of this demanded a campus column from every row of a
   * two-campus school even when the class already settled it, which is
   * a column somebody has to add to a file that was otherwise correct.
   */
  const branchId = fromSection ?? named ?? (branches.length === 1 ? branches[0]?.id : undefined);
  if (!branchId) {
    return {
      ok: false,
      message: 'This school has more than one campus, so a row with no class has to name one.',
    };
  }
  return { ok: true, branchId, sectionId, placedIn };
}

/**
 * ISO dates only, and a refusal rather than a guess.
 *
 * "06/07/2014" is the sixth of July to a school in Chennai and the
 * seventh of June to a spreadsheet exported with an American locale,
 * and nothing in the file says which. Guessing wrong puts hundreds of
 * children's birthdays out by months in a way nobody will ever
 * notice. Refusing costs the school one Find and Replace.
 */
export function isoDate(
  raw: string | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (!raw?.trim()) return { ok: true, value: null };
  const value = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    return { ok: false, message: `Write dates as 2014-06-12 (year-month-day). This row has "${value}".` };
  }
  return { ok: true, value };
}
