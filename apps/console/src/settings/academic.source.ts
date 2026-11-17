import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The academic structure a school authors: classes, sections and subjects.
 *
 * Deliberately not the same read as `classes.source` behind the roster's
 * filters. That one asks which classes hold a child this person may see, which
 * is what a chip is made of; this asks what the school is made of, and returns
 * the class created a moment ago that nobody is in yet.
 */
export type AcademicYearView = components['schemas']['AcademicYearView'];
export type AcademicClass = components['schemas']['AcademicClass'];
export type AcademicSection = components['schemas']['AcademicSection'];
export type AcademicSubject = components['schemas']['AcademicSubject'];
export type ClassTeacherOptions = components['schemas']['ClassTeacherOptions'];
export type ClassTeacherOption = components['schemas']['ClassTeacherOption'];

export interface NewClass {
  name: string;
  academicYear: string;
  branchId?: string | undefined;
  ordinal?: number | undefined;
}

export interface ClassEdit {
  name?: string | undefined;
  ordinal?: number | undefined;
  active?: boolean | undefined;
}

export interface NewSection {
  name: string;
  room?: string | undefined;
  capacity?: number | undefined;
  classTeacherId?: string | undefined;
}

export interface SectionEdit {
  name?: string | undefined;
  room?: string | undefined;
  /** Null clears the cap, which is not the same request as leaving it alone. */
  capacity?: number | null | undefined;
  classTeacherId?: string | null | undefined;
  active?: boolean | undefined;
}

export interface NewSubject {
  code: string;
  name: string;
  academicYear: string;
  branchId?: string | undefined;
  ordinal?: number | undefined;
}

export interface SubjectEdit {
  code?: string | undefined;
  name?: string | undefined;
  ordinal?: number | undefined;
  active?: boolean | undefined;
  /** Optional in exams (S4-API-120). */
  examOptional?: boolean | undefined;
}

/**
 * Every call returns the whole year.
 *
 * The screen draws classes, sections and subjects together and the counts tie
 * them to each other, so a response holding only the row that changed would
 * leave the screen merging state by hand - which is where a student count
 * quietly stops matching the section it sits beside.
 */
export interface AcademicSource {
  view(academicYear?: string): Promise<AcademicYearView>;
  /** Starts a year from another year's setup (S4-WEB-129). */
  copyYear?(from: string, to: string): Promise<AcademicYearView>;

  createClass(body: NewClass): Promise<AcademicYearView>;
  amendClass(id: string, body: ClassEdit): Promise<AcademicYearView>;
  deleteClass(id: string): Promise<AcademicYearView>;
  /**
   * Every class of one year and campus, in the order the school dragged them
   * into. Whole rather than per-class: one gesture, one request, one audit row.
   */
  reorderClasses(ids: string[]): Promise<AcademicYearView>;

  createSection(classId: string, body: NewSection): Promise<AcademicYearView>;
  amendSection(id: string, body: SectionEdit): Promise<AcademicYearView>;
  deleteSection(id: string): Promise<AcademicYearView>;
  /**
   * Who may be made this section's class teacher (S4-WEB-121). Optional: a
   * source without it shows the section dialog without the picker.
   */
  classTeacherOptions?(sectionId: string): Promise<ClassTeacherOptions>;
  /**
   * Gives the class teacher role for their own sections at one campus, through
   * the people screen's own grant - so its no-escalation rule still decides.
   */
  grantClassTeacherRole?(userId: string, roleId: string, campusId: string): Promise<void>;

  createSubject(body: NewSubject): Promise<AcademicYearView>;
  amendSubject(id: string, body: SubjectEdit): Promise<AcademicYearView>;
  deleteSubject(id: string): Promise<AcademicYearView>;
  setSubjectClasses(id: string, classIds: string[]): Promise<AcademicYearView>;
}

