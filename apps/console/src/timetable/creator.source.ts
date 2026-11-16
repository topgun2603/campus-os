import type { ApiClient, components } from '@campus-os/api-client';
import { TimetableError, type Period, type Scope, type SolverConflict, type TimetableProposal } from './timetable.source.js';
import type { DayRow, PlannedLesson, PlanSection } from './creator.js';

/**
 * The timetable creator's calls (S4-WEB-51): the day (S4-API-53), the
 * curriculum (S4-API-52), who teaches what (S4-API-50), and the solver's
 * propose-then-commit (S3-API-01). Failures carry the API's own sentence.
 */
export type Curriculum = components['schemas']['Curriculum'];
export type TeacherLoad = components['schemas']['TeacherLoad'];
export type TeacherLoadList = components['schemas']['TeacherLoadList'];

export interface TeacherCaps {
  subjectIds: string[];
  /** The classes the teacher takes; empty is any class (S4-API-89). */
  classIds: string[];
  maxPerWeek: number | null;
  maxPerDay: number | null;
  maxConsecutive: number | null;
}

/** One subject of one section: not taken, its own count, or (null count) the class's. */
export interface SectionCellEdit {
  subjectId: string;
  taken: boolean;
  periodsPerWeek: number | null;
}

export interface CreatorSource {
  day(scope: Scope): Promise<Period[]>;
  setDay(scope: Scope, rows: DayRow[], dropLessons?: boolean): Promise<Period[]>;
  curriculum(scope: Scope): Promise<Curriculum>;
  setClass(
    scope: Scope,
    classId: string,
    cells: { subjectId: string; periodsPerWeek: number | null }[],
    applyToAllSections?: boolean,
  ): Promise<Curriculum>;
  setSection(scope: Scope, sectionId: string, cells: SectionCellEdit[]): Promise<Curriculum>;
  sections(scope: Scope): Promise<PlanSection[]>;
  teachers(scope: Scope): Promise<TeacherLoadList>;
  setTeacher(scope: Scope, staffId: string, caps: TeacherCaps): Promise<TeacherLoad>;
  offDays(branchId: string): Promise<number[] | null>;
  solve(scope: Scope, days: number[], lessons: PlannedLesson[]): Promise<TimetableProposal>;
  commit(proposalId: string): Promise<TimetableProposal>;
  discard(proposalId: string): Promise<TimetableProposal>;
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new TimetableError(0);
  }
}

/** A refused day. `lessons` is how many sit in the periods it would drop, when that is why. */
export class DayRefused extends TimetableError {
  constructor(
    status: number,
    said: string,
    readonly lessons: number,
  ) {
    super(status, said);
  }
}

export function apiCreatorSource(client: ApiClient): CreatorSource {
  const ok = <T>({ data, error, response }: { data?: T; error?: unknown; response: Response }): T => {
    if (!response.ok || data === undefined) throw new TimetableError(response.status, said(error));
    return data;
  };
  return {
    async day(scope) {
      return ok(await reach(() => client.GET('/v1/timetable/periods', { params: { query: scope } }))).items;
    },
    async setDay(scope, rows, dropLessons) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/timetable/bell-schedule', { body: { ...scope, ...(dropLessons ? { dropLessons: true } : {}), periods: rows } }),
      );
      if (!response.ok || !data) throw new DayRefused(response.status, said(error), (error as { lessons?: number } | undefined)?.lessons ?? 0);
      return data.items;
    },
    async curriculum(scope) {
      return ok(await reach(() => client.GET('/v1/timetable/curriculum', { params: { query: scope } })));
    },
    async setClass(scope, classId, cells, applyToAllSections) {
      return ok(
        await reach(() =>
          client.PUT('/v1/timetable/curriculum/{classId}', {
            params: { path: { classId } },
            body: {
              ...scope,
              cells: cells as components['schemas']['SetCurriculumCell'][],
              ...(applyToAllSections === undefined ? {} : { applyToAllSections }),
            },
          }),
        ),
      );
    },
    async setSection(scope, sectionId, cells) {
      return ok(
        await reach(() =>
          client.PUT('/v1/timetable/curriculum/sections/{sectionId}', {
            params: { path: { sectionId } },
            body: { ...scope, cells },
          }),
        ),
      );
    },
    async sections(scope) {
      const year = ok(await reach(() => client.GET('/v1/academic', { params: { query: { academicYear: scope.academicYear } } })));
      return year.classes
        .filter((c) => c.branchId === scope.branchId && c.active)
        .flatMap((c) =>
          c.sections.filter((s) => s.active).map((s) => ({ id: s.id, classId: c.id, label: `${c.name}-${s.name}` })),
        );
    },
    async teachers(scope) {
      return ok(await reach(() => client.GET('/v1/timetable/teachers', { params: { query: scope } })));
    },
    async setTeacher(scope, staffId, caps) {
      return ok(
        await reach(() =>
          client.PUT('/v1/timetable/teachers/{staffId}', {
            params: { path: { staffId } },
            body: { ...scope, ...caps } as components['schemas']['SetTeacherLoad'],
          }),
        ),
      );
    },
    async offDays(branchId) {
      try {
        const { data, response } = await client.GET('/v1/calendar');
        if (!response.ok || !data) return null;
        return data.weeks.find((w) => w.branchId === branchId)?.offDays ?? null;
      } catch {
        return null;
      }
    },
    async solve(scope, days, lessons) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/proposals', {
          body: {
            ...scope,
            days,
            maxPerDay: 2,
            timeLimitSeconds: 30,
            lessons: lessons.map((l) => ({
              sectionId: l.sectionId,
              subjectId: l.subjectId,
              periodsPerWeek: l.periodsPerWeek,
              ...(l.teacherStaffId ? { teacherStaffId: l.teacherStaffId } : {}),
            })),
          },
        }),
      );
      if (!response.ok || !data) {
        const body = error as { conflicts?: SolverConflict[]; outcome?: 'infeasible' | 'timeout' } | undefined;
        throw new TimetableError(response.status, said(error), body?.conflicts ?? [], body?.outcome ?? null);
      }
      return data;
    },
    async commit(id) {
      return ok(await reach(() => client.POST('/v1/timetable/proposals/{id}/commit', { params: { path: { id } } })));
    },
    async discard(id) {
      return ok(await reach(() => client.POST('/v1/timetable/proposals/{id}/discard', { params: { path: { id } } })));
    },
  };
}
