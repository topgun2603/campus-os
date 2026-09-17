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
  /**
   * A class id - a whole year group, every section of it.
   *
   * The API has accepted this since the contract was first emitted and the
   * console never sent it, which is why the roster could only ever be
   * narrowed one room at a time.
   */
  classId?: string | undefined;
  /** A section id. Narrower than a class; the server accepts both together. */
  sectionId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  /** A column the server can order by. See SORTS in the contract. */
  sort?: string | undefined;
  desc?: boolean | undefined;
}

/** One section within a class. `id` is what `?section=` receives. */
export interface SectionOption {
  id: string;
  label: string;
}

/**
 * One class, with the sections under it. `id` is what `?class=` receives.
 *
 * A tree rather than the flat list of sections this used to return, because
 * the screen now has two pickers and the second one is the first one's
 * children. Flattening here and regrouping in the component would put the
 * same knowledge in two places.
 */
export interface ClassOption {
  id: string;
  label: string;
  sections: SectionOption[];
  /**
   * Set only when another class shares this label.
   *
   * Two campuses each have a Grade 6; the campus is what tells them apart,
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
    async list({ q, classId, sectionId, page, pageSize, sort, desc }) {
      const { data, error, response } = await client.GET('/v1/students', {
        params: {
          query: {
            ...(q ? { q } : {}),
            // Both, and the server narrows by whichever are present. A class
            // is a year group; a section is one register. Asking for "Grade
            // 2" and asking for "Grade 2 B" are different questions and the
            // screen can now put either.
            ...(classId ? { class: classId } : {}),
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

      /*
       * Two campuses each have a Grade 6.
       *
       * Seen on screen when this was a flat list of sections: the picker
       * offered "Grade 6 A" twice, and 7 A and 8 A as well, with nothing to
       * tell them apart, so choosing one was a coin toss. Grouped by class
       * the ambiguity moves up a level but does not go away - it is the class
       * that is duplicated - so the campus is added there, and still only
       * where it is needed. A school with one campus should not read its own
       * name on every line.
       */
      const seen = new Map<string, number>();
      for (const klass of data.items) {
        seen.set(klass.name, (seen.get(klass.name) ?? 0) + 1);
      }

      return data.items.map((klass) => ({
        id: klass.id,
        // The school's own words. No count in the label: "Grade 2 (34)" is
        // wrong the moment somebody is admitted.
        label: klass.name,
        sections: klass.sections.map((section) => ({
          id: section.id,
          label: section.label,
        })),
        ...((seen.get(klass.name) ?? 0) > 1 ? { branchId: klass.branchId } : {}),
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
