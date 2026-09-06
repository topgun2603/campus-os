import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Where the student list comes from.
 *
 * Two implementations behind one type: the real one, which calls
 * `GET /v1/students` through the generated client, and a development one that
 * answers from a fixture. The screen cannot tell them apart, which is the
 * point - the fixture is deleted when sign-in lands (S1-WEB-04) and nothing in
 * the screen changes.
 *
 * The fixture exists because the console has no token yet: every real call
 * today returns 401. Rendering a screen against a fixture is not proof the
 * screen works, and the two bugs found in the shell were both found by running
 * it against something less tidy than a fixture - so this one is deliberately
 * untidy: unplaced students, withheld fields, a page that does not divide.
 */
export type StudentPage = components['schemas']['StudentPage'];
export type StudentSummary = components['schemas']['StudentSummary'];

export interface StudentQuery {
  q?: string | undefined;
  /** A section id. The chips send this; the server does the filtering. */
  sectionId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  /** A column the server can order by. See SORTS in the contract. */
  sort?: string | undefined;
  desc?: boolean | undefined;
}

/** One choice in the class picker. `id` is what `?section=` receives. */
export interface ClassOption {
  id: string;
  label: string;
  /**
   * Set only when another section shares this label.
   *
   * Two campuses each have a Grade 6 A; the campus is what tells them apart,
   * and a school with one campus should not read its own name on every line.
   */
  branchId?: string | undefined;
}

export interface StudentSource {
  list(query: StudentQuery): Promise<StudentPage>;
  /**
   * The classes to offer as chips.
   *
   * `GET /v1/classes` (S1-API-12) narrows exactly as the student list does, so
   * every chip it returns opens onto at least one student. A screen never has
   * to decide which chips are worth offering.
   */
  classes(): Promise<ClassOption[]>;
}

export function apiStudentSource(client: ApiClient): StudentSource {
  return {
    async list({ q, sectionId, page, pageSize, sort, desc }) {
      const { data, error, response } = await client.GET('/v1/students', {
        params: {
          query: {
            ...(q ? { q } : {}),
            // A section, not a class: a chip is one register, and "Grade 2"
            // with two sections in it is two different rooms.
            ...(sectionId ? { section: sectionId } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
            ...(sort ? { sort: sort as 'name' | 'admissionNo' | 'class' } : {}),
            ...(desc ? { desc } : {}),
          },
        },
      });

      if (error || !data) {
        // The status is carried through so the screen can tell a refusal from
        // a failure: 403 is the no-permission state and 500 is the error one,
        // and showing the wrong one sends the reader to the wrong person.
        throw new StudentsError(response.status);
      }
      return data;
    },
    async classes() {
      const { data, error } = await client.GET('/v1/classes', {});
      // A chip row that fails to load is not worth a screen state of its own:
      // the list underneath is the screen, and it still works unfiltered.
      if (error || !data) return [];

      const options = data.items.flatMap((klass) =>
        klass.sections.map((section) => ({
          id: section.id,
          // The section's own label, from the school's words. No count in it:
          // "Grade 2 A (12)" is wrong the moment somebody is admitted.
          label: section.label,
          branchId: klass.branchId,
        })),
      );

      /*
       * Two campuses each have a Grade 6 A.
       *
       * Seen on screen: the picker listed "Grade 6 A" twice, and 7 A and 8 A
       * as well, with nothing to tell them apart - so choosing one was a coin
       * toss. The campus is only added where it is needed, because a school
       * with one campus should not read its own name on every line.
       */
      const seen = new Map<string, number>();
      for (const option of options) {
        seen.set(option.label, (seen.get(option.label) ?? 0) + 1);
      }

      return options.map((option) => ({
        id: option.id,
        label: option.label,
        ...((seen.get(option.label) ?? 0) > 1 ? { branchId: option.branchId } : {}),
      }));
    },
  };
}

export class StudentsError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/students returned ${status}`);
    this.name = 'StudentsError';
  }
}
