import type { ApiClient, components } from '@campus-os/api-client';
import { authedFetch, baseUrl } from '../auth/session.js';
import type { DetailKey } from './student-details.js';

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
  /**
   * One academic year's children, and the children placed nowhere
   * (S4-WEB-130). Undefined is every year.
   */
  academicYear?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  /** A column the server can order by. See SORTS in the contract. */
  sort?: string | undefined;
  desc?: boolean | undefined;
}

/** One section within a class. `id` is what `?section=` receives. */
export interface SectionOption {
  id: string;
  /** "Grade 6 A" — the class and the section, for a picker that shows one list. */
  label: string;
  /**
   * "A" on its own.
   *
   * Kept as well as the label because a spreadsheet has Class and Section as
   * two columns, and a template that wrote "Grade 6 A" into the Section column
   * would produce a file the import refuses - against a template we handed
   * over ourselves.
   */
  name: string;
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

export type StudentRecord = components['schemas']['StudentRecord'];

/** Where a child came from, for a child who came through admissions. */
export type StudentAdmission = components['schemas']['StudentAdmission'];

/**
 * What a form sends.
 *
 * Every field optional on the way out except the three the API requires on
 * create, because the same shape serves both: an amendment sends only what
 * changed, and a field left out is a field left alone rather than blanked.
 */
export interface StudentDraft extends Partial<Record<DetailKey, string | null>> {
  branchId?: string | undefined;
  admissionNo?: string | undefined;
  fullName?: string | undefined;
  dateOfBirth?: string | undefined;
  gender?: string | undefined;
  sectionId?: string | undefined;
  status?: string | undefined;
  medicalNotes?: string | undefined;
  counsellorNotes?: string | undefined;
}

export interface StudentSource {
  list(query: StudentQuery): Promise<StudentPage>;
  /** One record, for the edit form to open onto. */
  get(id: string): Promise<StudentRecord>;
  create(draft: StudentDraft): Promise<StudentRecord>;
  update(id: string, draft: StudentDraft): Promise<StudentRecord>;
  /**
   * Deletes an entry made by mistake (S4-API-83), with a reason.
   *
   * Refused with a StudentDeleteError: 409 carries `history`, what keeps the
   * student on the register, and the way out is to withdraw them instead.
   */
  remove(id: string, reason: string): Promise<void>;
  /**
   * Uploads a photograph for a student who already exists.
   *
   * Separate from create because the record has to exist before there is an id
   * to hang a file on. The form does both in order and reports the upload's
   * own failure separately: a student who was admitted but whose photograph
   * did not upload is still admitted, and telling somebody the whole thing
   * failed would have them type the record in twice.
   */
  setPhoto(id: string, file: File): Promise<void>;
  /** Where the <img> points. Not a link to the store - every hit is checked. */
  photoUrl(id: string): string;
  /**
   * The classes to offer as chips.
   *
   * `GET /v1/classes` (S1-API-12) narrows exactly as the student list does, so
   * every chip it returns opens onto at least one student. A screen never has
   * to decide which chips are worth offering.
   */
  classes(academicYear?: string): Promise<ClassOption[]>;
  /**
   * The years the school has, and one year's sections this person may put a
   * child in (S4-WEB-130).
   *
   * What the add form and the import template offer. Not the chips: those
   * come from children already placed, so an empty year - the one a school
   * starting its records is filling - offered no section at all.
   */
  places(academicYear?: string): Promise<YearPlaces>;
  /**
   * The application this child came from, or null if they never had one.
   *
   * Null is the ordinary answer for a school that arrived with a roll
   * already, so the caller must not treat it as a failure - the record is
   * fine, it simply did not come through the pipeline.
   */
  admission(id: string): Promise<StudentAdmission | null>;
  /**
   * A spreadsheet of students, checked or committed.
   *
   * `dryRun` is what the preview calls, and it is the same work rolled back
   * rather than a separate validation - so the count the preview promises is
   * the count that lands, and a rule added to the server cannot be forgotten
   * here.
   */
  importStudents(rows: readonly ImportRow[], dryRun: boolean, academicYear?: string): Promise<ImportOutcome>;
}

/** The school's years, newest first, and the sections of one of them. */
export interface YearPlaces {
  years: string[];
  /** The year `classes` belongs to. */
  year: string;
  classes: ClassOption[];
}

/**
 * One label per class, with the campus only where two classes share a name.
 *
 * Two campuses each have a Grade 6. Seen on screen when this was a flat list
 * of sections: the picker offered "Grade 6 A" twice, with nothing to tell them
 * apart, so choosing one was a coin toss. A school with one campus should not
 * read its own name on every line.
 */
function asOptions(
  classes: readonly { id: string; name: string; branchId: string; sections: readonly { id: string; name: string; label?: string }[] }[],
): ClassOption[] {
  const seen = new Map<string, number>();
  for (const klass of classes) seen.set(klass.name, (seen.get(klass.name) ?? 0) + 1);
  return classes.map((klass) => ({
    id: klass.id,
    // The school's own words. No count in the label: "Grade 2 (34)" is
    // wrong the moment somebody is admitted.
    label: klass.name,
    sections: klass.sections.map((section) => ({
      id: section.id,
      label: section.label ?? section.name,
      name: section.name,
    })),
    ...((seen.get(klass.name) ?? 0) > 1 ? { branchId: klass.branchId } : {}),
  }));
}

/** One row of the file, as the columns were matched to fields. */
export interface ImportRow extends Partial<Record<DetailKey, string>> {
  /** The line it came from, header included, so a refusal names something real. */
  line: number;
  admissionNo: string;
  fullName: string;
  dateOfBirth?: string | undefined;
  gender?: string | undefined;
  campus?: string | undefined;
  className?: string | undefined;
  section?: string | undefined;
}

export type ImportOutcome = components['schemas']['StudentImportResult'];

export function apiStudentSource(client: ApiClient): StudentSource {
  return {
    async list({ q, classId, sectionId, academicYear, page, pageSize, sort, desc }) {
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
            ...(academicYear ? { academicYear } : {}),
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
    async get(id) {
      const { data, error, response } = await client.GET('/v1/students/{id}', {
        params: { path: { id } },
      });
      if (error || !data) throw new StudentsError(response.status);
      return data;
    },

    async admission(id) {
      const { data, error, response } = await client.GET('/v1/students/{id}/admission', {
        params: { path: { id } },
      });
      // 200 with an empty body is "this child did not come through
      // admissions", which is an answer rather than a failure.
      if (error) throw new StudentsError(response.status);
      return data ?? null;
    },

    async create(draft) {
      const { data, error, response } = await client.POST('/v1/students', {
        body: draft as never,
      });
      // The message matters here in a way it does not on a list. A duplicate
      // admission number and a section that is not this school's are both
      // things the person at the keyboard can fix, and only the server knows
      // which one happened.
      if (error || !data) throw new StudentWriteError(response.status, messageFrom(error));
      return data;
    },

    async update(id, draft) {
      const { data, error, response } = await client.PATCH('/v1/students/{id}', {
        params: { path: { id } },
        body: draft as never,
      });
      if (error || !data) throw new StudentWriteError(response.status, messageFrom(error));
      return data;
    },

    async remove(id, reason) {
      const { error, response } = await client.DELETE('/v1/students/{id}', {
        params: { path: { id } },
        body: { reason },
      });
      if (response.ok) return;
      const body = error as { message?: string | string[]; code?: string; history?: unknown } | undefined;
      const history = Array.isArray(body?.history)
        ? (body.history as StudentHistoryCount[]).filter(
            (h) => typeof h?.kind === 'string' && typeof h?.count === 'number',
          )
        : [];
      throw new StudentDeleteError(
        response.status,
        messageFrom(error),
        body?.code === 'student_has_history' ? history : null,
      );
    },

    async setPhoto(id, file) {
      const form = new FormData();
      form.append('photo', file);
      const response = await authedFetch(`/v1/students/${id}/photo`, {
        method: 'POST',
        body: form,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new StudentWriteError(response.status, body?.message ?? '');
      }
    },

    photoUrl(id) {
      return `${baseUrl()}/v1/students/${id}/photo`;
    },

    async importStudents(rows, dryRun, academicYear) {
      const result = await client.POST('/v1/students/import', {
        body: { rows, dryRun, ...(academicYear ? { academicYear } : {}) } as never,
      });
      /*
       * A 200 with problems in it is not a failure, and must not be thrown.
       *
       * "Line 14 names a class that does not exist" is the answer somebody
       * asked for - it is what the preview is FOR - and turning it into an
       * exception would make the dialog treat a useful reply as a broken
       * request. Only a refusal with no body to read is an error here.
       */
      if (!result.data) {
        throw new StudentWriteError(
          result.response.status,
          messageFrom(result.error) || 'The import could not be read.',
        );
      }
      return result.data;
    },

    async classes(academicYear) {
      const { data, error } = await client.GET('/v1/classes', {
        params: { query: academicYear ? { academicYear } : {} },
      });
      // A chip row that fails to load is not worth a screen state of its own:
      // the list underneath is the screen, and it still works unfiltered.
      if (error || !data) return [];
      return asOptions(data.items);
    },

    async places(academicYear) {
      const { data, error, response } = await client.GET('/v1/academic', {
        params: { query: { placeable: true, ...(academicYear ? { academicYear } : {}) } },
      });
      if (error || !data) throw new StudentsError(response.status);
      return {
        years: data.years,
        year: data.academicYear,
        // A retired class or section takes no new children.
        classes: asOptions(
          data.classes
            .filter((k) => k.active !== false)
            .map((k) => ({ ...k, sections: k.sections.filter((s) => s.active !== false) }))
            .filter((k) => k.sections.length > 0),
        ),
      };
    },
  };
}

export class StudentsError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/students returned ${status}`);
    this.name = 'StudentsError';
  }
}

/**
 * A write that was refused, and what the server said about it.
 *
 * Separate from StudentsError because a failed list is a screen state and a
 * failed save is a sentence beside the field somebody just typed in. The
 * server's own message is carried through rather than replaced: "that
 * admission number is already in use" is more useful than anything this layer
 * could invent, and a 403 on a masked field names the field.
 */
export class StudentWriteError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'StudentWriteError';
  }
}

/** One kind of record that keeps a student on the register. */
export interface StudentHistoryCount {
  /** In words, as the API wrote them: "attendance marks". */
  kind: string;
  count: number;
}

/**
 * A delete that was refused.
 *
 * `history` is non-null only for 409 student_has_history, which is not a
 * failure to retry but an answer: the student has records, so withdraw them.
 */
export class StudentDeleteError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly history: StudentHistoryCount[] | null,
  ) {
    super(message);
    this.name = 'StudentDeleteError';
  }
}

/** The API's message when it sent one, and nothing invented when it did not. */
function messageFrom(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  if (Array.isArray(body?.message)) return body.message.join('. ');
  return body?.message ?? '';
}
