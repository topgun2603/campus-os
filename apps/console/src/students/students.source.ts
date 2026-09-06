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
  /** A class id. The chips send this; the server does the filtering. */
  classId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** A filter chip. `id` is what `?class=` receives. */
export interface ClassOption {
  id: string;
  label: string;
}

export interface StudentSource {
  list(query: StudentQuery): Promise<StudentPage>;
  /**
   * The classes to offer as chips.
   *
   * There is no endpoint for this. `GET /v1/students` filters by class id but
   * nothing enumerates the classes a person reaches, so the chips cannot be
   * built from the contract as it stands - see S1-API-12. Until that ships the
   * real source returns none, and a screen with no chips is honest where a
   * screen with chips that do nothing is not.
   */
  classes(): Promise<ClassOption[]>;
}

export function apiStudentSource(client: ApiClient): StudentSource {
  return {
    async list({ q, classId, page, pageSize }) {
      const { data, error, response } = await client.GET('/v1/students', {
        params: {
          query: {
            ...(q ? { q } : {}),
            ...(classId ? { class: classId } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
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
    classes: () => Promise.resolve([]),
  };
}

export class StudentsError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/students returned ${status}`);
    this.name = 'StudentsError';
  }
}