export function apiAcademicSource(client: ApiClient): AcademicSource {
  /*
   * Not destructured, for the reason written out in settings.source: an
   * operation whose contract declares only a 200 types `error` as `never`, and
   * destructuring narrows `response` to `never` in the failure branch - which
   * does not compile and would be a lie regardless, since a 403 from the guard
   * is a real response the contract does not enumerate.
   */
  const unwrap = (result: {
    data?: AcademicYearView | undefined;
    error?: unknown;
    response: Response;
  }): AcademicYearView => {
    if (!result.data) throw new AcademicError(result.response.status, messageFrom(result.error));
    return result.data;
  };

  return {
    async view(academicYear) {
      return unwrap(
        await client.GET('/v1/academic', {
          params: { query: academicYear ? { academicYear } : {} },
        }),
      );
    },

    async createClass(body) {
      return unwrap(await client.POST('/v1/academic/classes', { body: body as never }));
    },

    async amendClass(id, body) {
      return unwrap(
        await client.PATCH('/v1/academic/classes/{id}', {
          params: { path: { id } },
          body: body as never,
        }),
      );
    },

    async deleteClass(id) {
      return unwrap(
        await client.DELETE('/v1/academic/classes/{id}', { params: { path: { id } } }),
      );
    },

    async reorderClasses(ids) {
      return unwrap(
        await client.PUT('/v1/academic/classes/order', { body: { ids } as never }),
      );
    },

    async createSection(classId, body) {
      return unwrap(
        await client.POST('/v1/academic/classes/{id}/sections', {
          params: { path: { id: classId } },
          body: body as never,
        }),
      );
    },

    async amendSection(id, body) {
      return unwrap(
        await client.PATCH('/v1/academic/sections/{id}', {
          params: { path: { id } },
          body: body as never,
        }),
      );
    },

    async deleteSection(id) {
      return unwrap(
        await client.DELETE('/v1/academic/sections/{id}', { params: { path: { id } } }),
      );
    },

    async classTeacherOptions(sectionId) {
      const r = await client.GET('/v1/academic/sections/{id}/class-teacher-options', {
        params: { path: { id: sectionId } },
      });
      if (!r.data) throw new AcademicError(r.response.status, messageFrom(r.error));
      return r.data;
    },

    async grantClassTeacherRole(userId, roleId, campusId) {
      const r = await client.POST('/v1/people/{userId}/grants', {
        params: { path: { userId } },
        body: { roleId, reach: { campusId, ownSections: true } },
      });
      if (!r.response.ok) throw new AcademicError(r.response.status, messageFrom(r.error));
    },

    async copyYear(from, to) {
      return unwrap(await client.POST('/v1/academic/years/copy', { body: { from, to } }));
    },

    async createSubject(body) {
      return unwrap(await client.POST('/v1/academic/subjects', { body: body as never }));
    },

    async amendSubject(id, body) {
      return unwrap(
        await client.PATCH('/v1/academic/subjects/{id}', {
          params: { path: { id } },
          body: body as never,
        }),
      );
    },

    async deleteSubject(id) {
      return unwrap(
        await client.DELETE('/v1/academic/subjects/{id}', { params: { path: { id } } }),
      );
    },

    async setSubjectClasses(id, classIds) {
      return unwrap(
        await client.PUT('/v1/academic/subjects/{id}/classes', {
          params: { path: { id } },
          body: { classIds } as never,
        }),
      );
    },
  };
}

/**
 * A refusal, carrying what the server said.
 *
 * The message matters more here than anywhere else in this screen, because most
 * of the refusals are the useful kind: "Grade 8 still has 2 sections" tells
 * somebody what to do next, and "Something went wrong" does not.
 */
export class AcademicError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message || `The academic settings returned ${status}`);
    this.name = 'AcademicError';
  }
}

function messageFrom(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  if (Array.isArray(body?.message)) return body.message.join('. ');
  return body?.message ?? '';
}

/**
 * "Grade 8 A", the way the rest of the console writes a section.
 *
 * The school's own two words joined, never an abbreviation invented here - the
 * chips endpoint builds the same label the same way, and two spellings of one
 * section is how a reader starts wondering whether they are two.
 */
export function sectionLabel(klass: { name: string }, section: { name: string }): string {
  return `${klass.name} ${section.name}`;
}
